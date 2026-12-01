import { assistantStatus } from "./assistant.mjs";

/*
 * The Help Centre Assistant's page state (ACA-2732), in memory only: whether the backend has it on
 * (asked once per page view, `GET /api/assistant`), and the request the top bar's "Ask the
 * Assistant" sends the search dialog (a window event; Fumadocs mounts the dialog with the page and
 * opens it later). Nothing is stored in the browser.
 */

let status: Promise<{ enabled: boolean; siteKey: string | null }> | null = null;

/** The Assistant's status, asked once per page view. */
function statusOnce(): Promise<{ enabled: boolean; siteKey: string | null }> {
  status ??= assistantStatus();
  return status;
}

/** Whether the Assistant is on, asked once per page view. */
export function assistantOn(): Promise<boolean> {
  return statusOnce().then((s) => s.enabled);
}

/** The public Turnstile site key while the backend asks for the check (ACA-2952), else null. */
export function assistantSiteKey(): Promise<string | null> {
  return statusOnce().then((s) => s.siteKey);
}

/** The window event the top bar's "Ask the Assistant" sends just before it opens the search dialog. */
export const ASK_EVENT = "academorix:help-ask";

/** Ask the (always mounted) search dialog to open on the Assistant. */
export function requestAskView(): void {
  window.dispatchEvent(new Event(ASK_EVENT));
}
