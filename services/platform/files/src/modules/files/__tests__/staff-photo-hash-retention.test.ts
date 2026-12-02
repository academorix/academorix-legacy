/**
 * @file staff-photo-hash-retention.test.ts
 * @description Staff photo hashes follow the person (ACA-683 promotion #8d d5), pure: the real
 * `removeStaffPhotoHashRows` over an in-memory store that keeps each academy's rows apart (as RLS
 * does), plus the never-attached rule (`orphanFiles`) and the audit counts (`removalPlan`).
 *
 *   erasure deletes that person's rows only; a colleague's rows stay; a second academy is
 *   untouched (isolation) · the leaver purge (day 30) and a late return remove the old photos' rows
 *   and keep a new photo's · a failure is retried, and the retry audits the same event · a new
 *   upload during a purge keeps its rows · copies are found first and never written · the
 *   never-attached cleanup is age-bounded · removal reads no flag at all (it runs with it off).
 *
 * Purpose: pin the order and the scope of the deletion the DPIA draft sets (section 2, 3).
 * Boundary: test-only; no Encore runtime, database or client; made-up ids.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO d5 brief, 1 Dec; ACA-2995.
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  familyCopies,
  orphanFiles,
  ORPHAN_HASH_DAYS,
  removalDedupeKey,
  removalPlan,
  removeStaffPhotoHashRows,
  type CopyRef,
  type HashRetentionStore,
  type StaffHashRemoval,
} from "../actions/staff-photo-hash-retention";

interface Row {
  tenant: string;
  fileId: string;
  variant: string;
  staffId: string | null;
  byteSha256: string;
}
interface File {
  tenant: string;
  id: string;
  copy?: Omit<CopyRef, "id">;
}

/** Two academies' tables in memory; every store call sees one academy only (RLS). */
function memory() {
  const rows: Row[] = [];
  const files: File[] = [];
  const audits: { tenant: string; removal: StaffHashRemoval; key: string }[] = [];
  const calls: string[] = [];
  const failures = { delete: 0, audit: 0 };
  const live = (tenant: string, id: string) =>
    files.some((f) => f.tenant === tenant && f.id === id);
  const store: HashRetentionStore = {
    async goneRowsOf(tenant, staffIds) {
      calls.push("goneRowsOf");
      return rows
        .filter(
          (r) =>
            r.tenant === tenant &&
            r.staffId !== null &&
            staffIds.includes(r.staffId) &&
            !live(tenant, r.fileId),
        )
        .map((r) => ({ fileId: r.fileId, staffId: r.staffId, byteSha256: r.byteSha256 }));
    },
    async copiesOf(tenant, fileIds, shas) {
      calls.push("copiesOf");
      return files.flatMap((f) =>
        f.tenant === tenant &&
        f.copy &&
        ((f.copy.staffPhotoSourceId !== null && fileIds.includes(f.copy.staffPhotoSourceId)) ||
          (f.copy.sha256 !== null && shas.includes(f.copy.sha256)))
          ? [{ id: f.id, ...f.copy }]
          : [],
      );
    },
    async deleteRows(tenant, staffIds, fileIds) {
      calls.push("deleteRows");
      if (failures.delete > 0) {
        failures.delete -= 1;
        throw new Error("database unavailable");
      }
      const gone = rows.filter(
        (r) =>
          r.tenant === tenant &&
          r.staffId !== null &&
          staffIds.includes(r.staffId) &&
          fileIds.includes(r.fileId) &&
          !live(tenant, r.fileId),
      );
      for (const g of gone) rows.splice(rows.indexOf(g), 1);
      return gone.map((g) => ({ staffId: g.staffId!, fileId: g.fileId }));
    },
    async audit(tenant, removal, key) {
      calls.push("audit");
      if (failures.audit > 0) {
        failures.audit -= 1;
        throw new Error("audit topic unavailable");
      }
      audits.push({ tenant, removal, key });
    },
  };
  /** A staff photo's rows: the original and its two widths (+ the oriented form, byte hash ''). */
  const photo = (tenant: string, fileId: string, staffId: string | null, isLive = false) => {
    for (const v of ["", "256", "1024"])
      rows.push({ tenant, fileId, variant: v, staffId, byteSha256: `sha_${fileId}_${v}` });
    rows.push({ tenant, fileId, variant: "oriented", staffId, byteSha256: "" });
    if (isLive) files.push({ tenant, id: fileId });
  };
  const copy = (tenant: string, id: string, c: Partial<Omit<CopyRef, "id">>) =>
    files.push({
      tenant,
      id,
      copy: {
        purpose: "community_media",
        held: false,
        hidden: false,
        staffPhotoSourceId: null,
        sha256: null,
        ...c,
      },
    });
  const rowsOf = (tenant: string, staffId: string | null) =>
    rows.filter((r) => r.tenant === tenant && r.staffId === staffId);
  return { rows, files, audits, calls, failures, store, photo, copy, rowsOf, live };
}

const A = "ten_a";
const B = "ten_b";
const ANA = "staff_ana";
const BEN = "staff_ben";

let m: ReturnType<typeof memory>;
beforeEach(() => {
  m = memory();
});

describe("erasure: the person's rows only (isolation)", () => {
  it("deletes Ana's rows of gone photos; Ben's rows and academy B stay", async () => {
    // Ana: an approved photo, a withdrawn one and a replaced one, all files gone at erasure.
    m.photo(A, "fil_ana_approved", ANA);
    m.photo(A, "fil_ana_withdrawn", ANA);
    m.photo(A, "fil_ana_replaced", ANA);
    // A colleague in the same academy, one withdrawn (gone) photo: not part of Ana's erasure.
    m.photo(A, "fil_ben_withdrawn", BEN);
    // Academy B: a staff record with the SAME id (made up) and an unlinked row.
    m.photo(B, "fil_b_photo", ANA);
    m.photo(B, "fil_b_upload", null);
    const before = { ben: m.rowsOf(A, BEN).length, b: m.rows.filter((r) => r.tenant === B).length };

    const out = await removeStaffPhotoHashRows(m.store, A, [ANA]);

    expect(out.removed).toBe(12);
    expect(m.rowsOf(A, ANA)).toEqual([]);
    expect(m.rowsOf(A, BEN)).toHaveLength(before.ben);
    expect(m.rows.filter((r) => r.tenant === B)).toHaveLength(before.b);
    expect(m.audits).toEqual([
      {
        tenant: A,
        removal: { staffId: ANA, hashRows: 12, photos: 3, heldCopiesKept: 0, unheldCopies: 0 },
        key: `file.staff_photo_hashes_removed:${ANA}:3:12`,
      },
    ]);
  });

  it("a staff id from another academy finds nothing here (the call is scoped by its academy)", async () => {
    m.photo(B, "fil_b_photo", "staff_only_in_b");
    expect(await removeStaffPhotoHashRows(m.store, A, ["staff_only_in_b"])).toEqual({
      removed: 0,
      staff: [],
    });
    expect(m.rows.filter((r) => r.tenant === B)).toHaveLength(4);
    expect(m.audits).toEqual([]);
  });

  it("never touches unlinked rows (no person can be tied to them here)", async () => {
    m.photo(A, "fil_ana", ANA);
    m.photo(A, "fil_upload", null);
    await removeStaffPhotoHashRows(m.store, A, [ANA]);
    expect(m.rowsOf(A, null)).toHaveLength(4);
  });

  it("the audit carries counts and the staff record only: no copy id, file id or hash", async () => {
    m.photo(A, "fil_ana", ANA);
    m.copy(A, "fil_copy_held", { staffPhotoSourceId: "fil_ana", held: true });
    await removeStaffPhotoHashRows(m.store, A, [ANA]);
    const text = JSON.stringify(m.audits);
    expect(text).not.toContain("fil_");
    expect(text).not.toContain("sha_");
  });
});

describe("copies are found first and left as they are (ACA-2995)", () => {
  it("finds held and unheld copies by source id and by bytes, before the rows go", async () => {
    m.photo(A, "fil_ana", ANA);
    m.copy(A, "fil_by_source_held", { staffPhotoSourceId: "fil_ana", held: true });
    m.copy(A, "fil_by_bytes_held", { sha256: "sha_fil_ana_1024", held: true });
    m.copy(A, "fil_by_bytes_unheld", { sha256: "sha_fil_ana_256" });
    m.copy(A, "fil_staff_only", { staffPhotoSourceId: "fil_ana", purpose: "activity_attachment" });
    m.copy(A, "fil_taken_down", { staffPhotoSourceId: "fil_ana", hidden: true, held: true });
    m.copy(A, "fil_other", { sha256: "sha_unrelated" });
    const copiesBefore = JSON.stringify(m.files);

    await removeStaffPhotoHashRows(m.store, A, [ANA]);

    expect(m.calls).toEqual(["goneRowsOf", "copiesOf", "audit", "deleteRows"]);
    expect(m.audits[0]?.removal).toMatchObject({ heldCopiesKept: 2, unheldCopies: 1 });
    // Nothing written to a copy: held stays held, nothing recorded about them.
    expect(JSON.stringify(m.files)).toBe(copiesBefore);
  });

  it("an empty byte hash (the oriented form) never matches a copy", async () => {
    m.photo(A, "fil_ana", ANA);
    m.copy(A, "fil_empty", { sha256: "" });
    await removeStaffPhotoHashRows(m.store, A, [ANA]);
    expect(m.audits[0]?.removal).toMatchObject({ heldCopiesKept: 0, unheldCopies: 0 });
  });

  it("familyCopies drops staff-only targets, taken-down copies and staff photo files", () => {
    const c = (id: string, extra: Partial<CopyRef>): CopyRef => ({
      id,
      purpose: "community_media",
      held: false,
      hidden: false,
      staffPhotoSourceId: null,
      sha256: null,
      ...extra,
    });
    expect(
      familyCopies([
        c("a", {}),
        c("b", { purpose: "activity_attachment" }),
        c("c", { hidden: true }),
        c("d", { purpose: "staff_official_photo" }),
      ]).map((x) => x.id),
    ).toEqual(["a"]);
  });
});

describe("the leaver purge and a late return (tenancy calls after removeOwnedFiles)", () => {
  it("day 30: the purge deleted the files, so every row of the person goes", async () => {
    m.photo(A, "fil_ana_approved", ANA, true);
    // Day 29 (returned in the window): tenancy never calls; even a call would keep live rows.
    expect((await removeStaffPhotoHashRows(m.store, A, [ANA])).removed).toBe(0);
    expect(m.rowsOf(A, ANA)).toHaveLength(4);
    // Day 30: removeOwnedFiles deleted the file row, then tenancy calls.
    m.files.splice(0, m.files.length);
    expect((await removeStaffPhotoHashRows(m.store, A, [ANA])).removed).toBe(4);
    expect(m.rowsOf(A, ANA)).toEqual([]);
  });

  it("a late return: the old photos' rows go, the new photo's rows (live file) stay", async () => {
    m.photo(A, "fil_ana_old", ANA);
    m.photo(A, "fil_ana_withdrawn_old", ANA);
    // clearIfDue runs before the new write attaches; the new upload is live (and here linked,
    // as if attached already: the live-file rule alone keeps it).
    m.photo(A, "fil_ana_new", ANA, true);
    const r = await removeStaffPhotoHashRows(m.store, A, [ANA]);
    expect(r.removed).toBe(8);
    expect(m.rowsOf(A, ANA).map((x) => x.fileId)).toEqual(Array(4).fill("fil_ana_new"));
  });

  it("a new upload arriving during the purge keeps its rows (linked or not yet)", async () => {
    m.photo(A, "fil_ana_old", ANA);
    m.photo(A, "fil_new_unattached", null, true);
    m.photo(A, "fil_new_attached", ANA, true);
    await removeStaffPhotoHashRows(m.store, A, [ANA]);
    expect(m.rows.map((r) => r.fileId).sort()).toEqual(
      [...Array(4).fill("fil_new_attached"), ...Array(4).fill("fil_new_unattached")].sort(),
    );
  });
});

describe("retry after a failure; idempotent", () => {
  it("a failed delete throws (tenancy keeps the row) and the retry finishes under the same audit key", async () => {
    m.photo(A, "fil_ana", ANA);
    m.failures.delete = 1;
    await expect(removeStaffPhotoHashRows(m.store, A, [ANA])).rejects.toThrow("database");
    expect(m.rowsOf(A, ANA)).toHaveLength(4);
    const r = await removeStaffPhotoHashRows(m.store, A, [ANA]);
    expect(r.removed).toBe(4);
    expect(m.audits).toHaveLength(2);
    // The audit service dedupes on the key: one event.
    expect(new Set(m.audits.map((a) => a.key)).size).toBe(1);
  });

  it("a failed audit deletes nothing; the retry audits and deletes", async () => {
    m.photo(A, "fil_ana", ANA);
    m.failures.audit = 1;
    await expect(removeStaffPhotoHashRows(m.store, A, [ANA])).rejects.toThrow("audit");
    expect(m.rowsOf(A, ANA)).toHaveLength(4);
    expect((await removeStaffPhotoHashRows(m.store, A, [ANA])).removed).toBe(4);
  });

  it("a second call finds nothing, deletes nothing and audits nothing", async () => {
    m.photo(A, "fil_ana", ANA);
    await removeStaffPhotoHashRows(m.store, A, [ANA]);
    const calls = m.calls.length;
    expect(await removeStaffPhotoHashRows(m.store, A, [ANA])).toEqual({ removed: 0, staff: [] });
    expect(m.calls.slice(calls)).toEqual(["goneRowsOf"]);
    expect(m.audits).toHaveLength(1);
  });

  it("no staff ids: no store call at all", async () => {
    expect(await removeStaffPhotoHashRows(m.store, A, [])).toEqual({ removed: 0, staff: [] });
    expect(m.calls).toEqual([]);
  });

  it("several people at once: one audit each, counts per person", () => {
    const plan = removalPlan(
      [
        { fileId: "f1", staffId: BEN, byteSha256: "s1" },
        { fileId: "f2", staffId: ANA, byteSha256: "s2" },
        { fileId: "f2", staffId: ANA, byteSha256: "" },
      ],
      [],
    );
    expect(plan).toEqual([
      { staffId: ANA, hashRows: 2, photos: 1, heldCopiesKept: 0, unheldCopies: 0 },
      { staffId: BEN, hashRows: 1, photos: 1, heldCopiesKept: 0, unheldCopies: 0 },
    ]);
    expect(removalDedupeKey(plan[0]!)).toBe(`file.staff_photo_hashes_removed:${ANA}:1:2`);
  });
});

describe("the never-attached cleanup (orphanFiles)", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);

  it("deletes a gone, unlinked upload once it is a day old; never a live one", () => {
    expect(ORPHAN_HASH_DAYS).toBe(1);
    expect(
      orphanFiles(
        [
          { fileId: "old_gone", live: false, recordedAt: ago(25) },
          { fileId: "old_gone", live: false, recordedAt: ago(30) },
          { fileId: "new_gone", live: false, recordedAt: ago(2) },
          { fileId: "old_live", live: true, recordedAt: ago(48) },
          { fileId: "edge", live: false, recordedAt: ago(24) },
        ],
        now,
      ),
    ).toEqual(["old_gone", "edge"]);
  });
});
