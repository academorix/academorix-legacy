/**
 * @file staff-photo-hash-removal.test.ts
 * @description Staff photo hashes follow the person (ACA-683 promotion #8d d5), pure: the real
 * `staff-photo-hash-removal.ts` (the `removeStaffPhotoHashes` handler, the link to the staff
 * record and the never-attached cleanup) over an in-memory database that answers its statements
 * per academy, as RLS does; everything else it imports is a stub.
 *
 *   the endpoint deletes the caller's academy's rows for the named staff only, never a live
 *   file's, never another academy's, and reads no flag · too many ids are refused · the cleanup
 *   deletes never-attached rows a day after their file is gone, with the flag off too, per
 *   academy · linking runs only with the flag on and only for files a staff record owns ·
 *   once linked, a later erasure finds the rows.
 *
 * Purpose: prove the deletion scope and that it is not gated by the flag.
 * Boundary: test-only; no Encore runtime, database or client; made-up ids.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO d5 brief, 1 Dec.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  interface Hash {
    tenant: string;
    fileId: string;
    variant: string;
    staffId: string | null;
    byteSha256: string;
    recordedAt: Date;
  }
  interface File {
    tenant: string;
    id: string;
    purpose: string;
    ownerId: string | null;
    sha256: string | null;
    mediaSourceId: string | null;
    staffPhotoSourceId: string | null;
    held: boolean;
    hidden: boolean;
  }
  const hashes: Hash[] = [];
  const files: File[] = [];
  const audits: { tenant: string; action: string; target: unknown; changes: unknown }[] = [];
  const counts = { flagReads: 0, globalReads: 0 };
  /** The academy whose AuthData the endpoint sees. */
  const caller = { tenantID: "ten_a" };
  const live = (t: string, id: string) => files.some((f) => f.tenant === t && f.id === id);
  /** A list bound as one Postgres array literal (`pgArrayLiteral`), read back; a JS array fails. */
  const list = (v: unknown): string[] => {
    if (typeof v !== "string" || !v.startsWith("{")) throw new Error("bind a pgArrayLiteral");
    return v === "{}" ? [] : (JSON.parse(`[${v.slice(1, -1)}]`) as string[]);
  };
  const em = (t: string | null) => ({
    execute: async (sql: string, p: unknown[] = []) => {
      if (t === null) {
        counts.globalReads += 1;
        if (sql.includes("FROM staff_photo_hashes WHERE staff_id IS NULL"))
          return [...new Set(hashes.filter((h) => h.staffId === null).map((h) => h.tenant))].map(
            (tenant_id) => ({ tenant_id }),
          );
        throw new Error(`unexpected global statement: ${sql}`);
      }
      const mine = hashes.filter((h) => h.tenant === t);
      if (sql.includes("SELECT h.file_id::text AS file_id, h.staff_id::text")) {
        const staff = list(p[0]);
        return mine
          .filter((h) => h.staffId !== null && staff.includes(h.staffId) && !live(t, h.fileId))
          .map((h) => ({ file_id: h.fileId, staff_id: h.staffId, byte_sha256: h.byteSha256 }));
      }
      if (sql.includes("f.staff_photo_source_id = ANY")) {
        const [ids, shas] = [list(p[0]), list(p[1])];
        return files
          .filter(
            (f) =>
              f.tenant === t &&
              ((f.staffPhotoSourceId !== null && ids.includes(f.staffPhotoSourceId)) ||
                (f.mediaSourceId !== null && f.sha256 !== null && shas.includes(f.sha256))),
          )
          .map((f) => ({
            id: f.id,
            purpose: f.purpose,
            held: f.held,
            hidden: f.hidden,
            staff_photo_source_id: f.staffPhotoSourceId,
            sha256: f.sha256,
          }));
      }
      if (sql.includes("DELETE FROM staff_photo_hashes") && sql.includes("h.staff_id = ANY")) {
        const [staff, ids] = [list(p[0]), list(p[1])];
        const gone = mine.filter(
          (h) =>
            h.staffId !== null &&
            staff.includes(h.staffId) &&
            ids.includes(h.fileId) &&
            !live(t, h.fileId),
        );
        for (const g of gone) hashes.splice(hashes.indexOf(g), 1);
        return gone.map((g) => ({ staff_id: g.staffId, file_id: g.fileId }));
      }
      if (sql.includes("GROUP BY h.file_id")) {
        const ids = [...new Set(mine.filter((h) => h.staffId === null).map((h) => h.fileId))];
        return ids.map((id) => {
          const f = files.find(
            (x) => x.tenant === t && x.id === id && x.purpose === "staff_official_photo",
          );
          const rows = mine.filter((h) => h.fileId === id && h.staffId === null);
          return {
            file_id: id,
            owner_id: f?.ownerId ?? null,
            live: f !== undefined,
            recorded_at: new Date(Math.min(...rows.map((r) => r.recordedAt.getTime()))),
          };
        });
      }
      if (sql.includes("UPDATE staff_photo_hashes SET staff_id")) {
        const [staff, id] = p as [string, string];
        const hit = mine.filter((h) => h.fileId === id && h.staffId === null);
        for (const h of hit) h.staffId = staff;
        return hit.map((h) => ({ file_id: h.fileId }));
      }
      if (sql.includes("DELETE FROM staff_photo_hashes") && sql.includes("h.staff_id IS NULL")) {
        const [ids, cutoff] = [list(p[0]), p[1] as string];
        const gone = mine.filter(
          (h) =>
            ids.includes(h.fileId) &&
            h.staffId === null &&
            h.recordedAt.getTime() <= new Date(cutoff).getTime() &&
            !live(t, h.fileId),
        );
        for (const g of gone) hashes.splice(hashes.indexOf(g), 1);
        return gone.map((g) => ({ file_id: g.fileId }));
      }
      throw new Error(`unexpected statement: ${sql}`);
    },
  });
  const reset = () => {
    hashes.splice(0);
    files.splice(0);
    audits.splice(0);
    counts.flagReads = 0;
    counts.globalReads = 0;
    caller.tenantID = "ten_a";
  };
  return { hashes, files, audits, counts, caller, em, reset, live };
});

const PREFIX: Record<string, string> = { staff: "stf", file: "fil", tenant: "ten" };
vi.mock("@academorix/db", () => ({
  fromPublicId: (kind: string, id: string) => {
    if (!id.startsWith(`${PREFIX[kind]}_`)) throw new Error(`Expected a ${kind} id`);
    return id;
  },
  toPublicId: (_kind: string, id: string) => id,
  tryFromPublicId: (kind: string, id: string) => (id.startsWith(`${PREFIX[kind]}_`) ? id : null),
  withTenant: async (_orm: unknown, ctx: { tenantID: string }, fn: (em: unknown) => unknown) =>
    fn(db.em(ctx.tenantID)),
  withGlobal: async (_orm: unknown, fn: (em: unknown) => unknown) => fn(db.em(null)),
  // The real one makes a Postgres array literal; the fake database reads the list itself.
  pgArrayLiteral: (xs: readonly string[]) => `{${xs.map((x) => JSON.stringify(x)).join(",")}}`,
}));
vi.mock("~encore/clients", () => ({
  config: {
    academyCapabilityFlag: async () => {
      db.counts.flagReads += 1;
      return { on: true, source: "store" };
    },
  },
}));
vi.mock("encore.dev/api", () => ({ api: (_opts: unknown, handler: unknown) => handler }));
vi.mock("encore.dev/log", () => ({ warn: () => undefined }));
vi.mock("../../../../../service-kit/authz", () => ({ tenantCaller: () => db.caller }));
vi.mock("../../../../../service-kit/errors", () => ({
  coded: {
    invalidArgument: (code: string, message: string) => Object.assign(new Error(message), { code }),
  },
  guard: (fn: () => unknown) => fn(),
}));
vi.mock("../functions/audit-publish.function", () => ({
  recordSystemAudit: async (
    tenant: string,
    _system: string,
    input: { action: string; target: unknown; changes: unknown },
  ) => {
    db.audits.push({ tenant, action: input.action, target: input.target, changes: input.changes });
  },
}));
vi.mock("../services/bucket.service", () => ({ errorClass: () => "error" }));
vi.mock("../../../database/orm", () => ({ getOrm: async () => ({}) }));

import {
  cleanStaffPhotoHashes,
  linkStaffPhotoHashRows,
  removeStaffPhotoHashes,
} from "../actions/staff-photo-hash-removal";

const A = "ten_a";
const B = "ten_b";
const NOW = new Date("2026-12-01T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

/** A staff photo's hash rows (+ its file row when `live`). */
function photo(
  tenant: string,
  fileId: string,
  staffId: string | null,
  o: { live?: boolean; owner?: string | null; at?: Date } = {},
) {
  for (const v of ["", "256", "1024"])
    db.hashes.push({
      tenant,
      fileId,
      variant: v,
      staffId,
      byteSha256: `sha_${fileId}_${v}`,
      recordedAt: o.at ?? hoursAgo(72),
    });
  if (o.live)
    db.files.push({
      tenant,
      id: fileId,
      purpose: "staff_official_photo",
      ownerId: o.owner ?? null,
      sha256: `sha_${fileId}_`,
      mediaSourceId: null,
      staffPhotoSourceId: null,
      held: false,
      hidden: false,
    });
}
const rowsOf = (tenant: string, staffId: string | null) =>
  db.hashes.filter((h) => h.tenant === tenant && h.staffId === staffId);
const remove = removeStaffPhotoHashes as unknown as (req: {
  staffIds: string[];
}) => Promise<{ removed: number }>;

beforeEach(() => db.reset());

describe("removeStaffPhotoHashes (the endpoint tenancy calls)", () => {
  it("deletes the named person's rows of gone files in the caller's academy only", async () => {
    photo(A, "fil_ana_withdrawn", "stf_ana");
    photo(A, "fil_ana_live", "stf_ana", { live: true, owner: "stf_ana" });
    photo(A, "fil_ben", "stf_ben");
    photo(B, "fil_b", "stf_ana");
    db.files.push({
      tenant: A,
      id: "fil_copy",
      purpose: "community_media",
      ownerId: "pst_1",
      sha256: "sha_fil_ana_withdrawn_1024",
      mediaSourceId: "fil_lost",
      staffPhotoSourceId: null,
      held: true,
      hidden: false,
    });

    expect(await remove({ staffIds: ["stf_ana"] })).toEqual({ removed: 3 });

    expect(rowsOf(A, "stf_ana").map((h) => h.fileId)).toEqual(Array(3).fill("fil_ana_live"));
    expect(rowsOf(A, "stf_ben")).toHaveLength(3);
    expect(rowsOf(B, "stf_ana")).toHaveLength(3);
    // The held copy stays held and untouched.
    expect(db.files.find((f) => f.id === "fil_copy")).toMatchObject({
      held: true,
      staffPhotoSourceId: null,
    });
    expect(db.audits).toEqual([
      {
        tenant: A,
        action: "file.staff_photo_hashes_removed",
        target: { type: "staff", id: "stf_ana", label: null },
        changes: [
          { field: "hashRows", after: 3, class: "internal" },
          { field: "photos", after: 1, class: "internal" },
          { field: "heldCopiesKept", after: 1, class: "internal" },
          { field: "unheldCopies", after: 0, class: "internal" },
        ],
      },
    ]);
    // Deletion is not behind the flag: nothing asked config.
    expect(db.counts.flagReads).toBe(0);
    expect(db.counts.globalReads).toBe(0);
  });

  it("academy B's caller can't reach academy A's rows with A's staff id", async () => {
    photo(A, "fil_ana", "stf_ana");
    db.caller.tenantID = B;
    expect(await remove({ staffIds: ["stf_ana"] })).toEqual({ removed: 0 });
    expect(rowsOf(A, "stf_ana")).toHaveLength(3);
    expect(db.audits).toEqual([]);
  });

  it("a retry after success removes nothing more", async () => {
    photo(A, "fil_ana", "stf_ana");
    await remove({ staffIds: ["stf_ana"] });
    expect(await remove({ staffIds: ["stf_ana"] })).toEqual({ removed: 0 });
    expect(db.audits).toHaveLength(1);
  });

  it("refuses an id of another kind and more than 500 ids", async () => {
    await expect(remove({ staffIds: ["usr_1"] })).rejects.toThrow("staff");
    await expect(
      remove({ staffIds: Array.from({ length: 501 }, (_, i) => `stf_${i}`) }),
    ).rejects.toMatchObject({ code: "files_invalid_argument" });
  });
});

describe("the never-attached cleanup (inside the backfill cron)", () => {
  it("flag off: deletes unlinked rows a day after their file is gone, per academy; links nothing", async () => {
    photo(A, "fil_old_gone", null, { at: hoursAgo(30) });
    photo(A, "fil_new_gone", null, { at: hoursAgo(3) });
    photo(A, "fil_attached", null, { live: true, owner: "stf_ana", at: hoursAgo(72) });
    photo(A, "fil_linked_gone", "stf_ben", { at: hoursAgo(72) });
    photo(B, "fil_b_old_gone", null, { at: hoursAgo(48) });
    const linkOn = vi.fn(async (_tenantId: string) => false);

    const r = await cleanStaffPhotoHashes(linkOn, NOW);

    expect(r).toEqual({ tenants: 2, linked: 0, removed: 6 });
    expect(linkOn.mock.calls.map(([t]) => t).sort()).toEqual([A, B]);
    expect(db.hashes.map((h) => h.fileId).sort()).toEqual(
      [
        ...Array(3).fill("fil_attached"),
        ...Array(3).fill("fil_linked_gone"),
        ...Array(3).fill("fil_new_gone"),
      ].sort(),
    );
    expect(rowsOf(A, null).filter((h) => h.fileId === "fil_attached")).toHaveLength(3);
    // Counts only, per academy.
    expect(db.audits.map((a) => [a.tenant, a.action, a.changes])).toEqual(
      expect.arrayContaining([
        [
          A,
          "file.staff_photo_hash_orphans_removed",
          [{ field: "photos", after: 1, class: "internal" }],
        ],
        [
          B,
          "file.staff_photo_hash_orphans_removed",
          [{ field: "photos", after: 1, class: "internal" }],
        ],
      ]),
    );
    expect(JSON.stringify(db.audits)).not.toContain("fil_");
  });

  it("flag on: links an attached file's rows; a later erasure then finds and deletes them", async () => {
    photo(A, "fil_attached", null, { live: true, owner: "stf_ana" });
    photo(A, "fil_other_owner", null, { live: true, owner: "pst_1" });
    const r = await cleanStaffPhotoHashes(async () => true, NOW);
    expect(r).toMatchObject({ linked: 3, removed: 0 });
    expect(rowsOf(A, "stf_ana")).toHaveLength(3);
    expect(rowsOf(A, null).map((h) => h.fileId)).toEqual(Array(3).fill("fil_other_owner"));
    // The person leaves; the purge deletes the file, then calls files.
    db.files.splice(
      db.files.findIndex((f) => f.id === "fil_attached"),
      1,
    );
    expect(await remove({ staffIds: ["stf_ana"] })).toEqual({ removed: 3 });
  });

  it("nothing unlinked: one read of the academy list, nothing else", async () => {
    photo(A, "fil_ana", "stf_ana");
    expect(await cleanStaffPhotoHashes(async () => true, NOW)).toEqual({
      tenants: 0,
      linked: 0,
      removed: 0,
    });
    expect(db.counts.globalReads).toBe(1);
  });
});

describe("linkStaffPhotoHashRows (attach)", () => {
  it("links to a staff owner only and never relinks a linked row", async () => {
    photo(A, "fil_x", null);
    photo(A, "fil_y", "stf_first");
    expect(
      await linkStaffPhotoHashRows(A, [
        { fileId: "fil_x", ownerId: "stf_ana" },
        { fileId: "fil_y", ownerId: "stf_other" },
        { fileId: "fil_x", ownerId: "msg_1" },
        { fileId: "fil_x", ownerId: null },
      ]),
    ).toBe(3);
    expect(rowsOf(A, "stf_ana")).toHaveLength(3);
    expect(rowsOf(A, "stf_first")).toHaveLength(3);
  });
});
