/*
 * The end of an academy's service, after its trial expires or its agreement ends (Legal & Compliance
 * Framework v2.2, technical items T09 and T11; Academy Terms "after termination or trial expiry",
 * the DPA's return and deletion clause and the Privacy Policy's retention table):
 *
 *   days 1–30 after the end    restricted read-only access and export
 *   days 31–90                 restricted archive: the data is held, nothing is exported, and only
 *                              choosing a plan brings the academy back
 *   by the end of day 90       active data deleted (tenant erasure, apps/academorix/docs/src/internal/policies/tenant-erasure.md);
 *                              backups roll off on their own cycle and restored copies obey the
 *                              erasure tombstones
 *
 * An earlier deletion request is honoured (the owner closes the academy). Day 1 starts at the end
 * instant, so day N is [end + (N−1) days, end + N days). Pure: the trial sweep, the erasure
 * sweep, the notices and their tests share it.
 *
 * Trial notices (T11): 7 days and 1 day before the trial ends, on the day it ends, and 30, 60, 83
 * and 89 days after it; "completion" is the certificate of erasure the owner recorded at closing
 * is mailed once every service has erased its data. Expiry never converts to a paid plan: a charge
 * needs the academy's own billing authorization (checkout), which the sweep never creates.
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export const END_OF_SERVICE = {
  /** Days 1–30: read-only access and export. */
  exportDays: 30,
  /** Active data is deleted by the end of this day. */
  deleteByDay: 90,
  /**
   * Erasure starts this many hours before the end of day 90, so every service's run (and its
   * receipt) lands inside day 90, not after it.
   */
  eraseLeadHours: 12,
} as const;

/** Where an ended academy stands: `export` (days 1–30), `archive` (31–90), then `erase_due`. */
export type EndOfServicePhase = "export" | "archive" | "erase_due";

/** When the export window closes and the restricted archive starts (the start of day 31). */
export const archiveStartsAt = (endedAt: Date): Date =>
  new Date(endedAt.getTime() + END_OF_SERVICE.exportDays * DAY_MS);

/** The end of day 90: active data must be gone by then. */
export const deletionDeadline = (endedAt: Date): Date =>
  new Date(endedAt.getTime() + END_OF_SERVICE.deleteByDay * DAY_MS);

/** When erasure is started (`erase_after`): a few hours before the deadline, inside day 90. */
export const erasureStartsAt = (endedAt: Date): Date =>
  new Date(deletionDeadline(endedAt).getTime() - END_OF_SERVICE.eraseLeadHours * HOUR_MS);

/**
 * The platform setting that puts the lifecycle in force (operators only, audited by the Settings
 * Service): the day, `YYYY-MM-DD` (UTC), from which expired trials are archived and deleted. Empty
 * by default: set it when the v2.2 terms take effect. Until then an expired trial stays read-only
 * and nothing is deleted, as the earlier terms promised.
 */
export const END_OF_SERVICE_FROM_KEY = "legal.endOfService.from";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The setting's value as a day (00:00 UTC); empty, malformed or impossible = not in force. */
export function endOfServiceFromValue(v: unknown): Date | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (!ISO_DAY.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}

/** The settings validator's sentence for a value (null = fine): empty, or a real day. */
export const endOfServiceFromProblem = (v: unknown): string | null =>
  String(v ?? "").trim() === "" || endOfServiceFromValue(v)
    ? null
    : "Enter a day as YYYY-MM-DD, or leave it empty while the lifecycle is not in force";

/** The phase at `now`; null while the service has not ended yet. */
export function endOfServicePhase(endedAt: Date, now: Date): EndOfServicePhase | null {
  const t = now.getTime();
  if (t < endedAt.getTime()) return null;
  if (t < archiveStartsAt(endedAt).getTime()) return "export";
  if (t < erasureStartsAt(endedAt).getTime()) return "archive";
  return "erase_due";
}

/** Whole days until `deadline` (rounded up; 0 once it has passed). */
export const daysUntil = (deadline: Date, now: Date): number =>
  Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / DAY_MS));

// ── Trial notices (T11) ───────────────────────────────────────────────────────────────────────

/** Days from the trial's end on which the billing managers are told; negative = before it. */
export const TRIAL_NOTICE_OFFSETS = [-7, -1, 0, 30, 60, 83, 89] as const;

export type TrialNoticeOffset = (typeof TRIAL_NOTICE_OFFSETS)[number];

/**
 * What a notice says:
 *   ending    the trial ends in N days (−7, −1)
 *   ended     the trial ended today: read-only, export for 30 days, no charge was made (0)
 *   archived  the export window closed; the data is archived and deleted on a date (+30)
 *   deleting  the data is deleted on a date, N days from now (+60, +83, +89)
 */
export type TrialNoticeStage = "ending" | "ended" | "archived" | "deleting";

export function trialNoticeStage(offset: number): TrialNoticeStage {
  if (offset < 0) return "ending";
  if (offset === 0) return "ended";
  if (offset <= END_OF_SERVICE.exportDays) return "archived";
  return "deleting";
}

export const isTrialNoticeOffset = (v: unknown): v is TrialNoticeOffset =>
  typeof v === "number" && (TRIAL_NOTICE_OFFSETS as readonly number[]).includes(v);

/**
 * The day the end-of-service clock counts from for a trial that ended at `trialEnd`, while the
 * lifecycle is in force from `inForceFrom` (the platform setting `legal.endOfService.from`, set when
 * the v2.2 terms take effect): the later of the two, so an academy whose trial ended before that
 * day still gets its full 30 days of export and every notice before anything is deleted. Null while
 * the lifecycle is not in force: nothing is archived or deleted, as under the earlier terms.
 */
export function endOfServiceBase(trialEnd: Date, inForceFrom: Date | null): Date | null {
  if (!inForceFrom || Number.isNaN(inForceFrom.getTime())) return null;
  return new Date(Math.max(trialEnd.getTime(), inForceFrom.getTime()));
}

/** When the notice for `offset` falls: before or on the end from the trial's end, after it from the base. */
export function trialNoticeAt(trialEnd: Date, offset: number, base: Date | null): Date | null {
  if (offset <= 0) return new Date(trialEnd.getTime() + offset * DAY_MS);
  return base ? new Date(base.getTime() + offset * DAY_MS) : null;
}

/**
 * The notice due for a trial at `now`, if any: the latest offset reached that is later than the last
 * one sent. A notice missed while the sweep was down is superseded by the next, never sent late;
 * an offset before the trial started (a short trial) is skipped; the offsets after the end need the
 * lifecycle in force (`base`), and nothing is due once the data's deletion deadline has passed.
 * `trialDays` is the length the trial was made with.
 */
export function dueTrialNotice(
  trialEnd: Date,
  lastSent: number | null,
  now: Date,
  trialDays: number,
  base: Date | null,
): TrialNoticeOffset | null {
  const t = now.getTime();
  if (base && t >= deletionDeadline(base).getTime()) return null;
  const start = trialEnd.getTime() - trialDays * DAY_MS;
  const reached = TRIAL_NOTICE_OFFSETS.filter((o) => {
    const at = trialNoticeAt(trialEnd, o, base)?.getTime();
    return at !== undefined && at <= t && at >= start && (lastSent === null || o > lastSent);
  });
  return reached.length ? reached[reached.length - 1]! : null;
}

/**
 * The notice's facts. `daysLeft` counts to the trial's end before it, to the end of the export
 * window on the expiry day, and to the deletion deadline after that. `exportUntil` and `deletesOn`
 * are null while the lifecycle is not in force (nothing is deleted then).
 */
export interface TrialNoticeFacts {
  offset: TrialNoticeOffset;
  stage: TrialNoticeStage;
  daysLeft: number;
  trialEndsAt: string;
  exportUntil: string | null;
  deletesOn: string | null;
}

export function trialNoticeFacts(
  offset: TrialNoticeOffset,
  trialEnd: Date,
  now: Date,
  base: Date | null,
): TrialNoticeFacts {
  const stage = trialNoticeStage(offset);
  const archive = base ? archiveStartsAt(base) : null;
  const deadline = base ? deletionDeadline(base) : null;
  return {
    offset,
    stage,
    daysLeft:
      stage === "ending"
        ? daysUntil(trialEnd, now)
        : stage === "ended"
          ? archive
            ? daysUntil(archive, now)
            : 0
          : deadline
            ? daysUntil(deadline, now)
            : 0,
    trialEndsAt: trialEnd.toISOString(),
    exportUntil: archive?.toISOString() ?? null,
    deletesOn: deadline?.toISOString() ?? null,
  };
}

// ── What the trial sweep does with one academy ────────────────────────────────────────────────

/** One academy as the trial sweep sees it. */
export interface TrialSweepInput {
  /** The plan record's status (trialing | active | read_only). */
  planStatus: string;
  trialEndsAt: Date | null;
  /** The length the trial was made with. */
  trialDays: number;
  /** The last notice offset sent; null = none yet. */
  lastNotice: number | null;
  /** The academy's own status (setup | active | suspended | closing | erasing | erased). */
  tenantStatus: string;
  /** Who started a `closing` academy's closure (owner | operator | trial_expiry); null otherwise. */
  closureSource: string | null;
  /** A founding academy's free months (ACA-2135) get the founding notice before they end, not these. */
  founding: boolean;
  /** `legal.endOfService.from`: the day the lifecycle is in force from; null = not in force. */
  inForceFrom: Date | null;
}

export interface TrialSweepStep {
  /** The trial's end has passed: write the plan back as `read_only` (never a paid plan). */
  expire: boolean;
  /** The notice to send now, if any. */
  notice: TrialNoticeOffset | null;
  /** The export window has closed: start the trial-expiry closure, erasure at `eraseAfter`. */
  archive: boolean;
  /** When the trial-expiry closure erases the data (inside day 90 of the base); null unless archiving. */
  eraseAfter: Date | null;
  /** A plan was chosen during the archive: take the trial-expiry closure back. */
  restore: boolean;
}

const NOTHING: TrialSweepStep = {
  expire: false,
  notice: null,
  archive: false,
  eraseAfter: null,
  restore: false,
};

/**
 * The trial sweep's decision for one academy at `now`. It never changes a plan to anything but
 * `read_only` and never starts a charge: paid conversion needs the academy's own checkout.
 */
export function trialSweepStep(s: TrialSweepInput, now: Date): TrialSweepStep {
  const trialClosure = s.tenantStatus === "closing" && s.closureSource === "trial_expiry";
  // The academy chose a plan (or an operator gave a new trial) while archived: bring it back.
  if (trialClosure && (s.planStatus === "active" || s.planStatus === "trialing"))
    return { ...NOTHING, restore: true };
  if (!s.trialEndsAt) return NOTHING;
  // Erasure has started (or the academy is gone, or suspended by an operator): nothing more to say.
  if (!["setup", "active", "closing"].includes(s.tenantStatus)) return NOTHING;
  // An academy the owner or an operator is closing follows that closure, not the trial clock.
  if (s.tenantStatus === "closing" && !trialClosure) return NOTHING;
  const base = endOfServiceBase(s.trialEndsAt, s.inForceFrom);
  const ended = now.getTime() >= s.trialEndsAt.getTime();
  if (s.planStatus === "trialing") {
    const due = dueTrialNotice(s.trialEndsAt, s.lastNotice, now, s.trialDays, base);
    // A founding academy's free months end with the founding notice instead (ACA-2135).
    const notice = s.founding && due !== null && due < 0 ? null : due;
    return { ...NOTHING, expire: ended, notice };
  }
  if (s.planStatus !== "read_only" || !ended) return NOTHING;
  const notice = dueTrialNotice(s.trialEndsAt, s.lastNotice, now, s.trialDays, base);
  const phase = base ? endOfServicePhase(base, now) : null;
  const archive = !trialClosure && (phase === "archive" || phase === "erase_due");
  return {
    ...NOTHING,
    notice,
    archive,
    eraseAfter: archive && base ? erasureStartsAt(base) : null,
  };
}
