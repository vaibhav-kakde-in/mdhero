fn main() {
    tauri_build::build();
    add_common_controls_to_tests();
}

// `tauri_build` embeds the Common Controls 6 manifest in the app binary only. A
// test binary that builds menus imports symbols that exist only in that version,
// so without it Windows kills it with STATUS_ENTRYPOINT_NOT_FOUND.
fn add_common_controls_to_tests() {
    let target = |key: &str| std::env::var(key).unwrap_or_default();
    if target("CARGO_CFG_TARGET_OS") != "windows" || target("CARGO_CFG_TARGET_ENV") != "msvc" {
        return;
    }
    println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
    println!(
        "cargo:rustc-link-arg-tests=/MANIFESTDEPENDENCY:type='win32' \
         name='Microsoft.Windows.Common-Controls' version='6.0.0.0' \
         processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'"
    );
}
