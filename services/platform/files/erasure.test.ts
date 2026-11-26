import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { careFiles } from "./bucket";
import { ErasureStorageIncomplete, onTenantErasure } from "./erasure";
import { getOrm } from "./orm";

/*
 * files' tenant-erasure handler: `due` removes the academy's objects (a missing key is ignored),
 * including AWS Batch video job outputs that have no row, and hard-deletes the academy's rows (and
 * only them); `requested` / `cancelled` change
 * nothing; a redelivery is a no-op.
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

const seed = (tenantId: string) => {
  const uuid = fromPublicId("tenant", tenantId);
  const fileId = fromPublicId("file", newPublicId("file"));
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO files (id, tenant_id, purpose, name, mime, size_bytes, object_key, status, uploaded_by, created_at)
       VALUES (?::uuid, ?::uuid, 'document', 'scan.pdf', 'application/pdf', 10, ?, 'clean', ?::uuid, now())
       ON CONFLICT DO NOTHING`,
      [fileId, uuid, `${uuid}/${fileId}`, fromPublicId("user", newPublicId("user"))],
    );
    await em.execute(
      `INSERT INTO scan_queue (object_key, tenant_id, file_id, queued_at)
       VALUES (?, ?::uuid, ?::uuid, now()) ON CONFLICT DO NOTHING`,
      [`${uuid}/${fileId}`, uuid, fileId],
    );
  });
};

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM files`);
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("files tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toBe(1);
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    // Video job outputs (no files row): a result and a stray object under each academy's prefix.
    const jobKey = (t: string, name: string) =>
      `${fromPublicId("tenant", t)}/video-jobs/${fromPublicId("videoJob", newPublicId("videoJob"))}/${name}`;
    const aKeys = [jobKey(A, "result.json"), jobKey(A, "clip-01.mp4")];
    const bKey = jobKey(B, "result.json");
    for (const k of [...aKeys, bKey]) await careFiles.upload(k, Buffer.from("{}"));
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    for (const k of aKeys) expect([k, await careFiles.exists(k)]).toEqual([k, false]);
    expect(await careFiles.exists(bKey)).toBe(true);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    expect(await count(B)).toBe(1);
    await careFiles.remove(bKey);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const statuses = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) =>
    (await em.execute<{ status: string }[]>(`SELECT status FROM files`)).map((r) => r.status),
  );

describe("files tenant erasure keeps storage out of transactions (ACA-1700)", () => {
  it("a delete that keeps failing keeps the rows (removing) and the redelivery finishes", async () => {
    const C = newPublicId("tenant");
    await seed(C);
    const uuid = fromPublicId("tenant", C);
    const remove = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (key: string) => {
      if (key.startsWith(uuid)) throw new Error("bucket unavailable");
      return remove(key);
    });
    await expect(onTenantErasure(msg(C, "due"))).rejects.toBeInstanceOf(ErasureStorageIncomplete);
    // No row dropped while its object may still be in the bucket; none is served meanwhile.
    expect(await statuses(C)).toEqual(["removing"]);
    vi.restoreAllMocks();
    await onTenantErasure(msg(C, "due"));
    expect(await count(C)).toBe(0);
  });

  it("the rows are committed as removing before the bucket is called", async () => {
    const D = newPublicId("tenant");
    await seed(D);
    const uuid = fromPublicId("tenant", D);
    const seen: string[][] = [];
    const remove = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (key: string) => {
      if (key.startsWith(uuid)) seen.push(await statuses(D));
      return remove(key);
    });
    await onTenantErasure(msg(D, "due"));
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) expect(s).toEqual(["removing"]);
    expect(await count(D)).toBe(0);
  });
});
