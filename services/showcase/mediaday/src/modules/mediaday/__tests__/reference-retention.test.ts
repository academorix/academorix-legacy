import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { getOrm } from "../../../database/orm";
import type * as Audit from "../functions/audit-publish.function";
import type * as Files from "../functions/portrait-files.function";
import type * as Reads from "../functions/sets-reads.function";
import {
  REFERENCE_REMOVAL_TRIES,
  sweepReferencePhotos,
  sweepTenantReferencePhotos,
} from "../services/reference-photos.service";

/*
 * The reference photo retention sweep (ACA-867 slice 2, CTO 2 Dec 2026), against the real tables:
 *   - 31 days after upload and no set holds it: gone (object and row);
 *   - 31 days after upload but attached to a scheduled (future) set: kept;
 *   - its set ended: the existing path, 30 days after the set ended;
 *   - the athlete left the academy: gone at once;
 *   - a scheduled set holds photos only while its start date is at most 60 days away, or for 60 days
 *     after it was created without a date (CTO 2 Dec cap);
 *   - a bucket delete that keeps failing: the row stays, five tries, one ops alert (ids and counts);
 *     the next run's retry deletes it;
 * and the sweep is idempotent. The storage call and people's answer are stand-ins (no real files,
 * no people world): what the sweep asks files to delete is recorded instead.
 */

const h = vi.hoisted(() => ({
  ended: new Set<string>(),
  removed: [] as string[],
  /** How many removal calls still fail before one succeeds. */
  failNext: 0,
  calls: 0,
  audits: [] as { action: string; target: { type: string; id: string }; changes: unknown[] }[],
}));

vi.mock("../functions/sets-reads.function", async (orig) => ({
  ...(await orig<typeof Reads>()),
  membershipEnded: async (ids: readonly string[]) => new Set(ids.filter((id) => h.ended.has(id))),
}));
vi.mock("../functions/portrait-files.function", async (orig) => ({
  ...(await orig<typeof Files>()),
  removeFiles: async (
    _athleteId: string,
    _purpose: string,
    fileIds: readonly string[] | undefined,
  ) => {
    h.calls += 1;
    if (h.failNext > 0) {
      h.failNext -= 1;
      throw new Error("bucket unavailable");
    }
    h.removed.push(...(fileIds ?? []));
  },
}));
vi.mock("../functions/audit-publish.function", async (orig) => ({
  ...(await orig<typeof Audit>()),
  recordSystemAudit: async (
    _tenantId: string,
    _actor: string,
    input: { action: string; target: { type: string; id: string }; changes: unknown[] },
  ) => {
    h.audits.push({ action: input.action, target: input.target, changes: input.changes });
  },
}));

/** No waits between tries in tests. */
const FAST = { backoffMs: [0] };

const T = newPublicId("tenant");
const NOW = new Date("2026-12-02T10:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
let orm: MikroORM;
let look: string;

const tid = () => fromPublicId("tenant", T);

beforeAll(async () => {
  orm = await getOrm();
  look = fromPublicId("mediadayLook", newPublicId("mediadayLook"));
  await withTenant(orm, { tenantID: T }, (em) =>
    em.execute(
      `INSERT INTO look_versions (id, tenant_id, version, studio_look, pose, min_age, crest_file_id,
         crest_check, shirt_file_id, shirt_check, status, created_at)
       VALUES (?::uuid, ?::uuid, 1, 'glow', 'arms_crossed', 8, ?::uuid, 'sharp', ?::uuid, 'sharp',
         'in_use', now())`,
      [
        look,
        tid(),
        fromPublicId("file", newPublicId("file")),
        fromPublicId("file", newPublicId("file")),
      ],
    ),
  );
});

beforeEach(() => {
  h.ended.clear();
  h.removed.length = 0;
  h.failNext = 0;
  h.calls = 0;
  h.audits.length = 0;
});

/**
 * One athlete with a reference photo added `addedDaysAgo`, in a set of `status` (or none), created
 * `createdDaysAgo` (default 10) with an optional start day `startsInDays` from NOW.
 */
async function seed(
  addedDaysAgo: number,
  set: {
    status: string;
    finishedDaysAgo: number | null;
    createdDaysAgo?: number;
    startsInDays?: number;
  } | null,
): Promise<{ athleteId: string; photoId: string; fileId: string }> {
  const athleteId = newPublicId("athlete");
  const photoId = newPublicId("mediadayReferencePhoto");
  const fileId = newPublicId("file");
  await withTenant(orm, { tenantID: T }, async (em) => {
    await em.execute(
      `INSERT INTO reference_photos (id, tenant_id, athlete_id, file_id, source, added_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'family', ?)`,
      [
        fromPublicId("mediadayReferencePhoto", photoId),
        tid(),
        fromPublicId("athlete", athleteId),
        fromPublicId("file", fileId),
        ago(addedDaysAgo),
      ],
    );
    if (!set) return;
    const setId = fromPublicId("mediadaySet", newPublicId("mediadaySet"));
    await em.execute(
      `INSERT INTO team_sets (id, tenant_id, team_id, look_version_id, pose, status, finished_at,
         starts_on, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'arms_crossed', ?, ?, ?::date, ?, now())`,
      [
        setId,
        tid(),
        fromPublicId("team", newPublicId("team")),
        look,
        set.status,
        set.finishedDaysAgo === null ? null : ago(set.finishedDaysAgo),
        set.startsInDays === undefined ? null : ago(-set.startsInDays).toISOString().slice(0, 10),
        ago(set.createdDaysAgo ?? 10),
      ],
    );
    await em.execute(
      `INSERT INTO set_members (id, tenant_id, set_id, athlete_id, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, now())`,
      [
        fromPublicId("mediadaySetMember", newPublicId("mediadaySetMember")),
        tid(),
        setId,
        fromPublicId("athlete", athleteId),
      ],
    );
  });
  return { athleteId, photoId, fileId };
}

const exists = (photoId: string) =>
  withTenant(orm, { tenantID: T }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM reference_photos WHERE id = ?::uuid`,
      [fromPublicId("mediadayReferencePhoto", photoId)],
    );
    return r!.n === 1;
  });

describe("reference photo retention sweep (CTO 2 Dec)", () => {
  it("deletes a photo 31 days after upload when no set holds it: object and row", async () => {
    const p = await seed(31, null);
    const fresh = await seed(5, null);
    await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(await exists(p.photoId)).toBe(false);
    expect(h.removed).toContain(p.fileId);
    expect(await exists(fresh.photoId)).toBe(true);
    expect(h.removed).not.toContain(fresh.fileId);
  });

  it("keeps a 31-day-old photo attached to a scheduled (future) set until that set runs", async () => {
    const p = await seed(31, { status: "preparing", finishedDaysAgo: null });
    const live = await seed(45, { status: "making", finishedDaysAgo: null });
    await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(await exists(p.photoId)).toBe(true);
    expect(await exists(live.photoId)).toBe(true);
    expect(h.removed).not.toContain(p.fileId);
  });

  it("follows the existing path once the set ended: 30 days after it ended", async () => {
    const recent = await seed(60, { status: "finished", finishedDaysAgo: 10 });
    const old = await seed(60, { status: "stopped", finishedDaysAgo: 31 });
    await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(await exists(recent.photoId)).toBe(true);
    expect(await exists(old.photoId)).toBe(false);
    expect(h.removed).toContain(old.fileId);
  });

  it("caps a scheduled set: a start date at most 60 days away holds, a later one does not", async () => {
    const near = await seed(31, { status: "preparing", finishedDaysAgo: null, startsInDays: 50 });
    const far = await seed(31, { status: "preparing", finishedDaysAgo: null, startsInDays: 61 });
    await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(await exists(near.photoId)).toBe(true);
    expect(await exists(far.photoId)).toBe(false);
    expect(h.removed).toContain(far.fileId);
    expect(h.removed).not.toContain(near.fileId);
  });

  it("caps a scheduled set with no date at 60 days after it was created", async () => {
    const young = await seed(45, {
      status: "preparing",
      finishedDaysAgo: null,
      createdDaysAgo: 59,
    });
    const old = await seed(45, { status: "preparing", finishedDaysAgo: null, createdDaysAgo: 61 });
    const fresh = await seed(10, {
      status: "preparing",
      finishedDaysAgo: null,
      createdDaysAgo: 61,
    });
    await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(await exists(young.photoId)).toBe(true);
    expect(await exists(old.photoId)).toBe(false);
    // Past the set's cap the photo still keeps its own 30 days.
    expect(await exists(fresh.photoId)).toBe(true);
  });

  it("keeps the row while the bucket delete fails, alerts after five tries, and the retry deletes it", async () => {
    const p = await seed(40, null);
    h.failNext = REFERENCE_REMOVAL_TRIES;
    const first = await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(first).toEqual({ deleted: 0, failed: 1 });
    expect(h.calls).toBe(REFERENCE_REMOVAL_TRIES);
    expect(await exists(p.photoId)).toBe(true);
    const alert = h.audits.find((x) => x.action === "media_day_reference_photo.removal_failed");
    expect(alert?.target).toEqual({ type: "media_day_reference_photo", id: p.photoId });
    expect(alert?.changes).toEqual([
      { field: "left", after: 1, class: "internal" },
      { field: "tries", after: REFERENCE_REMOVAL_TRIES, class: "internal" },
    ]);
    expect(JSON.stringify(h.audits)).not.toContain(p.fileId);
    // The next run: the bucket answers, the object and the row go.
    h.audits.length = 0;
    const second = await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(second).toEqual({ deleted: 1, failed: 0 });
    expect(await exists(p.photoId)).toBe(false);
    expect(h.removed).toContain(p.fileId);
    expect(h.audits.some((x) => x.action === "media_day_reference_photo.removal_failed")).toBe(
      false,
    );
  });

  it("succeeds on a later try within the same run, with no alert", async () => {
    const p = await seed(40, null);
    h.failNext = 2;
    expect(await sweepTenantReferencePhotos(T, NOW, FAST)).toEqual({ deleted: 1, failed: 0 });
    expect(await exists(p.photoId)).toBe(false);
    expect(h.audits.some((x) => x.action === "media_day_reference_photo.removal_failed")).toBe(
      false,
    );
  });

  it("deletes the photo at once when the athlete left the academy", async () => {
    const p = await seed(1, { status: "preparing", finishedDaysAgo: null });
    h.ended.add(p.athleteId);
    await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(await exists(p.photoId)).toBe(false);
    expect(h.removed).toContain(p.fileId);
  });

  it("is idempotent: a second run deletes nothing more and never fails", async () => {
    const p = await seed(40, null);
    const first = await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(first.deleted).toBeGreaterThanOrEqual(1);
    expect(await exists(p.photoId)).toBe(false);
    h.removed.length = 0;
    const second = await sweepTenantReferencePhotos(T, NOW, FAST);
    expect(second).toEqual({ deleted: 0, failed: 0 });
    expect(h.removed).toEqual([]);
  });

  it("finds the academy through the tenants function and reports counts only", async () => {
    await seed(50, null);
    const out = await sweepReferencePhotos(NOW, FAST);
    expect(out.tenants).toBeGreaterThanOrEqual(1);
    expect(out.failed).toBe(0);
    expect(Object.keys(out).sort()).toEqual(["deleted", "failed", "tenants"]);
  });
});
