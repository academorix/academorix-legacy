// Academorix file contract:
// Purpose: the session-wide locks: every permission denied, downloads cancelled, the CSP on every document response.
// Boundary: decisions only, over a small port main.ts wires to the default session.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (permission handlers deny; notifications only from main); README "Hardening".

export interface SessionPort {
  setPermissionRequestHandler(
    handler: (permission: string, done: (granted: boolean) => void) => void,
  ): void;
  setPermissionCheckHandler(handler: (permission: string) => boolean): void;
  setDevicePermissionHandler(handler: () => boolean): void;
  /** Wired to the session's 'will-download': the item is cancelled. */
  onWillDownload(handler: (cancel: () => void) => void): void;
  /** Wired to webRequest.onHeadersReceived for main and sub frames: the headers to answer with. */
  onDocumentHeaders(
    handler: (headers: Readonly<Record<string, readonly string[]>>) => Record<string, string[]>,
  ): void;
}

/** Headers with our CSP in place of any the response carried (matched case-insensitively). */
export function withCsp(
  headers: Readonly<Record<string, readonly string[]>>,
  csp: string,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [name, values] of Object.entries(headers))
    if (name.toLowerCase() !== "content-security-policy") out[name] = [...values];
  out["Content-Security-Policy"] = [csp];
  return out;
}

/**
 * No camera, microphone, location, notifications, clipboard read, MIDI, HID, serial or USB for the
 * page: the app shows notifications from main, so the page never holds the permission. Files leave
 * only through a dialog main opens (plan R2 `files.save`), never as a download.
 */
export function hardenSession(port: SessionPort, csp: string): void {
  port.setPermissionRequestHandler((_permission, done) => done(false));
  port.setPermissionCheckHandler(() => false);
  port.setDevicePermissionHandler(() => false);
  port.onWillDownload((cancel) => cancel());
  port.onDocumentHeaders((headers) => withCsp(headers, csp));
}

/**
 * The venue wall's own session (ACA-1236): the same locks (every permission denied, downloads cancelled). Its page is
 * the console's web host, which sends its own CSP; ours names app://console and the API only, so it is not put on it.
 */
export function hardenWallSession(port: Omit<SessionPort, "onDocumentHeaders">): void {
  port.setPermissionRequestHandler((_permission, done) => done(false));
  port.setPermissionCheckHandler(() => false);
  port.setDevicePermissionHandler(() => false);
  port.onWillDownload((cancel) => cancel());
}
