/** Window events platform pieces use to ask each other for something (spec 051). */

/**
 * Ask the help panel (HelpButton) to open, wherever it is mounted. The optional `detail`
 * `{ category }` says where the request came from (default "panel"; "story" from a tour);
 * `{ contact }` opens straight on Contact support with that ticket category ("billing").
 */
export const OPEN_HELP_EVENT = "academorix:open-help";

/** Ask the shell to open the Preferences drawer. */
export const OPEN_PREFERENCES_EVENT = "academorix:open-preferences";
/**
 * Ask the shell to open the account drawer. `detail.view` picks the view: "root" (default),
 * "preferences", "notifications" or "privacy". OPEN_PREFERENCES_EVENT is the same drawer on its
 * Preferences view.
 */
export const OPEN_ACCOUNT_EVENT = "academorix:open-account";
/** Ask the shell to open the command center (⌘K). */
export const OPEN_PALETTE_EVENT = "academorix:open-palette";
/** Ask the shell to open the keyboard shortcuts sheet (desktop Help menu). */
export const OPEN_SHORTCUTS_EVENT = "academorix:open-shortcuts";
/**
 * Ask the shell to open the jobs centre (V2): the member's running and recent imports, exports and
 * bulk work. `detail.jobId` brings that job to the front.
 */
export const OPEN_JOBS_EVENT = "academorix:open-jobs";

/** Open the jobs centre, on `jobId` when given (from a toast, a drawer, the bell, ⌘K). */
export function openJobs(jobId?: string | null): void {
  window.dispatchEvent(new CustomEvent(OPEN_JOBS_EVENT, { detail: { jobId: jobId ?? null } }));
}
