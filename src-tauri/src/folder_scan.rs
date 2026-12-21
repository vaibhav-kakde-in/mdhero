use crate::{
    commands::MdFile,
    disk::{Device, Devices, Mode},
};
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BinaryHeap, HashMap, VecDeque},
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant, UNIX_EPOCH},
};
use tauri::Emitter;

const DEPTH: u32 = 3;
const BATCH_PER_WORKER: usize = 16;
// Across requests too, unknown and compound volumes must never overlap the
// known queues. The frontend normally shares a single in-flight request.
static SCAN_GATE: Mutex<()> = Mutex::new(());

#[derive(Default)]
pub struct ScanState {
    requests: Mutex<Requests>,
}

#[derive(Default)]
struct Requests {
    active: HashMap<String, Arc<AtomicBool>>,
    early_cancellations: VecDeque<String>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    scan_id: String,
    completed: usize,
    discovered: usize,
}

#[derive(serde::Serialize)]
pub struct ScanResult {
    pub groups: Vec<Vec<MdFile>>,
    pub directories: usize,
    pub workers: usize,
    pub cancelled: bool,
    #[cfg(test)]
    pub projection_ms: f64,
}

#[tauri::command]
pub async fn scan_pinned_folders(
    app: tauri::AppHandle,
    state: tauri::State<'_, ScanState>,
    folders: Vec<String>,
    mode: Mode,
    scan_id: String,
) -> Result<ScanResult, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut requests = state.requests.lock().map_err(|e| e.to_string())?;
        if requests.active.contains_key(&scan_id) {
            return Err("Duplicate scan ID".into());
        }
        if let Some(index) = requests
            .early_cancellations
            .iter()
            .position(|id| id == &scan_id)
        {
            requests.early_cancellations.remove(index);
            cancel.store(true, Ordering::Relaxed);
        }
        requests.active.insert(scan_id.clone(), cancel.clone());
    }
    let id = scan_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut last_progress = Instant::now();
        scan(&folders, DEPTH, mode, &cancel, |completed, discovered| {
            // The frontend already displays the initial state. Reporting at
            // most 20 times per second avoids filling IPC with tiny batches.
            if last_progress.elapsed() < Duration::from_millis(50) {
                return;
            }
            last_progress = Instant::now();
            let _ = app.emit(
                "pinned-scan-progress",
                Progress {
                    scan_id: id.clone(),
                    completed,
                    discovered,
                },
            );
        })
    })
    .await;
    if let Ok(mut requests) = state.requests.lock() {
        requests.active.remove(&scan_id);
    }
    result.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_pinned_scan(state: tauri::State<'_, ScanState>, scan_id: String) {
    if let Ok(mut requests) = state.requests.lock() {
        if let Some(cancel) = requests.active.get(&scan_id) {
            cancel.store(true, Ordering::Relaxed);
        } else {
            // IPC cancellation can arrive before an async command starts.
            if requests.early_cancellations.len() == 128 {
                requests.early_cancellations.pop_front();
            }
            requests.early_cancellations.push_back(scan_id);
        }
    }
}

#[derive(Clone)]
enum Entry {
    Directory { name: OsString, reparse: bool },
    File { name: OsString, modified: u64 },
}

fn is_reparse(entry: &fs::DirEntry, ty: &fs::FileType) -> bool {
    if ty.is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        // A junction or mounted directory may be a reparse point even when
        // the filesystem reports it as a directory.
        entry.metadata().map_or(true, |m| {
            m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
        })
    }
    #[cfg(not(windows))]
    {
        let _ = entry;
        false
    }
}

fn listing(path: &Path, cancel: &AtomicBool) -> Vec<Entry> {
    if cancel.load(Ordering::Relaxed) {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(path) else {
        return Vec::new();
    };
    let mut result = Vec::new();
    for entry in entries.flatten() {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let markdown = Path::new(&name)
            .extension()
            .is_some_and(|ext| ext == "md" || ext == "markdown" || ext == "mdown" || ext == "mkd");
        let Ok(ty) = entry.file_type() else { continue };
        let reparse = is_reparse(&entry, &ty);
        // Keep the existing fast path for ordinary directory entries. Follow
        // links and reparse points, and resolve their actual storage device
        // before scheduling linked directories.
        let target = if reparse {
            let Ok(metadata) = fs::metadata(entry.path()) else {
                continue;
            };
            metadata.file_type()
        } else {
            ty
        };
        if target.is_dir() {
            if matches!(
                name.to_string_lossy().as_ref(),
                "node_modules" | "target" | "dist" | "build" | ".git" | "__pycache__" | "vendor"
            ) {
                continue;
            }
            result.push(Entry::Directory { name, reparse });
        } else if target.is_file() && markdown {
            let modified = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis() as u64);
            result.push(Entry::File { name, modified });
        }
    }
    result
}

#[derive(Clone)]
struct Job {
    path: PathBuf,
    remaining: u32,
    device: Device,
}

struct Node {
    entries: Vec<Entry>,
    remaining: u32,
}

// Two consecutive samples in the same direction suppress single-batch
// fluctuations. A sample is elapsed batch time per directory.
struct Pace {
    limit: usize,
    workers: usize,
    streak: i8,
}
impl Pace {
    fn new(limit: usize) -> Self {
        Self {
            limit,
            workers: limit,
            streak: 0,
        }
    }
    fn sample(&mut self, elapsed: Duration, items: usize) {
        let per_item = elapsed / items.max(1).min(u32::MAX as usize) as u32;
        let direction = if per_item > Duration::from_millis(4) {
            -1
        } else if per_item < Duration::from_millis(1) {
            1
        } else {
            0
        };
        self.streak = if direction == 0 {
            0
        } else if self.streak.signum() == direction {
            self.streak + direction
        } else {
            direction
        };
        if self.streak <= -2 {
            self.workers = (self.workers / 2).max(1);
            self.streak = 0;
        }
        if self.streak >= 2 {
            self.workers = (self.workers + 1).min(self.limit);
            self.streak = 0;
        }
    }
}

fn map_batch(
    items: &[Job],
    workers: usize,
    cancel: &AtomicBool,
) -> (usize, Vec<(Job, Vec<Entry>)>) {
    if workers == 1 {
        return (
            1,
            items
                .iter()
                .take_while(|_| !cancel.load(Ordering::Relaxed))
                .map(|job| (job.clone(), listing(&job.path, cancel)))
                .collect(),
        );
    }
    let next = AtomicUsize::new(0);
    let work = || {
        let mut results = Vec::new();
        while !cancel.load(Ordering::Relaxed) {
            let Some(job) = items.get(next.fetch_add(1, Ordering::Relaxed)) else {
                break;
            };
            results.push((job.clone(), listing(&job.path, cancel)));
        }
        results
    };
    std::thread::scope(|scope| {
        let threads: Vec<_> = (1..workers)
            .filter_map(|_| std::thread::Builder::new().spawn_scoped(scope, &work).ok())
            .collect();
        let actual_workers = threads.len() + 1;
        let mut results = work();
        for thread in threads {
            results.extend(thread.join().unwrap());
        }
        (actual_workers, results)
    })
}

fn queue(pending: &mut BTreeMap<PathBuf, Job>, job: Job) {
    let key = job.path.clone();
    let item = pending.entry(key).or_insert_with(|| job.clone());
    item.remaining = item.remaining.max(job.remaining);
    if item.device != job.device {
        item.device = Device::UNKNOWN;
    }
}

fn key(root: &Path) -> PathBuf {
    // Path equality normalizes redundant separators and '.' components.
    // Preserve aliases and '..' across links instead of merging paths with
    // potentially different traversal permissions or case-sensitive names.
    if root.is_absolute() {
        root.to_path_buf()
    } else {
        std::env::current_dir().map_or_else(|_| root.to_path_buf(), |dir| dir.join(root))
    }
}

fn children(
    pending: &mut BTreeMap<PathBuf, Job>,
    job: &Job,
    entries: &[Entry],
    cancel: &AtomicBool,
    devices: &mut Devices,
) {
    if job.remaining == 0 {
        return;
    }
    for entry in entries {
        if cancel.load(Ordering::Relaxed) {
            return;
        }
        if let Entry::Directory { name, reparse } = entry {
            let path = job.path.join(name);
            let device = if *reparse {
                devices.resolve(&path)
            } else {
                job.device
            };
            queue(
                pending,
                Job {
                    path,
                    remaining: job.remaining - 1,
                    device,
                },
            );
        }
    }
}

// Keep only the newest 50 paths. The original stable sort used traversal order
// to break timestamp ties, so a later tie must never displace an earlier one.
#[derive(Default)]
struct Newest {
    ranked: BinaryHeap<(Reverse<u64>, usize, PathBuf)>,
    order: usize,
}

impl Newest {
    fn add(&mut self, rel: &Path, name: &OsString, modified: u64) {
        let order = self.order;
        self.order += 1;
        if self.ranked.len() == 50 {
            if self
                .ranked
                .peek()
                .is_some_and(|(Reverse(oldest), _, _)| modified <= *oldest)
            {
                return;
            }
            self.ranked.pop();
        }
        self.ranked.push((Reverse(modified), order, rel.join(name)));
    }

    fn files(self, root: &Path) -> Vec<MdFile> {
        self.ranked
            .into_sorted_vec()
            .into_iter()
            .map(|(Reverse(modified), _, rel_path)| MdFile {
                name: rel_path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned(),
                path: root.join(&rel_path).to_string_lossy().into_owned(),
                rel_path: rel_path.to_string_lossy().into_owned(),
                modified,
            })
            .collect()
    }
}

fn project(
    nodes: &HashMap<PathBuf, Node>,
    dir: &Path,
    rel: &Path,
    remaining: u32,
    files: &mut Newest,
    cancel: &AtomicBool,
) {
    if let Some(node) = nodes.get(dir) {
        for entry in &node.entries {
            if cancel.load(Ordering::Relaxed) {
                return;
            }
            match entry {
                Entry::Directory { name, .. } if remaining > 0 => project(
                    nodes,
                    &dir.join(name),
                    &rel.join(name),
                    remaining - 1,
                    files,
                    cancel,
                ),
                Entry::File { name, modified } => files.add(rel, name, *modified),
                _ => {}
            }
        }
    }
}

pub fn scan(
    folders: &[String],
    depth: u32,
    mode: Mode,
    cancel: &AtomicBool,
    progress: impl FnMut(usize, usize),
) -> ScanResult {
    scan_with_limit(folders, depth, mode, cancel, progress, 4)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            Self(crate::commands::test_support::scratch("folder-scan"))
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    // The pre-batch scanner, retained here as a correctness reference. Follow
    // symbolic links, preserve discovery order for timestamp ties, and cap
    // each folder separately.
    fn reference_scan(root: &Path, depth: u32) -> Vec<MdFile> {
        fn collect(root: &Path, dir: &Path, depth: u32, files: &mut Vec<MdFile>) {
            let Ok(entries) = fs::read_dir(dir) else {
                return;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') {
                    continue;
                }
                let (is_dir, is_file) = match entry.file_type() {
                    Ok(ty) if ty.is_symlink() => (path.is_dir(), path.is_file()),
                    Ok(ty) => (ty.is_dir(), ty.is_file()),
                    Err(_) => continue,
                };
                if is_dir {
                    if depth > 0
                        && !matches!(
                            name.as_str(),
                            "node_modules"
                                | "target"
                                | "dist"
                                | "build"
                                | ".git"
                                | "__pycache__"
                                | "vendor"
                        )
                    {
                        collect(root, &path, depth - 1, files);
                    }
                } else if is_file
                    && path.extension().is_some_and(|ext| {
                        ext == "md" || ext == "markdown" || ext == "mdown" || ext == "mkd"
                    })
                {
                    let modified = entry
                        .metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map_or(0, |d| d.as_millis() as u64);
                    files.push(MdFile {
                        name,
                        path: path.to_string_lossy().into_owned(),
                        rel_path: path
                            .strip_prefix(root)
                            .unwrap()
                            .to_string_lossy()
                            .into_owned(),
                        modified,
                    });
                }
            }
        }
        let mut files = Vec::new();
        collect(root, root, depth, &mut files);
        files.sort_by_key(|file| Reverse(file.modified));
        files.truncate(50);
        files
    }

    #[test]
    fn overlapping_folders_preserve_results_depth_and_skips() {
        let fixture = Fixture::new();
        let root = &fixture.0;
        let mut dir = root.clone();
        for level in 0..=5 {
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join(format!("note-{level}-é-中.md")), "# Note").unwrap();
            dir = dir.join(format!("level-{level}"));
        }
        for excluded in [".hidden", "node_modules", "target"] {
            fs::create_dir(root.join(excluded)).unwrap();
            fs::write(root.join(excluded).join("skip.md"), "# Skip").unwrap();
        }
        fs::write(root.join("ignore.txt"), "# Ignore").unwrap();
        let _ = fs::hard_link(root.join("note-0-é-中.md"), root.join("hard-link.md"));
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("level-0"), root.join("linked-folder")).unwrap();
        #[cfg(windows)]
        let _ = std::os::windows::fs::symlink_dir(root.join("level-0"), root.join("linked-folder"));
        let folders: Vec<_> = [
            root.clone(),
            root.join("level-0"),
            root.join(".hidden"),
            root.join("missing"),
        ]
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
        let cancel = AtomicBool::new(false);
        let expected: Vec<_> = folders
            .iter()
            .map(|folder| reference_scan(Path::new(folder), DEPTH))
            .collect();
        for mode in [Mode::Auto, Mode::Hdd, Mode::Ssd] {
            let result = scan(&folders, DEPTH, mode, &cancel, |_, _| {});
            assert_eq!(
                serde_json::to_string(&result.groups).unwrap(),
                serde_json::to_string(&expected).unwrap()
            );
        }
    }

    #[test]
    fn pacing_uses_two_samples_and_hysteresis() {
        let mut pace = Pace::new(4);
        pace.sample(Duration::from_millis(50), 10);
        assert_eq!(pace.workers, 4);
        pace.sample(Duration::from_millis(50), 10);
        assert_eq!(pace.workers, 2);
        pace.sample(Duration::from_millis(30), 10);
        assert_eq!(pace.workers, 2);
        pace.sample(Duration::from_millis(5), 10);
        pace.sample(Duration::from_millis(5), 10);
        assert_eq!(pace.workers, 3);
        pace.sample(Duration::from_millis(50), 10);
        pace.sample(Duration::from_millis(50), 10);
        assert_eq!(pace.workers, 1);
    }

    #[test]
    fn newest_matches_stable_sort_with_ties() {
        let mut newest = Newest::default();
        let mut reference = Vec::new();
        for i in 0..251 {
            let name = OsString::from(format!("note-{i}-é-中.md"));
            let modified = (i * 13 % 17) as u64;
            newest.add(Path::new(""), &name, modified);
            reference.push((name.to_string_lossy().into_owned(), modified));
        }
        reference.sort_by_key(|(_, modified)| Reverse(*modified));
        reference.truncate(50);
        let actual: Vec<_> = newest
            .files(Path::new("root"))
            .into_iter()
            .map(|f| (f.name, f.modified))
            .collect();
        assert_eq!(actual, reference);
    }

    #[test]
    fn unknown_device_is_conservative_in_every_mode() {
        for mode in [Mode::Auto, Mode::Hdd, Mode::Ssd] {
            assert_eq!(Device::UNKNOWN.limit(mode, 32, 4), 1);
        }
        let fast = Device {
            number: Some(0),
            fast: true,
        };
        assert_eq!(fast.limit(Mode::Auto, 32, 4), 4);
        assert_eq!(fast.limit(Mode::Hdd, 32, 4), 1);
        assert_eq!(fast.limit(Mode::Ssd, 2, 4), 2);
    }

    #[test]
    fn cancellation_before_work_has_no_results() {
        let cancel = AtomicBool::new(true);
        let result = scan(&[".".into()], DEPTH, Mode::Auto, &cancel, |_, _| {});
        assert!(result.cancelled);
        assert_eq!(result.directories, 0);
        assert!(result.groups.is_empty());
    }

    #[test]
    #[ignore = "performance benchmark using a generated temporary tree"]
    fn benchmark_pinned_scans() {
        let fixture = Fixture::new();
        let large = fixture.0.join("large");
        for group in 0..15 {
            for dir in 0..16 {
                let path = large
                    .join(format!("group-{group}"))
                    .join(format!("dir-{dir}"));
                fs::create_dir_all(&path).unwrap();
                for file in 0..24 {
                    let extension = ["md", "markdown", "mdown", "mkd", "txt"][file % 5];
                    fs::write(path.join(format!("file-{file}.{extension}")), "# Note\n").unwrap();
                }
            }
        }
        let cancel = AtomicBool::new(false);
        let cases = [
            ("many-files", vec![large.to_string_lossy().into_owned()]),
            (
                "overlap",
                [
                    large.clone(),
                    large.join("group-1"),
                    large.join("group-1/dir-2"),
                    large.join("group-2"),
                ]
                .iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect(),
            ),
        ];
        let references: HashMap<_, _> = cases
            .iter()
            .map(|(name, folders)| {
                let expected: Vec<_> = folders
                    .iter()
                    .map(|folder| reference_scan(Path::new(folder), DEPTH))
                    .collect();
                (*name, serde_json::to_string(&expected).unwrap())
            })
            .collect();
        for iteration in 0..=9 {
            // Zero denotes the previous, independent reference scan for each root.
            let mut limits = [0, 1, 2, 4, 8];
            if iteration % 2 == 1 {
                limits.reverse();
            }
            for limit in limits {
                for (name, folders) in &cases {
                    let start = Instant::now();
                    if limit == 0 {
                        let groups: Vec<_> = folders
                            .iter()
                            .map(|folder| reference_scan(Path::new(folder), DEPTH))
                            .collect();
                        let elapsed = start.elapsed().as_secs_f64() * 1000.0;
                        assert_eq!(references[name], serde_json::to_string(&groups).unwrap());
                        println!("MEASURE,{name},{iteration},reference,1,,{elapsed:.6},");
                        continue;
                    }
                    let result =
                        scan_with_limit(folders, DEPTH, Mode::Ssd, &cancel, |_, _| {}, limit);
                    let elapsed = start.elapsed().as_secs_f64() * 1000.0;
                    let content = serde_json::to_string(&result.groups).unwrap();
                    assert_eq!(references[name], content);
                    println!(
                        "MEASURE,{name},{iteration},{limit},{},{},{elapsed:.6},{:.6}",
                        result.workers, result.directories, result.projection_ms
                    );
                }
            }
        }
    }
}

fn scan_with_limit(
    folders: &[String],
    depth: u32,
    mode: Mode,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize, usize),
    max_lanes: usize,
) -> ScanResult {
    let _gate = SCAN_GATE.lock().unwrap_or_else(|e| e.into_inner());
    let cpu = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .clamp(1, 8);
    let mut pending = BTreeMap::new();
    let mut nodes: HashMap<PathBuf, Node> = HashMap::new();
    let mut paces: HashMap<Option<u32>, Pace> = HashMap::new();
    let mut devices = Devices::default();
    let mut peak_workers = 0;
    for folder in folders {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        if folder.is_empty() {
            continue;
        }
        let path = key(Path::new(folder));
        if path.is_dir() {
            queue(
                &mut pending,
                Job {
                    device: devices.resolve(&path),
                    path,
                    remaining: depth,
                },
            );
        }
    }
    progress(0, pending.len());
    while !pending.is_empty() && !cancel.load(Ordering::Relaxed) {
        let mut queues: BTreeMap<Option<u32>, Vec<Job>> = BTreeMap::new();
        for (_, job) in std::mem::take(&mut pending) {
            if let Some(node) = nodes.get_mut(&job.path) {
                if job.remaining > node.remaining {
                    node.remaining = job.remaining;
                    children(&mut pending, &job, &node.entries, cancel, &mut devices);
                }
            } else {
                queues.entry(job.device.number).or_default().push(job);
            }
        }
        while !queues.is_empty() && !cancel.load(Ordering::Relaxed) {
            let mut active = Vec::new();
            let mut slots = cpu;
            let unknown = queues.contains_key(&None);
            for (device, jobs) in &mut queues {
                if slots == 0 || (unknown && device.is_some()) {
                    break;
                }
                let limit = jobs
                    .iter()
                    .map(|j| j.device.limit(mode, cpu, max_lanes))
                    .min()
                    .unwrap_or(1);
                let pace = paces.entry(*device).or_insert_with(|| Pace::new(limit));
                pace.limit = pace.limit.min(limit);
                pace.workers = pace.workers.min(pace.limit);
                let workers = pace.workers.min(slots).min(jobs.len());
                slots -= workers;
                let count = jobs.len().min(workers * BATCH_PER_WORKER);
                let batch: Vec<_> = jobs.drain(..count).collect();
                active.push((*device, workers, batch));
            }
            queues.retain(|_, jobs| !jobs.is_empty());
            let run = |device, workers, batch: &[Job]| {
                let start = Instant::now();
                let (actual, results) = map_batch(batch, workers, cancel);
                (device, start.elapsed(), actual, results)
            };
            let completed = if active.len() == 1 {
                let (device, workers, batch) = &active[0];
                vec![run(*device, *workers, batch)]
            } else {
                std::thread::scope(|scope| {
                    active
                        .iter()
                        .map(|(device, workers, batch)| {
                            scope.spawn(|| run(*device, *workers, batch))
                        })
                        .collect::<Vec<_>>()
                        .into_iter()
                        .map(|handle| handle.join().unwrap())
                        .collect()
                })
            };
            peak_workers =
                peak_workers.max(completed.iter().map(|(_, _, workers, _)| workers).sum());
            for (device, elapsed, _, results) in completed {
                if results.is_empty() {
                    continue;
                }
                paces
                    .get_mut(&device)
                    .unwrap()
                    .sample(elapsed, results.len());
                for (job, entries) in results {
                    if cancel.load(Ordering::Relaxed) {
                        break;
                    }
                    children(&mut pending, &job, &entries, cancel, &mut devices);
                    nodes.insert(
                        job.path,
                        Node {
                            entries,
                            remaining: job.remaining,
                        },
                    );
                }
            }
            progress(
                nodes.len(),
                nodes.len() + pending.len() + queues.values().map(Vec::len).sum::<usize>(),
            );
        }
    }
    #[cfg(test)]
    let projection_start = Instant::now();
    let groups = folders
        .iter()
        .map(|folder| {
            if folder.is_empty() {
                return Vec::new();
            }
            let root = Path::new(folder);
            let mut files = Newest::default();
            project(&nodes, &key(root), Path::new(""), depth, &mut files, cancel);
            files.files(root)
        })
        .collect();
    let cancelled = cancel.load(Ordering::Relaxed);
    ScanResult {
        groups: if cancelled { Vec::new() } else { groups },
        directories: nodes.len(),
        workers: peak_workers,
        cancelled,
        #[cfg(test)]
        projection_ms: projection_start.elapsed().as_secs_f64() * 1000.0,
    }
}
