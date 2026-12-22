//! Printing and Save as PDF.

/// Margin on every side of a printed page, in points: 0.75 inch.
#[cfg(target_os = "macos")]
const PAGE_MARGIN: f64 = 54.0;

/// Open the print dialog for the page.
///
/// Only macOS needs this. Tauri replaces `window.print()` there with a call
/// that prints with no margins, so the text ran to the edge of the paper
/// (#152). This makes the same call with margins. A CSS `@page` margin is not
/// a way out: WebKit applies it to the layout, but the print dialog still
/// places each page as if the top and bottom margins were zero, which pushes
/// the text down and off the bottom of the page.
#[tauri::command]
pub fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return window.with_webview(print_with_margins).map_err(|e| e.to_string());
    #[cfg(not(target_os = "macos"))]
    return window.print().map_err(|e| e.to_string());
}

/// `with_webview` runs this on the main thread, which AppKit requires.
#[cfg(target_os = "macos")]
fn print_with_margins(webview: tauri::webview::PlatformWebview) {
    use objc2::runtime::NSObjectProtocol;
    use objc2_app_kit::NSPrintInfo;
    use objc2_web_kit::WKWebView;

    // SAFETY: `inner` is the window's live WKWebView, and we are on the main
    // thread. The calls are the ones wry makes to print, apart from the margins.
    unsafe {
        let view: &WKWebView = &*webview.inner().cast();
        // Added in macOS 11.
        if !view.respondsToSelector(objc2::sel!(printOperationWithPrintInfo:)) {
            return;
        }
        let Some(window) = view.window() else { return };

        let info = NSPrintInfo::sharedPrintInfo();
        info.setTopMargin(PAGE_MARGIN);
        info.setRightMargin(PAGE_MARGIN);
        info.setBottomMargin(PAGE_MARGIN);
        info.setLeftMargin(PAGE_MARGIN);

        let operation = view.printOperationWithPrintInfo(&info);
        operation.setCanSpawnSeparateThread(true);
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            &window,
            None,
            None,
            std::ptr::null_mut(),
        );
    }
}
