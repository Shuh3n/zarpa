/** True when the app runs on macOS. The webview's user agent names the computer. */
export function isMac(): boolean {
  return navigator.userAgent.includes("Macintosh");
}
