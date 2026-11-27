import type { AppealStatus, PortalCase } from "@academorix/oversight-api";

/*
 * What the academy's portal offers on a case (no React; the node test runs this file as it is). The server
 * answers which step may be appealed and whether the window is still open (`appealable`), and the appeal the
 * academy already filed (`appeal`); the screen only turns that into the one thing offered:
 *
 *   view       an appeal exists: read where it stands
 *   file       the window is open: file the appeal
 *   file_late  the window has closed: it may still be filed, and the committee chair decides whether to accept it
 *   none       nothing to appeal (no appealable step, or the case is closed with no appeal)
 */

export type AppealOffer = "view" | "file" | "file_late" | "none";

export function appealOffer(c: Pick<PortalCase, "appeal" | "appealable" | "closed">): AppealOffer {
  if (c.appeal) return "view";
  if (!c.appealable || c.closed) return "none";
  return c.appealable.open ? "file" : "file_late";
}

/** An appeal still moving: the committee has not decided (the academy can come back to read it). */
export const appealIsOpen = (status: AppealStatus): boolean =>
  status === "late_waiting" || status === "in_progress" || status === "decision_proposed";

/** The words' key for the status the academy reads (the academy never sees a confirmation count). */
export const academyAppealStatusKey = (
  status: AppealStatus,
): Exclude<AppealStatus, "decision_proposed"> =>
  status === "decision_proposed" ? "in_progress" : status;
