/**
 * @file staff-photo-hash-gate.test.ts
 * @description Flag off = no processing (ACA-683 promotion #8d d4, CTO ruling 0 + option (b)),
 * pure: the real `staff-photo-hashes.ts` runs against a fake flag store, a fake bucket, a fake
 * decoder and an in-memory database that counts every read and write; everything else it imports
 * is a stub.
 *
 *   the `files-staff-photo-hash-backfill` cron returns before any read with the flag off (or
 *   unreadable), and per academy · completeUpload of a staff photo never downloads it · the reuse
 *   path, the cross-academy copy and derive's 256 / 1024 px widths decode nothing and write no row
 *   (the oriented row included) · the on-demand fill behind a match reads no staff photo bytes ·
 *   d1 / d3's refusals do nothing with the flag off · each with a flag-on control, so the fakes are
 *   proven to see the work.
 *
 * Purpose: with `staffPhoto.hideUnacknowledgedPublished` off, nothing about a staff photo's bytes
 * is read, decoded, hashed or stored (no `staff_photo_hashes` row). The `staff_photo_source_id`
 * paths are pinned in notice-hold.test.ts (`sourcesToRecord`) and media-library.test.ts (Encore).
 * Boundary: test-only; no Encore runtime, database, bucket or client; made-up ids.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO ruling 0, 1 Dec.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  /** What the flag store answers, one entry per read (the last one repeats). */
  const flag: { answers: ({ on: boolean; source: "store" | "defaults" } | Error)[] } = {
    answers: [],
  };
  const counts = {
    flagReads: 0,
    downloads: 0,
    decodes: 0,
    inserts: 0,
    hashRows: 0,
    globalReads: 0,
    tenancyCalls: 0,
  };
  /** Statements run under each academy's RLS context, by tenant id. */
  const tenantSql = new Map<string, string[]>();
  /** Each academy's staff photo files missing a hash. */
  const missing = new Map<
    string,
    { id: string; object_key: string; mime: string; variants: string[]; done: string[] }[]
  >();
  const reset = () => {
    flag.answers = [];
    for (const k of Object.keys(counts)) counts[k as keyof typeof counts] = 0;
    tenantSql.clear();
    missing.clear();
  };
  const em = (tenantId: string | null) => ({
    execute: async (sql: string, params: unknown[] = []) => {
      if (tenantId === null) {
        fake.counts.globalReads += 1;
        if (sql.includes("SELECT DISTINCT f.tenant_id"))
          return [...missing.keys()].map((tenant_id) => ({ tenant_id }));
        return [];
      }
      const log = tenantSql.get(tenantId) ?? [];
      log.push(sql);
      tenantSql.set(tenantId, log);
      if (sql.includes("INSERT INTO staff_photo_hashes")) {
        counts.inserts += 1;
        counts.hashRows += params.length / 5;
        return [];
      }
      if (sql.includes("SELECT (EXISTS")) return [{ any: true }];
      if (sql.includes("FROM files f")) return missing.get(tenantId) ?? [];
      return [];
    },
    nativeDelete: async () => 0,
  });
  return { flag, counts, tenantSql, missing, reset, em };
});

vi.mock("~encore/clients", () => ({
  config: {
    platformCapabilityFlag: async () => {
      fake.counts.flagReads += 1;
      const a = fake.flag.answers.length > 1 ? fake.flag.answers.shift()! : fake.flag.answers[0]!;
      if (a instanceof Error) throw a;
      return a;
    },
  },
  tenancy: {
    staffPhotosShown: async () => {
      fake.counts.tenancyCalls += 1;
      return { fileIds: [], noticePending: [] };
    },
  },
}));
vi.mock("@academorix/db", () => ({
  fromPublicId: (_kind: string, id: string) => id,
  toPublicId: (_kind: string, id: string) => id,
  withTenant: async (_orm: unknown, ctx: { tenantID: string }, fn: (em: unknown) => unknown) =>
    fn(fake.em(ctx.tenantID)),
  withGlobal: async (_orm: unknown, fn: (em: unknown) => unknown) => fn(fake.em(null)),
}));
vi.mock("encore.dev/api", () => ({ api: (_opts: unknown, handler: unknown) => handler }));
vi.mock("encore.dev/cron", () => ({
  CronJob: class CronJob {
    readonly stub = true;
  },
}));
vi.mock("encore.dev/log", () => ({ warn: () => undefined }));
vi.mock("../../lib/errors", () => ({
  coded: {
    failedPrecondition: (code: string, message: string) =>
      Object.assign(new Error(message), { code }),
  },
  guard: (fn: () => unknown) => fn(),
}));
vi.mock("./audit-publish", () => ({ recordAudit: async () => undefined }));
vi.mock("./bucket", () => ({
  careFiles: {
    download: async () => {
      fake.counts.downloads += 1;
      return new Uint8Array([1, 2, 3]);
    },
    remove: async () => undefined,
  },
  errorClass: () => "error",
  isObjectNotFound: () => false,
  variantKey: (key: string, v: string) => `${key}/${v}`,
  variantMime: () => "image/webp",
}));
vi.mock("./entities", () => ({
  FileRow: class FileRow {
    readonly stub = true;
  },
}));
vi.mock("./orm", () => ({ getOrm: async () => ({}) }));
vi.mock("./staff-photo-hash", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  // A decode that counts; an original with an EXIF orientation (so an `oriented` row would go too).
  imageHashes: async () => {
    fake.counts.decodes += 1;
    return { pixel: "px", bytes: "b", oriented: "or", frames: [] };
  },
}));

import {
  backfillStaffPhotoHashes,
  hashMissingStaffPhotos,
  noteStaffPhotoHash,
  refuseStaffPhotoBytes,
  refuseStaffPhotoCopy,
  staffPhotoUploadGate,
} from "./staff-photo-hashes";
import { ORIGINAL } from "./staff-photo-hash";

const ON = { on: true, source: "store" } as const;
const OFF = { on: false, source: "store" } as const;
const UNREAD = { on: true, source: "defaults" } as const;
const A = "ten_a";
const B = "ten_b";
const caller = { tenantID: A, userID: "usr_1", grantedPaths: [""] } as never;
const staffPhoto = (id: string) => ({
  id,
  object_key: `${A}/${id}`,
  mime: "image/jpeg",
  variants: ["256", "1024"],
  done: [],
});

/** Nothing about a staff photo's bytes was read, decoded or stored. */
const nothingProcessed = () => {
  expect(fake.counts.downloads).toBe(0);
  expect(fake.counts.decodes).toBe(0);
  expect(fake.counts.inserts).toBe(0);
  expect(fake.counts.hashRows).toBe(0);
  expect(fake.counts.tenancyCalls).toBe(0);
};

beforeEach(() => {
  fake.reset();
  fake.missing.set(A, [staffPhoto("fil_a1"), staffPhoto("fil_a2")]);
  fake.missing.set(B, [staffPhoto("fil_b1")]);
});

describe("the files-staff-photo-hash-backfill cron (CTO ruling 0)", () => {
  it("flag off: returns before reading anything; zero bytes, zero rows", async () => {
    fake.flag.answers = [OFF];
    expect(await backfillStaffPhotoHashes()).toEqual({ tenants: 0, hashed: 0, incomplete: 0 });
    nothingProcessed();
    expect(fake.counts.globalReads).toBe(0);
    expect(fake.tenantSql.size).toBe(0);
    expect(fake.counts.flagReads).toBe(1);
  });

  it("flag unreadable (or the read throws): the same, nothing is processed", async () => {
    for (const answer of [UNREAD, new Error("config down")]) {
      fake.reset();
      fake.missing.set(A, [staffPhoto("fil_a1")]);
      fake.flag.answers = [answer];
      expect(await backfillStaffPhotoHashes()).toEqual({ tenants: 0, hashed: 0, incomplete: 0 });
      nothingProcessed();
      expect(fake.counts.globalReads).toBe(0);
      expect(fake.tenantSql.size).toBe(0);
    }
  });

  it("per academy: the flag off for the next academy skips it before its first read", async () => {
    // Run start on, academy A on, academy B off.
    fake.flag.answers = [ON, ON, OFF];
    const r = await backfillStaffPhotoHashes();
    expect(r.tenants).toBe(1);
    expect(fake.tenantSql.get(A)?.length).toBeGreaterThan(0);
    expect(fake.tenantSql.has(B)).toBe(false);
    expect(fake.counts.flagReads).toBe(3);
  });

  it("flag on (control): every missing image is hashed, the original with its oriented row", async () => {
    fake.flag.answers = [ON];
    const r = await backfillStaffPhotoHashes();
    expect(r.tenants).toBe(2);
    // 3 files × (original + 256 + 1024).
    expect(r.hashed).toBe(9);
    expect(fake.counts.downloads).toBe(9);
    // Each original also keeps its oriented form: 9 images, 12 rows.
    expect(fake.counts.hashRows).toBe(12);
  });
});

describe("every other path that hashes a staff photo (CTO 2c, flag off = no processing)", () => {
  const upload = {
    fileId: "fil_new",
    objectKey: `${A}/fil_new`,
    purpose: "staff_official_photo",
    mime: "image/jpeg",
  };

  it("completeUpload of a staff photo, flag off: never downloaded, no row", async () => {
    fake.flag.answers = [OFF];
    await staffPhotoUploadGate(caller, upload, "idem-1");
    nothingProcessed();
    expect(fake.tenantSql.size).toBe(0);
  });

  it("completeUpload of a staff photo, flag on (control): hashed with its oriented row", async () => {
    fake.flag.answers = [ON];
    await staffPhotoUploadGate(caller, upload, "idem-2");
    expect(fake.counts.downloads).toBe(1);
    expect(fake.counts.hashRows).toBe(2);
  });

  it("the reuse path and the cross-academy staff photo copy, flag off: nothing decoded, no row", async () => {
    for (const answer of [OFF, UNREAD]) {
      fake.reset();
      fake.flag.answers = [answer];
      await noteStaffPhotoHash(A, "fil_copy", ORIGINAL, new Uint8Array([9]), "image/jpeg");
      nothingProcessed();
      expect(fake.tenantSql.size).toBe(0);
    }
  });

  it("derive's 256 / 1024 px widths, flag off: nothing decoded, no row", async () => {
    fake.flag.answers = [OFF];
    for (const v of [ORIGINAL, "256", "1024"])
      await noteStaffPhotoHash(A, "fil_derived", v, new Uint8Array([7]), "image/webp");
    nothingProcessed();
    expect(fake.tenantSql.size).toBe(0);
  });

  it("noteStaffPhotoHash, flag on (control): writes the width and the original's oriented row", async () => {
    fake.flag.answers = [ON];
    await noteStaffPhotoHash(A, "fil_derived", "1024", new Uint8Array([7]), "image/webp");
    expect(fake.counts.hashRows).toBe(1);
    await noteStaffPhotoHash(A, "fil_derived", ORIGINAL, new Uint8Array([7]), "image/jpeg");
    expect(fake.counts.hashRows).toBe(3);
  });

  it("the on-demand fill behind a match reads no staff photo bytes unless the flag is on", async () => {
    for (const flagOn of [false, null] as const) {
      fake.reset();
      fake.missing.set(A, [staffPhoto("fil_a1")]);
      const r = await hashMissingStaffPhotos(A, 50, flagOn);
      // Whether a hash is missing is still known (rows only), so a match can refuse on it.
      expect(r).toEqual({ hashed: 0, incomplete: true });
      nothingProcessed();
    }
    fake.reset();
    fake.flag.answers = [OFF];
    expect(await hashMissingStaffPhotos(B, 50)).toEqual({ hashed: 0, incomplete: false });
    nothingProcessed();
  });
});

describe("d1 / d3 refusals with the flag off do nothing", () => {
  it("an upload, a reuse and a library copy into a family-visible slot: no read, no decode", async () => {
    fake.flag.answers = [OFF];
    await staffPhotoUploadGate(
      caller,
      {
        fileId: "fil_post",
        objectKey: `${A}/fil_post`,
        purpose: "community_media",
        mime: "image/png",
      },
      "idem-3",
    );
    await refuseStaffPhotoBytes(
      caller,
      {
        fileId: "fil_r",
        purpose: "community_media",
        mime: "image/png",
        bytes: new Uint8Array([1]),
      },
      "idem-4",
    );
    await refuseStaffPhotoCopy(
      caller,
      {
        sourceId: "fil_s",
        purpose: "community_media",
        mime: "image/webp",
        bytes: new Uint8Array([1]),
      },
      "idem-5",
    );
    nothingProcessed();
    expect(fake.tenantSql.size).toBe(0);
  });
});
