import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { variantKey } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { purgeExpiredExports } from "../actions/exports.action";
import { getOrm } from "../../../database/orm";

/*
 * The hourly export purge (C-12 step 1): an object that is already gone counts as removed; any
 * other bucket error leaves the file row and the `export_expiry` entry for the next sweep, which
 * with a working bucket removes the object, its variant, the row and the entry.
 */
let orm: MikroORM;
const T = newPublicId("tenant");

const seedExport = async () => {
  const uuid = fromPublicId("tenant", T);
  const fileId = fromPublicId("file", newPublicId("file"));
  const key = `${uuid}/${fileId}`;
  await careFiles.upload(key, Buffer.from("iban,sentinel"));
  await careFiles.upload(variantKey(key, "256"), Buffer.from("v"));
  await withTenant(orm, { tenantID: T }, (em) =>
    em.execute(
      `INSERT INTO files (id, tenant_id, purpose, name, mime, size_bytes, object_key, status, uploaded_by, variants, created_at)
       VALUES (?::uuid, ?::uuid, 'export', 'bank.csv', 'text/csv', 13, ?, 'clean', ?::uuid, ARRAY['256'], now())`,
      [fileId, uuid, key, fromPublicId("user", newPublicId("user"))],
    ),
  );
  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO export_expiry (object_key, tenant_id, file_id, expires_at)
       VALUES (?, ?::uuid, ?::uuid, now() - interval '1 hour')`,
      [key, uuid, fileId],
    ),
  );
  return key;
};

const state = async (key: string) => ({
  row: await withTenant(orm, { tenantID: T }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM files WHERE object_key = ?`,
      [key],
    );
    return r!.n;
  }),
  expiry: await withGlobal(orm, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM export_expiry WHERE object_key = ?`,
      [key],
    );
    return r!.n;
  }),
  object: await careFiles.exists(key),
  variant: await careFiles.exists(variantKey(key, "256")),
});

beforeAll(async () => {
  orm = await getOrm();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("export purge", () => {
  it("a failing bucket keeps the row and the expiry entry; the next sweep removes all three", async () => {
    const key = await seedExport();
    const real = careFiles.remove.bind(careFiles);
    const remove = vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      if (k === key) throw new Error("bucket unavailable sentinel-bucket-0a1b2c-never-printed");
      return real(k);
    });
    await purgeExpiredExports();
    expect(await state(key)).toEqual({ row: 1, expiry: 1, object: true, variant: false });
    remove.mockRestore();
    expect((await purgeExpiredExports()).removed).toBeGreaterThanOrEqual(1);
    expect(await state(key)).toEqual({ row: 0, expiry: 0, object: false, variant: false });
  });

  it("a failing variant removal also keeps the file for the next sweep", async () => {
    const key = await seedExport();
    const real = careFiles.remove.bind(careFiles);
    const remove = vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      if (k === variantKey(key, "256")) throw new Error("bucket unavailable");
      return real(k);
    });
    await purgeExpiredExports();
    expect(await state(key)).toMatchObject({ row: 1, expiry: 1 });
    remove.mockRestore();
    await purgeExpiredExports();
    expect(await state(key)).toEqual({ row: 0, expiry: 0, object: false, variant: false });
  });

  it("an object already gone counts as removed", async () => {
    const key = await seedExport();
    const real = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      await real(k);
      throw Object.assign(new Error("no such object"), { name: "ObjectNotFound" });
    });
    await purgeExpiredExports();
    expect(await state(key)).toEqual({ row: 0, expiry: 0, object: false, variant: false });
  });
});
