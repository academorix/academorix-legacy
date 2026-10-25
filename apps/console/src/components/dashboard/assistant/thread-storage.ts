/*
 * Where the assistant thread is kept on this tab (sessionStorage): one per academy × person,
 * dropped when the session ends (CXF-003). Separate from the panel so the session code can
 * clear it without loading the assistant.
 */

const THREAD_PREFIX = "academorix.console.assistant.";

/** `owner` = `<tenant>.<user>`. */
export const threadKey = (owner: string) => `${THREAD_PREFIX}thread.v3.${owner}`;

/** Drops every assistant thread on this tab (also the old unkeyed `thread.v2`). */
export function clearAssistantThreads(): void {
  try {
    const s = window.sessionStorage;
    for (const k of Object.keys(s)) if (k.startsWith(THREAD_PREFIX)) s.removeItem(k);
  } catch {
    /* storage blocked: nothing was kept */
  }
}
