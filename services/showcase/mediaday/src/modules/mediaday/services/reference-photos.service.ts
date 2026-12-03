import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  MEDIADAY_REMOVAL_FAILED_AUDIT_ACTION,
  MEDIADAY_RETENTION_AUDIT_ACTION,
  referencePhotosDue,
  retentionAuditChanges,
  type MediadayReferenceSource,
  type MediadaySetStatus,
  type ReferencePhotoRetentionSet,
} from "@academorix/domain";
import { UniqueConstraintViolationException } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { authAs } from "#lib/synthetic-auth";
import { coded } from "#lib/errors";
import { recordSystemAudit } from "../functions/audit-publish.function";
import {
  REFERENCE_PURPOSE,
  attachToAthlete,
  removeFiles,
  type CallOpts,
} from "../functions/portrait-files.function";
import { membershipEnded } from "../functions/sets-reads.function";
import { PortraitJobRow, ReferencePhotoRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * An athlete's reference photo for Media day sets (ACA-867 slice 2): the one active photo, its
 * replacement, its removal, and the daily retention sweep (CTO 2 Dec 2026). The file is a
 * platform/files `portrait_reference` slot owned by the athlete (private bucket, signed links only,
 * never a URL here); the row keeps its id. Every deletion removes the storage object FIRST and the
 * row after, so a failure part-way leaves the row for the next run (removing a file that is already
 * gone is a no-op): the two go together and every step is safe to repeat. `portrait_reference` is a
 * strict removal purpose in platform/files (CTO 2 Dec 2026): a failed bucket delete keeps the files
 * row too, so nothing points at a gone row while the child's photo is still in the bucket.
 */

const ACTOR = "Media day";

export const referenceChanged = () =>
  coded.aborted("mediaday_reference_changed", "The reference photo changed meanwhile: reload");

/**
 * Make `fileId` the athlete's one reference photo. The file was checked by the caller (its own
 * clean `portrait_reference` upload). The photo it replaces is deleted, unless a portrait being
 * made reads it (then the replacement waits: `mediaday_job_already_live`).
 */
export async function putReferencePhoto(
  a: { tenantID: string; userID: string },
  athleteId: string,
  fileId: string,
  source: MediadayReferenceSource,
): Promise<{ id: string; addedAt: Date; replaced: number; unchanged: boolean }> {
  const orm = await getOrm();
  const current = await withTenant(orm, a, (em) =>
    em.find(ReferencePhotoRow, { athleteId: athleteId as never, removedAt: null }),
  );
  const same = current.find((r) => (r.fileId as string) === fileId);
  if (same) return { id: same.id as string, addedAt: same.addedAt, replaced: 0, unchanged: true };
  const oldFiles = current.map((r) => r.fileId as string);
  if (oldFiles.length) {
    const live = await withTenant(orm, a, (em) =>
      em.count(PortraitJobRow, {
        athleteId: athleteId as never,
        referenceFileId: { $in: oldFiles as never[] },
        status: { $in: ["queued", "running"] },
      }),
    );
    if (live > 0)
      throw coded.failedPrecondition(
        "mediaday_job_already_live",
        "A portrait is being made from the current photo; try again when it is done",
      );
  }
  // The photo becomes the athlete's (files checks the uploader and the purpose).
  await attachToAthlete(athleteId, [fileId]);
  const now = new Date();
  const id = newPublicId("mediadayReferencePhoto");
  await withTenant(orm, a, async (em) => {
    if (current.length)
      await em.nativeDelete(ReferencePhotoRow, {
        id: { $in: current.map((r) => r.id) as never[] },
      });
    em.create(ReferencePhotoRow, {
      id: id as never,
      tenantId: a.tenantID as never,
      athleteId: athleteId as never,
      fileId: fileId as never,
      source,
      addedBy: a.userID as never,
      addedAt: now,
      removedAt: null,
    });
    await em.flush();
  }).catch(async (e: unknown) => {
    // Lost a race with another upload: the new file goes again, the winner stays.
    await removeFiles(athleteId, REFERENCE_PURPOSE, [fileId], system(a.tenantID)).catch(
      () => undefined,
    );
    if (e instanceof UniqueConstraintViolationException) throw referenceChanged();
    throw e;
  });
  if (oldFiles.length)
    await removeFiles(athleteId, REFERENCE_PURPOSE, oldFiles, system(a.tenantID)).catch(() =>
      warn("mediaday: a replaced reference photo was not removed yet", { athlete: athleteId }),
    );
  return { id, addedAt: now, replaced: oldFiles.length, unchanged: false };
}

const system = (tenantId: string): CallOpts => ({
  authData: authAs({ tenantID: tenantId, name: ACTOR }),
});

/** Delete the athlete's reference photo(s): the storage objects first, then the rows. */
export async function removeReferencePhotos(
  tenantId: string,
  athleteId: string,
  only?: readonly { id: string; fileId: string }[],
): Promise<{ ids: string[] }> {
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const rows =
    only ??
    (
      await withTenant(orm, t, (em) =>
        em.find(ReferencePhotoRow, { athleteId: athleteId as never }),
      )
    ).map((r) => ({ id: r.id as string, fileId: r.fileId as string }));
  if (!rows.length) return { ids: [] };
  await removeFiles(
    athleteId,
    REFERENCE_PURPOSE,
    rows.map((r) => r.fileId),
    system(tenantId),
  );
  await withTenant(orm, t, (em) =>
    em.nativeDelete(ReferencePhotoRow, { id: { $in: rows.map((r) => r.id) as never[] } }),
  );
  return { ids: rows.map((r) => r.id) };
}

// --- the daily retention sweep (CTO 2 Dec 2026) ---------------------------------------------------

/** The academies holding at least one reference photo (tenant ids only, one database function). */
async function tenantsWithReferencePhotos(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ t: string }[]>(`SELECT mediaday_reference_photo_tenants() AS t`),
  );
  return rows.map((r) => toPublicId("tenant", r.t) as string);
}

interface SweepCounts {
  tenants: number;
  deleted: number;
  failed: number;
}

/** Tries per due photo in one sweep (the first plus four retries), then an ops alert (CTO 2 Dec). */
export const REFERENCE_REMOVAL_TRIES = 5;

/** Waits before each retry, in milliseconds (doubling). */
export const REFERENCE_REMOVAL_BACKOFF_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000];

const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

/**
 * Run `op` up to REFERENCE_REMOVAL_TRIES times with backoff; true once it succeeded, false when
 * every try failed (the caller keeps the row and raises the alert).
 */
export async function withRemovalBackoff(
  op: () => Promise<unknown>,
  backoffMs: readonly number[] = REFERENCE_REMOVAL_BACKOFF_MS,
): Promise<boolean> {
  for (let i = 0; i < REFERENCE_REMOVAL_TRIES; i++) {
    if (i > 0) await sleep(backoffMs[Math.min(i - 1, backoffMs.length - 1)] ?? 0);
    try {
      await op();
      return true;
    } catch {
      // Tried again after the wait; the object and the row are both still there.
    }
  }
  return false;
}

/** Options of one academy's sweep (tests shorten the waits). */
export interface SweepOptions {
  backoffMs?: readonly number[];
}

/**
 * One academy: read every reference photo with the sets its athlete is in and whether the athlete
 * still belongs to the academy, pick the ones due now (`referencePhotosDue`: 30 days after upload
 * unless a scheduled or live set holds them, 30 days after the last set ended, at once when the
 * athlete left), delete each (object, then row) and audit ONE event with counts only.
 */
export async function sweepTenantReferencePhotos(
  tenantId: string,
  now: Date,
  options: SweepOptions = {},
): Promise<{ deleted: number; failed: number }> {
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const { photos, sets } = await withTenant(orm, t, async (em) => {
    const found = await em.find(ReferencePhotoRow, {}, { orderBy: { addedAt: "asc" } });
    const athletes = [...new Set(found.map((p) => fromPublicId("athlete", p.athleteId as string)))];
    const memberSets = athletes.length
      ? await em.execute<
          {
            athlete_id: string;
            status: string;
            finished_at: Date | null;
            created_at: Date;
            starts_on: string | null;
          }[]
        >(
          `SELECT m.athlete_id, s.status, s.finished_at, s.created_at, s.starts_on::text AS starts_on
             FROM set_members m JOIN team_sets s ON s.id = m.set_id
            WHERE m.athlete_id = ANY (?::uuid[])`,
          [`{${athletes.join(",")}}`],
        )
      : [];
    return { photos: found, sets: memberSets };
  });
  if (!photos.length) return { deleted: 0, failed: 0 };
  const ended = await membershipEnded(
    photos.map((p) => p.athleteId as string),
    system(tenantId),
  );
  const setsOf = new Map<string, ReferencePhotoRetentionSet[]>();
  for (const r of sets) {
    const id = toPublicId("athlete", r.athlete_id) as string;
    const list = setsOf.get(id) ?? [];
    list.push({
      status: r.status as MediadaySetStatus,
      finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
      startsOn: r.starts_on,
    });
    setsOf.set(id, list);
  }
  const due = referencePhotosDue(
    photos.map((p) => ({
      id: p.id as string,
      addedAt: p.addedAt.toISOString(),
      sets: setsOf.get(p.athleteId as string) ?? [],
      // People could not be read: the time rule alone, nothing deleted on a guess.
      membershipEnded: ended?.has(p.athleteId as string) ?? false,
    })),
    now,
  );
  const byId = new Map(photos.map((p) => [p.id as string, p]));
  const done: typeof due = [];
  let failed = 0;
  let stuck: string | null = null;
  for (const d of due) {
    const p = byId.get(d.id);
    if (!p) continue;
    // Once one photo failed every try, the bucket is not answering: the rest wait for tomorrow's
    // run instead of each waiting through its own backoff.
    const ok =
      stuck === null &&
      (await withRemovalBackoff(
        () =>
          removeReferencePhotos(tenantId, p.athleteId as string, [
            { id: d.id, fileId: p.fileId as string },
          ]),
        options.backoffMs,
      ));
    if (ok) {
      done.push(d);
      continue;
    }
    // Kept: the files row stays (strict removal) and so does ours, for the next run.
    failed += 1;
    stuck ??= d.id;
    warn("mediaday: a reference photo past its retention was not deleted yet", { photo: d.id });
  }
  if (stuck !== null)
    // The ops alert (#acx-alerts-prod through the audit stream): ids and counts only.
    await recordSystemAudit(tenantId, ACTOR, {
      action: MEDIADAY_REMOVAL_FAILED_AUDIT_ACTION,
      scopePath: "",
      target: { type: "media_day_reference_photo", id: stuck },
      changes: [
        { field: "left", after: failed, class: "internal" },
        { field: "tries", after: REFERENCE_REMOVAL_TRIES, class: "internal" },
      ],
      dedupeKey: `${MEDIADAY_REMOVAL_FAILED_AUDIT_ACTION}:${tenantId}:${now.toISOString().slice(0, 10)}`,
    }).catch(() =>
      warn("mediaday: the reference photo removal alert was not recorded", { photo: stuck }),
    );
  if (done.length)
    await recordSystemAudit(tenantId, ACTOR, {
      action: MEDIADAY_RETENTION_AUDIT_ACTION,
      scopePath: "",
      target: { type: "portrait", id: tenantId },
      changes: retentionAuditChanges(done),
      dedupeKey: `portrait.references_expired:${tenantId}:${now.toISOString().slice(0, 10)}:${done.length}`,
    });
  return { deleted: done.length, failed };
}

/** The cron's body: every academy holding reference photos; counts only. */
export async function sweepReferencePhotos(
  now = new Date(),
  options: SweepOptions = {},
): Promise<SweepCounts> {
  const tenants = await tenantsWithReferencePhotos();
  let deleted = 0;
  let failed = 0;
  for (const tenantId of tenants) {
    try {
      const r = await sweepTenantReferencePhotos(tenantId, now, options);
      deleted += r.deleted;
      failed += r.failed;
    } catch (e) {
      failed += 1;
      warn("mediaday: the reference photo sweep skipped an academy", {
        tenant: tenantId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  return { tenants: tenants.length, deleted, failed };
}
