/*
 * Media day (MD-7, ACA-1106): a withdrawn AI-portrait consent deletes the portrait, the reference
 * photo and the provider's copy. The pure half, no I/O and no Encore: the service's
 * `consent-changed` subscriber turns the message into a `PortraitWithdrawal`
 * (`portraitWithdrawalOf`), loads the athlete's job rows and hands them to
 * `planPortraitWithdrawal`; the purge then carries the plan out in `PORTRAIT_PURGE_ORDER`.
 *
 * Rules:
 *   - Only kind `ai_portrait` with granted=false acts. A grant, another kind or another message
 *     version changes nothing.
 *   - The withdrawal's own time bounds it: every job requested up to then goes (provider copy,
 *     reference photo, kit photos, portrait, the job row); a job requested AFTER it (the consent
 *     was granted again) is a newer decision and keeps its files, even a reference photo it shares
 *     with an older job.
 *   - A withdrawal whose time cannot be read is not ignored: it is bounded by the time it was
 *     received, so the athlete's older portraits still go (fail toward deletion).
 *   - A provider copy that cannot be reached (a provider no longer on the allow-list) is never
 *     silently left behind: it is listed in `unreachable` and the purge reports it, so the
 *     withdrawal is not "done" while a copy may still exist.
 *   - Rows go last, so a failure part-way is retried by the redelivery instead of orphaning files;
 *     every step is safe to repeat, so a redelivery after success deletes nothing more.
 *   - The audit line carries ids and counts only: no name, file id, provider reference or image.
 */

/** The Consent Centre kind for AI-made portraits (services/care/safety, ACA-1095). */
export const PORTRAIT_CONSENT_KIND = "ai_portrait";

/** What a withdrawal deletes, in this order; job rows always last. */
export const PORTRAIT_PURGE_ORDER = [
  "provider_copy",
  "reference_photo",
  "kit_photos",
  "portrait",
  "job_rows",
] as const;

export type PortraitPurgeStep = (typeof PORTRAIT_PURGE_ORDER)[number];

/** The `safety.consent-changed` v1 message fields this rule reads. */
export interface ConsentChangeMessage {
  version: number;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  kind: string;
  granted: boolean;
  occurredAt: string;
}

export interface PortraitWithdrawal {
  tenantId: string;
  athleteId: string;
  /** Jobs requested at or before this time are deleted. */
  before: Date;
  dedupeKey: string;
  /** True when the message's own time could not be read and the receipt time bounds it. */
  boundedByReceipt: boolean;
}

/**
 * The withdrawal a consent message asks for, or null when it asks for nothing (a grant, another
 * kind, another version, or a message without a tenant or athlete).
 */
export function portraitWithdrawalOf(
  msg: ConsentChangeMessage,
  receivedAt: Date,
): PortraitWithdrawal | null {
  if (msg.version !== 1 || msg.kind !== PORTRAIT_CONSENT_KIND || msg.granted !== false) return null;
  if (!msg.tenantId || !msg.athleteId) return null;
  const at = new Date(msg.occurredAt);
  const readable = typeof msg.occurredAt === "string" && !Number.isNaN(at.getTime());
  return {
    tenantId: msg.tenantId,
    athleteId: msg.athleteId,
    before: readable ? at : receivedAt,
    dedupeKey: msg.dedupeKey,
    boundedByReceipt: !readable,
  };
}

/** The job-row fields a withdrawal plan needs. */
export interface WithdrawalJob {
  id: string;
  createdAt: Date;
  provider: string;
  providerRef: string | null;
  referenceFileId: string | null;
  kitFileIds: readonly string[] | null;
  resultFileId: string | null;
}

export interface PortraitWithdrawalPlan {
  /** The job rows to delete (last). */
  jobIds: string[];
  /** Provider copies to delete first, one per job that reached the provider. */
  providerCopies: { provider: string; ref: string }[];
  /** Provider copies held by a provider the service may no longer call. */
  unreachable: { provider: string; jobId: string }[];
  /** platform/files slots to delete, by purpose; a file a newer job still uses is kept. */
  files: { reference: string[]; kit: string[]; result: string[] };
  /** Jobs requested after the withdrawal, which stay with their files. */
  kept: number;
}

const uniq = (xs: (string | null | undefined)[], keep: ReadonlySet<string>): string[] => [
  ...new Set(xs.filter((x): x is string => !!x && !keep.has(x))),
];

/**
 * What to delete for one withdrawal, from the athlete's job rows. `isAllowedProvider` is the
 * provider allow-list check (`isAllowedPortraitProvider` in @academorix/domain).
 */
export function planPortraitWithdrawal(
  jobs: readonly WithdrawalJob[],
  before: Date,
  isAllowedProvider: (provider: string) => boolean,
): PortraitWithdrawalPlan {
  const limit = before.getTime();
  const gone = jobs.filter((j) => j.createdAt.getTime() <= limit);
  const newer = jobs.filter((j) => j.createdAt.getTime() > limit);
  const keep = new Set(
    newer.flatMap((j) => [j.referenceFileId, ...(j.kitFileIds ?? []), j.resultFileId]),
  );
  keep.delete(null);
  const keepIds = keep as Set<string>;

  const providerCopies: PortraitWithdrawalPlan["providerCopies"] = [];
  const unreachable: PortraitWithdrawalPlan["unreachable"] = [];
  const seen = new Set<string>();
  for (const j of gone) {
    if (!j.providerRef) continue;
    if (!isAllowedProvider(j.provider)) {
      unreachable.push({ provider: j.provider, jobId: j.id });
      continue;
    }
    const key = `${j.provider}\u0000${j.providerRef}`;
    if (seen.has(key)) continue;
    seen.add(key);
    providerCopies.push({ provider: j.provider, ref: j.providerRef });
  }

  return {
    jobIds: gone.map((j) => j.id),
    providerCopies,
    unreachable,
    files: {
      reference: uniq(
        gone.map((j) => j.referenceFileId),
        keepIds,
      ),
      kit: uniq(
        gone.flatMap((j) => [...(j.kitFileIds ?? [])]),
        keepIds,
      ),
      result: uniq(
        gone.map((j) => j.resultFileId),
        keepIds,
      ),
    },
    kept: newer.length,
  };
}

/** True when the plan deletes nothing (a redelivery after success, or no portraits). */
export function isEmptyWithdrawal(plan: PortraitWithdrawalPlan): boolean {
  return (
    plan.jobIds.length === 0 &&
    plan.providerCopies.length === 0 &&
    plan.unreachable.length === 0 &&
    plan.files.reference.length + plan.files.kit.length + plan.files.result.length === 0
  );
}

/** The audit line for a carried-out withdrawal: ids and counts only. Null when nothing went. */
export function portraitWithdrawalAudit(w: PortraitWithdrawal, plan: PortraitWithdrawalPlan) {
  if (isEmptyWithdrawal(plan)) return null;
  const count = (field: string, after: number) => ({ field, after, class: "internal" as const });
  return {
    action: "portrait.withdrawn" as const,
    scopePath: "root",
    target: { type: "portrait" as const, id: w.athleteId, athleteId: w.athleteId },
    changes: [
      count("portraitsDeleted", plan.jobIds.length),
      count("providerCopiesDeleted", plan.providerCopies.length),
      count("providerCopiesUnreachable", plan.unreachable.length),
      count(
        "filesDeleted",
        plan.files.reference.length + plan.files.kit.length + plan.files.result.length,
      ),
      count("portraitsKept", plan.kept),
    ],
    reason: "The AI portrait consent was withdrawn",
    dedupeKey: `portrait.withdrawn:${w.athleteId}:${w.dedupeKey}`,
  };
}
