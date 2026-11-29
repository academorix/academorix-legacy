import type { ReactNode } from "react";

/*
 * First-run cards (the checklist, "Finish later" journeys, families to chase, "Get the apps"): the
 * cards a dashboard shows between the role home's band and its widgets, each only when its reads
 * say so. No layout shift on the home (CTO 27 Nov, ui.md 5g.13): a card's presence is decided
 * once, when the dashboard's body first paints, and kept for the visit.
 *
 *   - The body waits for every card's reads (and the person's layout setting, which decides the
 *     grid) together with the role home's boot, at most the boot wait (`BOOT_WAIT_MS`).
 *   - At that moment each card is there if its reads have answered and say so; a card whose reads
 *     are still out stays absent for this visit (it shows on the next one).
 *   - A card never paints a skeleton that later collapses, and never pops in after the body
 *     painted. What the person does inside a painted card (dismiss it, resend the last invite) may
 *     still remove it: that follows their own press.
 *
 * Pure TypeScript, tested by `first-run-model.test.ts` under node:test.
 */

/** What a card's reads say: answered (`settled`, a failure too) and whether the card is there. */
export interface FirstRunRead {
  settled: boolean;
  show: boolean;
}

/**
 * A card between the band and the widgets that is there only when its reads say so. The module
 * that owns the card gives its read rule (below) and its body; the dashboard decides.
 */
export interface FirstRunCard {
  /** Stable within the dashboard. */
  id: string;
  read: FirstRunRead;
  render: () => ReactNode;
}

/** Which cards the body shows, by card id; decided once. */
export type FirstRunDecision = Readonly<Record<string, boolean>>;

/** Whether the dashboard's body may paint: the role home's boot is open, and every read it shapes answered or the wait ran out. */
export function firstRunOpen(input: {
  /** The role home's boot let the body paint (true outside a role home). */
  homeReady: boolean;
  reads: readonly FirstRunRead[];
  /** The person's layout setting has answered (it decides the grid). */
  settingsSettled: boolean;
  /** The boot wait ran out. */
  waited: boolean;
}): boolean {
  if (!input.homeReady) return false;
  return input.waited || (input.settingsSettled && input.reads.every((r) => r.settled));
}

/**
 * The decision after this render: null until the body opens; then each card's answer at that
 * moment (an unanswered read counts as absent), never changed after. Returns `prev` itself once
 * decided.
 */
export function latchFirstRun(
  prev: FirstRunDecision | null,
  open: boolean,
  cards: readonly { id: string; read: FirstRunRead }[],
): FirstRunDecision | null {
  if (prev) return prev;
  if (!open) return null;
  return Object.fromEntries(cards.map((c) => [c.id, c.read.settled && c.read.show]));
}

// --- each card's rule --------------------------------------------------------------------------

/** "Families to chase": for `guardians.manage` only; there when an invite waits, or to say the list failed. */
export function familiesToChaseRead(input: {
  allowed: boolean;
  /** Invites waiting; undefined while the list is out. */
  invites: number | undefined;
  failed: boolean;
}): FirstRunRead {
  if (!input.allowed) return { settled: true, show: false };
  if (input.invites !== undefined) return { settled: true, show: input.invites > 0 };
  return { settled: input.failed, show: input.failed };
}

/** "Get the apps": never in the desktop app or a phone's browser; else unless dismissed or signed in on the app. */
export function getAppsRead(input: {
  /** The desktop app, or a phone's browser: the card is never for them. */
  elsewhere: boolean;
  dismissalsReady: boolean;
  dismissed: boolean;
  /** The sign-in history is still out. */
  historyPending: boolean;
  signedInOnApp: boolean;
}): FirstRunRead {
  if (input.elsewhere) return { settled: true, show: false };
  if (input.dismissalsReady && input.dismissed) return { settled: true, show: false };
  if (!input.dismissalsReady || input.historyPending) return { settled: false, show: false };
  return { settled: true, show: !input.signedInOnApp };
}

/**
 * The first-run checklist: a self-served academy on its trial (or `?welcome=1`), for those who
 * manage it. The plan is waited for even on `?welcome=1`: the card draws the plan's limits and usage
 * (its meter and summary line), so painting before it would grow the card after paint.
 */
export function checklistRead(input: {
  canManage: boolean;
  tenantId: string;
  welcome: boolean;
  /** The plan's status (`trialing` for a self-served academy); none for a provisioned academy. */
  planStatus: string | null | undefined;
  planSettled: boolean;
  dismissalsReady: boolean;
  dismissed: boolean;
  /** The readiness read the list is drawn from has data. */
  readiness: boolean;
  readinessSettled: boolean;
}): FirstRunRead {
  if (!input.canManage || !input.tenantId) return { settled: true, show: false };
  if (!input.planSettled) return { settled: false, show: false };
  if (!input.welcome && input.planStatus !== "trialing") return { settled: true, show: false };
  if (!input.dismissalsReady) return { settled: false, show: false };
  if (input.dismissed) return { settled: true, show: false };
  if (!input.readinessSettled) return { settled: false, show: false };
  return { settled: true, show: input.readiness };
}

/**
 * The resume card: a journey left with "Finish later", or a security step put off and not done
 * since. When a security step was put off the security read is waited for even with journeys to
 * list: it decides the reminder row and moves the step from "to finish" to "done".
 */
export function resumeRead(input: {
  /** The journey summary has answered (a failure counts: no card). */
  summarySettled: boolean;
  /** Rows the card would list from the summary. */
  rows: number;
  /** A security step was put off. */
  reminderAsked: boolean;
  /** The member's security read has answered (it says whether they enrolled since). */
  securitySettled: boolean;
  enrolled: boolean;
}): FirstRunRead {
  if (!input.summarySettled) return { settled: false, show: false };
  if (input.reminderAsked && !input.securitySettled) return { settled: false, show: false };
  if (input.rows > 0) return { settled: true, show: true };
  return { settled: true, show: input.reminderAsked && !input.enrolled };
}
