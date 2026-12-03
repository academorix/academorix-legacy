/**
 * ACA-3500 (f3): the family's "Who viewed" line for a medical read is written once per viewer, per
 * record, per opening, while the audit chain keeps `record.viewed` for EVERY read. The card screen
 * re-reads every 60 s while it is open (`useMedicalCard`); without this, each re-read would add
 * another line to the family's access log.
 *
 * An opening is one reader keeping one record open on one basis: the same viewer, child, record
 * (card or profile), session (the on-duty window's event, when there is one), basis and picked
 * reason, with no gap longer than `OPENING_GAP_SECONDS` between two reads. Only the server decides
 * it, with a sliding marker in the medical cache. The marker holds ids only, never a clinical
 * detail. The client sends nothing for it, so a client cannot hide a read from the family. When the
 * marker cannot be read or written, the line is written anyway, so a failure only ever shows the
 * family more. When writing the line fails, the marker is dropped, so the next read writes it.
 *
 * Pure: the cache and the writers are passed in (`OpeningMarks`, `ReadTrail`), so the unit tests
 * run without Encore.
 */

/**
 * The longest gap between two reads of one opening, in seconds: two and a half card refreshes
 * (60 s each), so one missed refresh does not start a new opening.
 */
export const OPENING_GAP_SECONDS = 150;

/** The cache key of one opening. Ids and fixed words only; `-` stands for "none". */
export interface OpeningKey {
  tenant: string;
  actor: string;
  athlete: string;
  target: string;
  event: string;
  reason: string;
}

/**
 * The opening a read belongs to.
 *
 * @param input - the read: tenant, viewer, child, record, the on-duty event, the server's basis and
 *   the picked reason code (null when none was picked).
 * @returns the cache key of that opening.
 */
export function openingKey(input: {
  tenantId: string;
  actorUserId: string;
  athleteId: string;
  target: "medical_card" | "medical_profile";
  eventId: string | null;
  basis: string;
  reasonCode: string | null;
}): OpeningKey {
  return {
    tenant: input.tenantId,
    actor: input.actorUserId,
    athlete: input.athleteId,
    target: input.target,
    event: input.eventId || "-",
    reason: `${input.basis || "-"}.${input.reasonCode || "-"}`,
  };
}

/** The sliding opening marker (the medical cache in production, a map in the tests). */
export interface OpeningMarks {
  /**
   * Marks the opening as read now, and keeps it open for another `OPENING_GAP_SECONDS`.
   *
   * @returns true when the opening was already open before this read.
   */
  touch(key: OpeningKey): Promise<boolean>;
  /** Closes the opening, so the next read starts a new one. */
  forget(key: OpeningKey): Promise<void>;
}

/** What one read writes: the audit record and the family's line. */
export interface ReadTrail {
  /** `record.viewed` on the audit chain. Written for every read. */
  audit(): Promise<void>;
  /** The family's "Who viewed" line. Written once per opening. */
  familyLine(): Promise<void>;
}

/**
 * Records one read: the audit record always, the family's line only when the read starts a new
 * opening. A read the family does not see (a guardian's own read, a status-only read) writes the
 * audit record only and leaves the marker alone.
 *
 * @param trail - the writers.
 * @param marks - the opening marker.
 * @param key - the read's opening (`openingKey`).
 * @param familySees - whether this read belongs in the family's access log at all.
 * @returns whether a family line was written.
 */
export async function recordMedicalRead(
  trail: ReadTrail,
  marks: OpeningMarks,
  key: OpeningKey,
  familySees: boolean,
): Promise<{ familyLine: boolean }> {
  await trail.audit();
  if (!familySees) return { familyLine: false };
  let open = false;
  try {
    open = await marks.touch(key);
  } catch {
    open = false; // fail towards the family seeing more
  }
  if (open) return { familyLine: false };
  try {
    await trail.familyLine();
  } catch (e) {
    await marks.forget(key).catch(() => undefined);
    throw e;
  }
  return { familyLine: true };
}
