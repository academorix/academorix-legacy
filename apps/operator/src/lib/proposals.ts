import type { OpsProposal, OpsProposalStatus } from "@academorix/api";

/*
 * Ops > Proposals (R1-32c, ACA-1015; board OpsProposal), pure: how a proposal to a lead academy
 * reads in the list and on its page, and which moves the page offers.
 *
 * Every operator reads; the roster's `billing` writes and moves proposals (the screens hide the
 * controls without it, the support service answers `not_found` anyway). Where a proposal may move
 * is the contract's `OPS_PROPOSAL_MOVES`, which the screen passes in; the server decides. A sent
 * proposal past its last day reads as expired: it can still be declined or withdrawn, never
 * accepted. Days are UTC days (`YYYY-MM-DD`), as the server counts them.
 */

/** The roster capability that writes and moves a proposal. */
export const PROPOSAL_CAPABILITY = "billing";

/** How long a new proposal stands, the choices offered; 30 days unless sales picks another. */
export const VALID_DAY_CHOICES = [14, 30, 60, 90] as const;
export type ValidDays = (typeof VALID_DAY_CHOICES)[number];
export const DEFAULT_VALID_DAYS: ValidDays = 30;

/** The choice a picker's key names (`"30"` is 30 days), or null when it names none. */
export const validDaysOf = (key: string): ValidDays | null =>
  VALID_DAY_CHOICES.find((d) => String(d) === key) ?? null;

const DAY_MS = 86_400_000;

/** Today's UTC day, `YYYY-MM-DD`. */
export const utcDay = (now: number = Date.now()): string =>
  new Date(now).toISOString().slice(0, 10);

/** The last day of an offer that stands `days` from today. */
export const validUntilFor = (days: number, now: number = Date.now()): string =>
  utcDay(now + Math.max(0, Math.floor(days)) * DAY_MS);

/** What a proposal shows: its status, or `expired` for a sent one past its last day. */
export type ShownStatus = OpsProposalStatus | "expired";

export function shownStatus(
  p: Pick<OpsProposal, "status" | "validUntil">,
  today: string = utcDay(),
): ShownStatus {
  return p.status === "sent" && p.validUntil < today ? "expired" : p.status;
}

export type ProposalTone = "danger" | "warning" | "accent" | "success" | "default";

/** A shown status's tone; the chip still says the word (colour is never the only signal). */
export function statusTone(s: ShownStatus): ProposalTone {
  switch (s) {
    case "sent":
      return "accent";
    case "accepted":
      return "success";
    case "declined":
      return "danger";
    case "expired":
      return "warning";
    default:
      return "default";
  }
}

/** Whether the proposal can still move (a draft or a sent one). */
export const isOpen = (p: Pick<OpsProposal, "status">): boolean =>
  p.status === "draft" || p.status === "sent";

/**
 * The moves the page offers for a proposal: the contract's list for its status, without
 * `accepted` once its last day has passed (the server refuses that too).
 */
export function moveChoices(
  p: Pick<OpsProposal, "status" | "validUntil">,
  moves: Readonly<Record<OpsProposalStatus, readonly OpsProposalStatus[]>>,
  today: string = utcDay(),
): OpsProposalStatus[] {
  const expired = shownStatus(p, today) === "expired";
  return moves[p.status].filter((m) => !(expired && m === "accepted"));
}

/** Whole days from `today` to the last day (0 on the day itself, negative once past). */
export function daysLeft(validUntil: string, today: string = utcDay()): number {
  const end = Date.parse(`${validUntil}T00:00:00Z`);
  const start = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return 0;
  return Math.round((end - start) / DAY_MS);
}

/** The counts above the list: drafts, sent and still standing, accepted in the last 30 days. */
export function proposalCounts(
  items: readonly Pick<OpsProposal, "status" | "validUntil" | "closedAt">[],
  now: number = Date.now(),
): { drafts: number; awaiting: number; accepted30d: number } {
  const today = utcDay(now);
  const since = now - 30 * DAY_MS;
  let drafts = 0;
  let awaiting = 0;
  let accepted30d = 0;
  for (const p of items) {
    if (p.status === "draft") drafts += 1;
    else if (p.status === "sent" && p.validUntil >= today) awaiting += 1;
    else if (p.status === "accepted" && p.closedAt && Date.parse(p.closedAt) >= since)
      accepted30d += 1;
  }
  return { drafts, awaiting, accepted30d };
}

/** Whether the compose form may be sent (the note's personal-data check is the caller's). */
export function composeReady(d: {
  tenantId: string | null;
  chargeCount: number;
  note: string;
  noteMax: number;
}): boolean {
  return !!d.tenantId && d.chargeCount > 0 && d.note.trim().length <= d.noteMax;
}

/** The note to send: trimmed, or absent when empty. */
export function noteToSend(note: string): string | undefined {
  const s = note.trim();
  return s.length > 0 ? s : undefined;
}
