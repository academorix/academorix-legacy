import type { Application, ApplicationStatus } from "@academorix/oversight-api";

/*
 * What the registration screens decide about an application (no React; the node test runs this file as it is).
 * The server moves an application (`received`, `in_review`, `needs_information`, then `approved` or `declined`);
 * what is here says what the screen offers for a state, and nothing the server would refuse:
 *
 *   open        not decided yet
 *   decisions   approve and decline, except that an application waiting for information can only be declined
 *   moreInfo    asking for more information, offered while the application can be looked at
 *   poll        how soon to read it again: the server's clock brings a reply and starts a review
 */

export const APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  "received",
  "in_review",
  "needs_information",
  "approved",
  "declined",
];

export const isOpen = (status: ApplicationStatus): boolean =>
  status !== "approved" && status !== "declined";

export type Decision = "approve" | "decline";

/** The decisions the official may take: an open request for information blocks approving, never declining. */
export function decisionsFor(app: Pick<Application, "status" | "can">): readonly Decision[] {
  if (!app.can.decide || !isOpen(app.status)) return [];
  return app.status === "needs_information" ? ["decline"] : ["approve", "decline"];
}

/** Asking for more information needs the right to, an application still open and no request already waiting. */
export const canRequestInformation = (app: Pick<Application, "status" | "can">): boolean =>
  app.can.requestInformation && (app.status === "received" || app.status === "in_review");

/** How often an application is read again, or `false` when it is settled. */
export function pollMs(status: ApplicationStatus | undefined): number | false {
  return status === "received" || status === "needs_information" ? 5000 : false;
}

/** What a decision's answer says happened, by the status it came back with. */
export type DecisionResult = "approved" | "declined" | "second_approval";

export function decisionResult(decision: Decision, status: ApplicationStatus): DecisionResult {
  if (status === "approved") return "approved";
  if (status === "declined") return "declined";
  // The approvals engine holds an approval for a second approver: the application is `in_review`.
  return decision === "approve" ? "second_approval" : "declined";
}

/** The event that started the current wait for information, if any. */
export function lastRequest(app: Pick<Application, "timeline">) {
  return [...app.timeline].reverse().find((e) => e.kind === "information_requested") ?? null;
}
