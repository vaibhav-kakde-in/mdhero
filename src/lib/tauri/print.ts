import { invoke } from "@tauri-apps/api/core";
import { isMac } from "../utils/platform";

/**
 * Open the print dialog. On macOS this goes through our own command, because
 * Tauri's `window.print()` there prints with no page margins (#152, print.rs).
 */
export function printPage(): void {
  if (isMac()) invoke("print_page").catch((err) => console.error("Failed to print:", err));
  else window.print();
}
