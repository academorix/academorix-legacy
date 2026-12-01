import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { FileRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's files; RLS is
 * fail-closed.
 */
describe("files isolation", () => {
  let A: OpsWorld;
  let B: OpsWorld;
  let fileA: string;

  beforeAll(async () => {
    A = await opsWorld("fila");
    B = await opsWorld("filb");
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "document",
        name: "passport.pdf",
        mime: "application/pdf",
        sizeBytes: 1024,
      },
      { authData: A.guardian },
    );
    fileA = r.file.id;
  });

  it("get: B asking for A's file download is not_found", async () => {
    for (const who of [B.owner, B.frontDesk, B.guardian]) {
      await expect(files.downloadUrl({ fileId: fileA }, { authData: who })).rejects.toMatchObject({
        code: "not_found",
      });
    }
  });

  it("update: B completing A's upload is not_found", async () => {
    await expect(
      files.completeUpload({ idempotencyKey: idem(), fileId: fileA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) sees A's file, withTenant(B) sees none", async () => {
    const orm = await getOrm();
    const inA = await withTenant(orm, A.owner, (em) => em.find(FileRow, {}));
    expect(inA.map((f) => f.id as string)).toContain(fileA);
    const inB = await withTenant(orm, B.owner, (em) => em.find(FileRow, {}));
    expect(inB.map((f) => f.id as string)).not.toContain(fileA);
    expect(inB).toHaveLength(0);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM files`),
    );
    expect(Number(n[0]!.n)).toBe(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(FileRow, {})).rejects.toThrow(/tenant/);
  });

  it("tenant B cannot insert a file for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO files (id, tenant_id, purpose, name, mime, size_bytes, object_key, status, uploaded_by, created_at)
           VALUES (?, ?, 'document', 'stolen.pdf', 'application/pdf', 1, 'k', 'pending', ?, now())`,
          [
            fromPublicId("file", newPublicId("file")),
            fromPublicId("tenant", A.tenantId),
            fromPublicId("user", B.owner.userID),
          ],
        ),
      ),
    ).rejects.toThrow();
  });
});
