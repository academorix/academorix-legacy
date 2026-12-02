import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { variantKey } from "../services/bucket.service";
import { brandAssets, careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { sweepObjectCleanup } from "../actions/object-cleanup.action";
import { getOrm } from "../../../database/orm";
import { enqueueScan, onFileUploaded } from "../actions/scan.action";

/*
 * C-12 step 3 (ACA-1779), on the F34 shape (ACA-1700): the callers try the removal with no
 * transaction open, then record the keys that still failed in `object_cleanup` in the same
 * transaction as the row delete. A bucket that fails leaves the entry for the sweep and never
 * changes the answer; a working bucket leaves no entry.
 */

const SECRET = "sentinel-bucket-3c4d5e-never-printed";
const accessDenied = () => Object.assign(new Error(SECRET), { name: "AccessDenied" });

let w: OpsWorld;
let uuid: string;
beforeAll(async () => {
  w = await opsWorld("occ");
  uuid = fromPublicId("tenant", w.tenantId);
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Entry {
  bucket: string;
  object_key: string;
  reason: string;
  attempts: number;
}

/** The academy's object_cleanup entries (the table is global; the key starts with the tenant uuid). */
const entries = async (): Promise<Entry[]> =>
  withGlobal(await getOrm(), (em) =>
    em.execute<Entry[]>(
      `SELECT bucket, object_key, reason, attempts FROM object_cleanup
        WHERE tenant_id = ?::uuid ORDER BY bucket, object_key`,
      [uuid],
    ),
  );
const keysOf = async (reason?: string) =>
  (await entries()).filter((e) => !reason || e.reason === reason).map((e) => e.object_key);

/** A `clean` file with its original and variants in the bucket(s), owned by `ownerId`. */
async function seedFile(opts: {
  purpose: string;
  mime?: string;
  variants?: string[];
  ownerId?: string;
}) {
  const mime = opts.mime ?? "image/png";
  const ownerId = opts.ownerId ?? newPublicId("staff");
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose: opts.purpose, name: "f.png", mime, sizeBytes: 4 },
    { authData: w.owner },
  );
  const row = await withTenant(await getOrm(), w.owner, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    f.status = "clean";
    f.variants = opts.variants ?? [];
    return f;
  });
  const key = row.objectKey;
  await careFiles.upload(key, Buffer.from("x"));
  for (const v of opts.variants ?? []) await careFiles.upload(variantKey(key, v), Buffer.from("v"));
  await files.attachFiles({ fileIds: [r.file.id], ownerId, readers: [] }, { authData: w.owner });
  return { id: r.file.id, key, ownerId };
}

const gone = async (id: string) =>
  files
    .downloadUrl({ fileId: id }, { authData: w.owner })
    .then(() => false)
    .catch((e: { code?: string }) => e.code === "not_found");

describe("removeOwnedFiles records the object keys (non-strict purposes)", () => {
  it("a working bucket removes every object and leaves no entry", async () => {
    const f = await seedFile({ purpose: "document", variants: ["256", "1024"] });
    expect(
      await files.removeOwnedFiles(
        { ownerId: f.ownerId, purpose: "document" },
        { authData: w.owner },
      ),
    ).toEqual({ removed: 1 });
    expect(await gone(f.id)).toBe(true);
    expect(await careFiles.exists(f.key)).toBe(false);
    expect(await careFiles.exists(variantKey(f.key, "256"))).toBe(false);
    expect(await careFiles.exists(variantKey(f.key, "1024"))).toBe(false);
    expect(await keysOf()).toEqual([]);
  });

  it("a failing bucket: rows gone, readers get not_found, one entry per key, the count unchanged", async () => {
    const f = await seedFile({ purpose: "document", variants: ["256", "1024"] });
    vi.spyOn(careFiles, "remove").mockRejectedValue(accessDenied());
    expect(
      await files.removeOwnedFiles(
        { ownerId: f.ownerId, purpose: "document" },
        { authData: w.owner },
      ),
    ).toEqual({ removed: 1 });
    expect(await gone(f.id)).toBe(true);
    const mine = (await entries()).filter((e) => e.object_key.startsWith(f.key));
    expect(mine.map((e) => e.object_key).sort()).toEqual(
      [f.key, variantKey(f.key, "1024"), variantKey(f.key, "256")].sort(),
    );
    expect(mine.every((e) => e.bucket === "care-files" && e.reason === "removed_owned")).toBe(true);
    // The bucket recovers: the sweep removes the objects and the entries.
    vi.restoreAllMocks();
    const due = new Date(Date.now() + 60_000);
    await sweepObjectCleanup(due);
    expect(await careFiles.exists(f.key)).toBe(false);
    expect(await careFiles.exists(variantKey(f.key, "256"))).toBe(false);
    expect(await keysOf()).toEqual([]);
  });

  it("a partial failure keeps only the keys that failed", async () => {
    const f = await seedFile({ purpose: "document", variants: ["256"] });
    const real = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      if (k.endsWith("/v/256") || k.endsWith(".v.256")) throw accessDenied();
      return real(k);
    });
    await files.removeOwnedFiles(
      { ownerId: f.ownerId, purpose: "document" },
      { authData: w.owner },
    );
    expect(await keysOf()).toEqual([variantKey(f.key, "256")]);
    expect(await careFiles.exists(f.key)).toBe(false);
    vi.restoreAllMocks();
    await sweepObjectCleanup(new Date(Date.now() + 60_000));
    expect(await careFiles.exists(variantKey(f.key, "256"))).toBe(false);
    expect(await keysOf()).toEqual([]);
  });

  it("staff_official_photo stays strict: it throws, keeps its row and records nothing", async () => {
    const f = await seedFile({ purpose: "staff_official_photo", variants: ["256"] });
    vi.spyOn(careFiles, "remove").mockRejectedValue(accessDenied());
    await expect(
      files.removeOwnedFiles(
        { ownerId: f.ownerId, purpose: "staff_official_photo" },
        { authData: w.owner },
      ),
    ).rejects.toBeTruthy();
    expect((await files.fileInfo({ fileIds: [f.id] }, { authData: w.owner })).files).toHaveLength(
      1,
    );
    expect(await keysOf()).toEqual([]);
    vi.restoreAllMocks();
    await files.removeOwnedFiles(
      { ownerId: f.ownerId, purpose: "staff_official_photo" },
      { authData: w.owner },
    );
  });

  it("brand_logo: the public brand-assets copy is removed, or recorded when it fails", async () => {
    const ok = await seedFile({ purpose: "brand_logo", variants: ["256"], ownerId: w.tenantId });
    await brandAssets.upload(ok.key, Buffer.from("x"));
    await brandAssets.upload(variantKey(ok.key, "256"), Buffer.from("v"));
    await files.removeOwnedFiles(
      { ownerId: w.tenantId, purpose: "brand_logo", fileIds: [ok.id] },
      { authData: w.owner },
    );
    expect(await brandAssets.exists(ok.key)).toBe(false);
    expect(await brandAssets.exists(variantKey(ok.key, "256"))).toBe(false);
    expect(await keysOf()).toEqual([]);

    const bad = await seedFile({ purpose: "brand_logo", variants: ["256"], ownerId: w.tenantId });
    await brandAssets.upload(bad.key, Buffer.from("x"));
    await brandAssets.upload(variantKey(bad.key, "256"), Buffer.from("v"));
    vi.spyOn(brandAssets, "remove").mockRejectedValue(accessDenied());
    await files.removeOwnedFiles(
      { ownerId: w.tenantId, purpose: "brand_logo", fileIds: [bad.id] },
      { authData: w.owner },
    );
    const left = await entries();
    expect(left.map((e) => [e.bucket, e.object_key]).sort()).toEqual(
      [
        ["brand-assets", bad.key],
        ["brand-assets", variantKey(bad.key, "256")],
      ].sort(),
    );
    // The private copy went; the public one is recorded and the sweep removes it later.
    expect(await careFiles.exists(bad.key)).toBe(false);
    vi.restoreAllMocks();
    await sweepObjectCleanup(new Date(Date.now() + 60_000));
    expect(await brandAssets.exists(bad.key)).toBe(false);
    expect(await brandAssets.exists(variantKey(bad.key, "256"))).toBe(false);
    expect(await keysOf()).toEqual([]);
  });
});

describe("video purges record the part keys", () => {
  const upload = async (ownerId: string) => {
    const up = await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      { authData: w.headCoach },
    );
    const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(FileRow, { id: up.file.id as never }),
    );
    const part = `${row.objectKey}/p/1`;
    await careFiles.upload(part, Buffer.alloc(10));
    return part;
  };

  it("a working bucket removes the parts and leaves no entry", async () => {
    const ownerId = newPublicId("videoMatch");
    const part = await upload(ownerId);
    expect((await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId })).removed).toBe(1);
    expect(await careFiles.exists(part)).toBe(false);
    expect(await keysOf()).toEqual([]);
  });

  it("a failing part leaves a video_purge entry, and the sweep finishes it", async () => {
    const ownerId = newPublicId("videoMatch");
    const part = await upload(ownerId);
    vi.spyOn(careFiles, "remove").mockRejectedValue(accessDenied());
    expect((await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId })).removed).toBe(1);
    expect(await keysOf("video_purge")).toEqual([part]);
    vi.restoreAllMocks();
    await sweepObjectCleanup(new Date(Date.now() + 60_000));
    expect(await careFiles.exists(part)).toBe(false);
    expect(await keysOf()).toEqual([]);
  });

  it("an abandoned pending upload's parts are recorded too, and a skill clip's", async () => {
    const ownerId = newPublicId("videoMatch");
    const part = await upload(ownerId);
    vi.spyOn(careFiles, "remove").mockRejectedValue(accessDenied());
    const far = new Date(Date.now() + 3600_000).toISOString();
    expect(
      (await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId, pendingBefore: far })).removed,
    ).toBe(1);
    expect(await keysOf("video_purge")).toEqual([part]);
    vi.restoreAllMocks();
    await sweepObjectCleanup(new Date(Date.now() + 60_000));
    expect(await keysOf()).toEqual([]);

    const attempt = newPublicId("skillAttempt");
    const up = await files.requestSkillClipUpload(
      { ownerId: attempt, name: "k.mp4", mime: "video/mp4", sizeBytes: 10 },
      { authData: w.headCoach },
    );
    const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(FileRow, { id: up.file.id as never }),
    );
    const clipPart = `${row.objectKey}/p/1`;
    await careFiles.upload(clipPart, Buffer.alloc(10));
    vi.spyOn(careFiles, "remove").mockRejectedValue(accessDenied());
    expect((await files.purgeSkillClip({ tenantId: w.tenantId, ownerId: attempt })).removed).toBe(
      1,
    );
    expect(await keysOf("video_purge")).toEqual([clipPart]);
    vi.restoreAllMocks();
    await sweepObjectCleanup(new Date(Date.now() + 60_000));
    expect(await careFiles.exists(clipPart)).toBe(false);
    expect(await keysOf()).toEqual([]);
  });
});

describe("quarantine", () => {
  const EICAR = Buffer.from(
    ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!", "$H+H*"].join(""),
    "latin1",
  );

  it("a failed removal is recorded, not lost; the sweep removes the object later", async () => {
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "document",
        name: "form.pdf",
        mime: "application/pdf",
        sizeBytes: EICAR.length,
      },
      { authData: w.guardian },
    );
    const key = await withTenant(await getOrm(), w.guardian, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
      f.status = "scanning";
      f.uploadedAt = new Date();
      return f.objectKey;
    });
    await careFiles.upload(key, EICAR, { contentType: "application/pdf" });
    await enqueueScan(w.tenantId, r.file.id, key);
    const real = careFiles.remove.bind(careFiles);
    const remove = vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      if (k === key) throw accessDenied();
      return real(k);
    });
    await onFileUploaded({
      version: 1,
      dedupeKey: `occ-${r.file.id}`,
      tenantId: w.tenantId,
      fileId: r.file.id,
      purpose: "document",
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: EICAR.length,
      occurredAt: new Date().toISOString(),
    });
    const row = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(FileRow, { id: r.file.id as never }),
    );
    expect(row.status).toBe("infected");
    expect(await careFiles.exists(key)).toBe(true);
    expect((await entries()).map((e) => [e.object_key, e.reason])).toEqual([[key, "quarantine"]]);
    remove.mockRestore();
    await sweepObjectCleanup(new Date(Date.now() + 60_000));
    expect(await careFiles.exists(key)).toBe(false);
    expect(await keysOf()).toEqual([]);
  });
});
