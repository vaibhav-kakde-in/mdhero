//! Integration test for the macOS window-tiling fix.
//!
//! macOS only injects the standard window commands — Minimize/Zoom plus the
//! Sequoia "Move & Resize" tiling shortcuts (fn+Control+arrows) — into the
//! submenu that `AppHandle::set_menu` registers as the NSApp windows menu, and
//! it selects that submenu purely by id (`WINDOW_SUBMENU_ID`). If the app menu
//! ever loses a submenu carrying this exact id, the tiling shortcuts silently
//! break again (the original bug).
//!
//! muda menu objects can only be constructed on the main thread, so this target
//! sets `harness = false` (see Cargo.toml) and runs the assertions from `main`,
//! which executes on the process's main thread.

fn main() {
    // The build matrix is macOS + Windows. muda needs a desktop GUI stack
    // (GTK on Linux); skip elsewhere so `cargo test` stays green off-target.
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    run();

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    eprintln!("skipping window-menu test on this platform");
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn run() {
    use tauri::menu::WINDOW_SUBMENU_ID;

    let app = tauri::test::mock_app();
    let menu = mdhero_lib::menu::create_menu(app.handle()).expect("menu should build");

    let window_item = menu.get(WINDOW_SUBMENU_ID).unwrap_or_else(|| {
        panic!(
            "a submenu with WINDOW_SUBMENU_ID ({WINDOW_SUBMENU_ID:?}) must exist so \
             AppHandle::set_menu registers it as the windows menu and macOS injects \
             the Minimize/Zoom + Move & Resize tiling shortcuts"
        )
    });

    let submenu = window_item
        .as_submenu()
        .expect("the WINDOW_SUBMENU_ID entry must be a submenu");

    assert_eq!(submenu.text().unwrap(), "Window");
    // We supply Minimize + Zoom; macOS appends Move & Resize and the live window
    // list at runtime. Omitting close_window keeps Cmd+W bound to "Close Tab".
    assert_eq!(
        submenu.items().unwrap().len(),
        2,
        "window submenu should expose exactly Minimize and Zoom"
    );

    // Hide, Hide Others and Show All are macOS only: on Windows a hidden window
    // could not be brought back (#291).
    let app_menu = menu.items().unwrap().remove(0);
    let hide_items = app_menu
        .as_submenu()
        .expect("the first menu should be the app menu")
        .items()
        .unwrap()
        .iter()
        .filter_map(|item| item.as_predefined_menuitem()?.text().ok())
        .filter(|text| !text.is_empty())
        .count();
    assert_eq!(hide_items, if cfg!(target_os = "macos") { 3 } else { 0 });

    // The pre-existing Edit > Find item (Cmd+F) must remain intact.
    let edit = menu
        .items()
        .unwrap()
        .into_iter()
        .find_map(|item| {
            let submenu = item.as_submenu()?;
            (submenu.text().ok()? == "Edit").then(|| submenu.clone())
        })
        .expect("Edit submenu should exist");
    assert!(
        edit.get("find").is_some(),
        "Edit > Find (Cmd+F) should be preserved"
    );

    // File > Print (#89) must exist, be enabled, and carry the platform
    // accelerator — it is the only discoverable way to print on Windows.
    let file = menu
        .items()
        .unwrap()
        .into_iter()
        .find_map(|item| {
            let submenu = item.as_submenu()?;
            (submenu.text().ok()? == "File").then(|| submenu.clone())
        })
        .expect("File submenu should exist");
    let print = file
        .get("print")
        .expect("File > Print should exist");
    let print = print.as_menuitem().expect("File > Print should be a plain item");
    assert_eq!(print.text().unwrap(), "Print...");
    assert!(print.is_enabled().unwrap(), "File > Print should be enabled");

    // File > Save As (#164) must exist and be enabled; its id is what lib.rs
    // routes to the frontend's __mdhero_save_as.
    let save_as = file
        .get("save_as")
        .expect("File > Save As should exist");
    let save_as = save_as.as_menuitem().expect("File > Save As should be a plain item");
    assert_eq!(save_as.text().unwrap(), "Save As...");
    assert!(save_as.is_enabled().unwrap(), "File > Save As should be enabled");

    // A translated menu (Settings → Language) must keep the tiling id: the
    // label changes, the id macOS looks for does not.
    let labels = mdhero_lib::menu::MenuLabels::from([
        ("menu.window".to_string(), "Fenêtre".to_string()),
        ("menu.print".to_string(), "Imprimer...".to_string()),
        ("menu.saveAs".to_string(), "Enregistrer sous...".to_string()),
    ]);
    let localized = mdhero_lib::menu::create_menu_with_labels(app.handle(), &labels)
        .expect("localized menu should build");
    let window_item = localized
        .get(WINDOW_SUBMENU_ID)
        .expect("a localized menu must keep the WINDOW_SUBMENU_ID submenu");
    assert_eq!(window_item.as_submenu().unwrap().text().unwrap(), "Fenêtre");
    let print = localized
        .items()
        .unwrap()
        .into_iter()
        .find_map(|item| item.as_submenu()?.get("print"))
        .expect("the localized menu should still have File > Print");
    assert_eq!(print.as_menuitem().unwrap().text().unwrap(), "Imprimer...");
    let save_as = localized
        .items()
        .unwrap()
        .into_iter()
        .find_map(|item| item.as_submenu()?.get("save_as"))
        .expect("the localized menu should still have File > Save As");
    assert_eq!(save_as.as_menuitem().unwrap().text().unwrap(), "Enregistrer sous...");

    println!("ok: Window submenu present with tiling id; Edit > Find preserved; File > Print and Save As present; labels localize");
}
