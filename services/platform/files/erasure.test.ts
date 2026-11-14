import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { careFiles } from "./bucket";
import { onTenantErasure } from "./erasure";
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
