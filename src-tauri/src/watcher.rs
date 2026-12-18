use notify_debouncer_mini::{new_debouncer, DebouncedEventKind, Debouncer};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, Manager};

/// Which files are watched, and how many of them share each parent directory.
///
/// Pure bookkeeping, kept apart from `notify` so the reference-count rules are
/// unit-testable: a directory starts being watched when its first file is
/// added and stops when its last file is removed (#97).
#[derive(Default)]
pub struct WatchSet {
    files: HashSet<PathBuf>,
    dirs: HashMap<PathBuf, usize>,
}

impl WatchSet {
    /// Add a file. Returns the parent directory if it must now start being
    /// watched (this is its first file). Adding a file twice is a no-op.
    pub fn add(&mut self, file: PathBuf) -> Option<PathBuf> {
        let dir = file.parent()?.to_path_buf();
        if !self.files.insert(file) {
            return None;
        }
        let count = self.dirs.entry(dir.clone()).or_insert(0);
        *count += 1;
        (*count == 1).then_some(dir)
    }

    /// Remove a file. Returns the parent directory if it can now stop being
    /// watched (this was its last file). Removing an unknown file is a no-op.
    pub fn remove(&mut self, file: &Path) -> Option<PathBuf> {
        if !self.files.remove(file) {
            return None;
        }
        let dir = file.parent()?.to_path_buf();
        match self.dirs.get_mut(&dir) {
            Some(count) if *count > 1 => {
                *count -= 1;
                None
            }
            Some(_) => {
                self.dirs.remove(&dir);
                Some(dir)
            }
            None => None,
        }
    }

    /// The stored path for `file`, if it is watched. The stored value is what
    /// the frontend handed us, so emitting it back round-trips exactly.
    pub fn watched(&self, file: &Path) -> Option<&PathBuf> {
        self.files.get(file)
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    pub fn clear(&mut self) {
        self.files.clear();
        self.dirs.clear();
    }
}

type FsDebouncer = Debouncer<notify::RecommendedWatcher>;

/// One debouncer for the whole app, created on the first watched file and
/// dropped when the last one goes, watching each parent directory once no
/// matter how many open tabs live in it. Watching the directory rather than
/// the file survives atomic saves (write temp + rename), which is how most
/// editors save.
pub struct WatcherState {
    debouncer: Mutex<Option<FsDebouncer>>,
    set: Arc<Mutex<WatchSet>>,
    /// Wakes the polling thread, which runs while `polled` has files and
    /// stops when this is dropped.
    poller: Mutex<Option<mpsc::Sender<()>>>,
    /// The watched files `needs_polling` picks out. They are kept out of
    /// `set`, so the debouncer never sees them.
    polled: Arc<Mutex<HashSet<PathBuf>>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            debouncer: Mutex::new(None),
            set: Arc::new(Mutex::new(WatchSet::default())),
            poller: Mutex::new(None),
            polled: Arc::new(Mutex::new(HashSet::new())),
        }
    }
}

/// Windows serves WSL files over a share (`\\wsl.localhost\<distro>`, formerly
/// `\\wsl$`) that accepts a change-notification request and then never
/// delivers an event, so those files are polled instead. Always false off
/// Windows, where a path has no prefix component.
fn needs_polling(path: &Path) -> bool {
    match path.components().next() {
        Some(Component::Prefix(prefix)) => match prefix.kind() {
            Prefix::UNC(server, _) | Prefix::VerbatimUNC(server, _) => {
                server.eq_ignore_ascii_case("wsl.localhost") || server.eq_ignore_ascii_case("wsl$")
            }
            _ => false,
        },
        _ => false,
    }
}

const POLL_INTERVAL: Duration = Duration::from_secs(1);

/// A file's modified time and size, `None` while it cannot be read.
type Stamp = Option<(SystemTime, u64)>;

/// One polling pass: the files whose stamp differs from the pass before. A
/// file's first reading is only its baseline. One metadata call per file and
/// no read, because every call to the WSL share is a round trip to the VM.
fn poll_once(seen: &mut HashMap<PathBuf, Stamp>, files: &HashSet<PathBuf>) -> Vec<PathBuf> {
    seen.retain(|path, _| files.contains(path));
    files
        .iter()
        .filter(|path| {
            let stamp = std::fs::metadata(path)
                .ok()
                .and_then(|m| Some((m.modified().ok()?, m.len())));
            seen.insert(path.to_path_buf(), stamp)
                .is_some_and(|before| before != stamp)
        })
        .cloned()
        .collect()
}

/// Start the polling thread. It emits the same `file-changed` event as the
/// debouncer, rereads at once when the returned sender is sent to (a file was
/// just added and needs its baseline), and exits when the sender is dropped.
fn spawn_poller(app: &AppHandle, polled: Arc<Mutex<HashSet<PathBuf>>>) -> mpsc::Sender<()> {
    let app_handle = app.clone();
    let (wake, woken) = mpsc::channel();
    std::thread::spawn(move || {
        let mut seen = HashMap::new();
        loop {
            // Copied out so the lock is not held while the share is read.
            let files = match polled.lock() {
                Ok(files) => files.clone(),
                Err(_) => break,
            };
            for path in poll_once(&mut seen, &files) {
                let _ = app_handle.emit(
                    "file-changed",
                    serde_json::json!({ "path": path.to_string_lossy() }),
                );
            }
            if woken.recv_timeout(POLL_INTERVAL) == Err(RecvTimeoutError::Disconnected) {
                break;
            }
        }
    });
    wake
}

fn make_debouncer(app: &AppHandle, set: Arc<Mutex<WatchSet>>) -> Result<FsDebouncer, String> {
    let app_handle = app.clone();
    new_debouncer(
        Duration::from_millis(500),
        move |res: Result<Vec<notify_debouncer_mini::DebouncedEvent>, notify::Error>| match res {
            Ok(events) => {
                for event in events {
                    if event.kind != DebouncedEventKind::Any {
                        continue;
                    }
                    // Only files an open tab asked for; everything else in the
                    // directory is noise.
                    let hit = set
                        .lock()
                        .ok()
                        .and_then(|s| s.watched(&event.path).cloned());
                    if let Some(path) = hit {
                        let _ = app_handle.emit(
                            "file-changed",
                            serde_json::json!({ "path": path.to_string_lossy() }),
                        );
                    }
                }
            }
            Err(e) => eprintln!("Watch error: {:?}", e),
        },
    )
    .map_err(|e| format!("Failed to create watcher: {}", e))
}

/// Start delivering `file-changed` events for `path`. Safe to call for a file
/// that is already watched.
#[tauri::command]
pub fn watch_file(app: AppHandle, path: String) -> Result<(), String> {
    let state = app.state::<WatcherState>();
    let file = PathBuf::from(&path);
    if needs_polling(&file) {
        let mut poller = state.poller.lock().map_err(|e| e.to_string())?;
        state.polled.lock().map_err(|e| e.to_string())?.insert(file);
        let wake = poller.get_or_insert_with(|| spawn_poller(&app, Arc::clone(&state.polled)));
        let _ = wake.send(());
        return Ok(());
    }
    let mut debouncer = state.debouncer.lock().map_err(|e| e.to_string())?;
    let new_dir = state
        .set
        .lock()
        .map_err(|e| e.to_string())?
        .add(file.clone());
    if let Some(dir) = new_dir {
        if debouncer.is_none() {
            *debouncer = Some(make_debouncer(&app, Arc::clone(&state.set))?);
        }
        let result = debouncer
            .as_mut()
            .expect("debouncer was just created")
            .watcher()
            .watch(&dir, notify::RecursiveMode::NonRecursive)
            .map_err(|e| format!("Failed to watch directory: {}", e));
        if result.is_err() {
            // Roll the bookkeeping back so a retry starts clean.
            if let Ok(mut set) = state.set.lock() {
                set.remove(&file);
            }
            result?;
        }
    }
    Ok(())
}

/// Stop delivering events for `path`; the directory watch goes when its last
/// file does, and the debouncer (a thread plus OS handles) goes with the last
/// directory.
#[tauri::command]
pub fn unwatch_file(app: AppHandle, path: String) -> Result<(), String> {
    let state = app.state::<WatcherState>();
    if needs_polling(Path::new(&path)) {
        let mut poller = state.poller.lock().map_err(|e| e.to_string())?;
        let mut polled = state.polled.lock().map_err(|e| e.to_string())?;
        polled.remove(Path::new(&path));
        if polled.is_empty() {
            *poller = None;
        }
        return Ok(());
    }
    let mut debouncer = state.debouncer.lock().map_err(|e| e.to_string())?;
    let (gone_dir, empty) = {
        let mut set = state.set.lock().map_err(|e| e.to_string())?;
        let gone = set.remove(Path::new(&path));
        (gone, set.is_empty())
    };
    if let (Some(dir), Some(d)) = (gone_dir, debouncer.as_mut()) {
        let _ = d.watcher().unwatch(&dir);
    }
    if empty {
        *debouncer = None;
    }
    Ok(())
}

/// Drop every watch. Used at shutdown of the frontend listener.
#[tauri::command]
pub fn stop_watching(app: AppHandle) -> Result<(), String> {
    let state = app.state::<WatcherState>();
    let mut debouncer = state.debouncer.lock().map_err(|e| e.to_string())?;
    state.set.lock().map_err(|e| e.to_string())?.clear();
    *debouncer = None;
    let mut poller = state.poller.lock().map_err(|e| e.to_string())?;
    state.polled.lock().map_err(|e| e.to_string())?.clear();
    *poller = None;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::WatchSet;
    use std::path::{Path, PathBuf};

    fn p(s: &str) -> PathBuf {
        PathBuf::from(s)
    }

    #[test]
    fn first_file_in_a_directory_starts_the_watch_and_the_last_stops_it() {
        let mut set = WatchSet::default();
        assert_eq!(set.add(p("/docs/a.md")), Some(p("/docs")));
        assert_eq!(set.add(p("/docs/b.md")), None, "second file in the same dir reuses the watch");
        assert_eq!(set.remove(Path::new("/docs/a.md")), None, "one file still needs the dir");
        assert_eq!(set.remove(Path::new("/docs/b.md")), Some(p("/docs")));
        assert!(set.is_empty());
    }

    #[test]
    fn directories_are_counted_independently() {
        let mut set = WatchSet::default();
        assert_eq!(set.add(p("/docs/a.md")), Some(p("/docs")));
        assert_eq!(set.add(p("/notes/n.md")), Some(p("/notes")));
        assert_eq!(set.remove(Path::new("/docs/a.md")), Some(p("/docs")));
        assert!(!set.is_empty());
        assert!(set.watched(Path::new("/notes/n.md")).is_some());
    }

    #[test]
    fn adding_twice_and_removing_the_unknown_are_no_ops() {
        let mut set = WatchSet::default();
        assert_eq!(set.add(p("/docs/a.md")), Some(p("/docs")));
        assert_eq!(set.add(p("/docs/a.md")), None);
        // Still exactly one reference: removing it releases the directory.
        assert_eq!(set.remove(Path::new("/docs/a.md")), Some(p("/docs")));
        assert_eq!(set.remove(Path::new("/docs/never.md")), None);
        assert_eq!(set.remove(Path::new("/docs/a.md")), None);
    }

    #[test]
    fn only_watched_files_match_and_the_stored_path_is_returned() {
        let mut set = WatchSet::default();
        set.add(p("/docs/a.md"));
        assert_eq!(set.watched(Path::new("/docs/a.md")), Some(&p("/docs/a.md")));
        assert_eq!(set.watched(Path::new("/docs/other.md")), None, "a sibling's change is noise");
        set.clear();
        assert!(set.is_empty());
        assert_eq!(set.watched(Path::new("/docs/a.md")), None);
    }

    #[cfg(windows)]
    #[test]
    fn only_wsl_shares_are_polled() {
        use super::needs_polling;
        for wsl in [
            r"\\wsl.localhost\Ubuntu-24.04\home\u\notes\a.md",
            r"\\WSL.LOCALHOST\Ubuntu\home\u\a.md",
            r"\\wsl$\Ubuntu\home\u\a.md",
            r"\\?\UNC\wsl.localhost\Ubuntu\home\u\a.md",
            r"\\?\UNC\wsl$\Ubuntu\home\u\a.md",
        ] {
            assert!(needs_polling(Path::new(wsl)), "{wsl} should be polled");
        }
        for native in [
            r"C:\Users\u\notes\a.md",
            r"\\?\C:\Users\u\notes\a.md",
            r"\\fileserver\share\notes\a.md",
            r"\\wsl.localhost.example\share\a.md",
            r"notes\a.md",
        ] {
            assert!(!needs_polling(Path::new(native)), "{native} should use OS notifications");
        }
    }

    #[test]
    fn a_poll_reports_only_what_changed_since_the_pass_before() {
        use super::poll_once;
        use std::collections::{HashMap, HashSet};
        use std::fs;

        let dir = std::env::temp_dir().join(format!("mdhero-poll-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let (a, b) = (dir.join("a.md"), dir.join("b.md"));
        fs::write(&a, "one").unwrap();
        fs::write(&b, "one").unwrap();
        let mut files = HashSet::from([a.clone(), b.clone()]);
        let mut seen = HashMap::new();

        assert!(poll_once(&mut seen, &files).is_empty(), "the first reading is the baseline");
        assert!(poll_once(&mut seen, &files).is_empty(), "nothing changed");

        fs::write(&a, "one, two").unwrap();
        assert_eq!(poll_once(&mut seen, &files), vec![a.clone()], "b did not change");

        fs::remove_file(&a).unwrap();
        assert_eq!(poll_once(&mut seen, &files), vec![a.clone()], "a deletion is a change");
        assert!(poll_once(&mut seen, &files).is_empty(), "a missing file is reported once");

        fs::write(&a, "back").unwrap();
        assert_eq!(poll_once(&mut seen, &files), vec![a.clone()], "so is its return");

        // An unwatched file is forgotten, so watching it again starts from a
        // fresh baseline rather than reporting whatever happened meanwhile.
        files.remove(&a);
        fs::write(&a, "changed while unwatched").unwrap();
        assert!(poll_once(&mut seen, &files).is_empty());
        files.insert(a);
        assert!(poll_once(&mut seen, &files).is_empty());

        fs::remove_dir_all(&dir).ok();
    }
}
