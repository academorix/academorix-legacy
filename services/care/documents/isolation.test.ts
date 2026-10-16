import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { documents, people, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { buildTestWorld, draft, type TestWorld } from "../../academy/people/testing";
import { onDocumentChanged } from "./api";
import { DocRow, RequestRow, SignatureRow, TemplateRow } from "./entities";
import { getOrm } from "./orm";

/**
 * Spec 052: athlete-registered carries no guardian until the invite is claimed, and safety
 * replaces an athlete's guardians with it. Let it land before the claim, or a late delivery
 * would drop the claimed guardian from safety.
 */
async function registeredInSafety(W: TestWorld, athleteId: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const r = await safety.careContext({ athleteIds: [athleteId] }, { authData: W.owner });
    if (r.athletes.some((x) => x.id === athleteId)) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`athlete ${athleteId} never reached safety`);
}

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's documents,
 * templates and signatures; RLS is fail-closed.
 */

interface Side {
  W: TestWorld;
  athleteId: string;
  documentId: string;
  guardian: AuthData;
}

/** A people world with one athlete (+ guardian + passport record) mirrored into safety + documents. */
async function side(label: string): Promise<Side> {
  const W = await buildTestWorld(label);
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  const g = r.guardians[0]!.userId;
  await registeredInSafety(W, r.athlete.id);
  await W.claim(g); // spec 052: the guardian's link is active once claimed
  await safety.syncAthlete(
    {
      athleteId: r.athlete.id,
      scopePath: W.teams.u10.scopePath,
      firstName: r.athlete.firstName,
      lastName: r.athlete.lastName,
      dateOfBirth: "2017-03-02",
      guardians: [{ userId: g, name: "Mona Nasser", isPrimary: true }],
      teams: [{ teamId: W.teams.u10.id, teamName: "U10 Boys", teamPath: W.teams.u10.scopePath }],
    },
    { authData: W.owner },
  );
  const d = r.documents[0]!;
  await onDocumentChanged({
    version: 1,
    dedupeKey: `t:${d.id}`,
    tenantId: W.tenantId,
    scopePath: W.teams.u10.scopePath,
    documentId: d.id,
    state: "pending",
    athleteId: r.athlete.id,
    athleteName: `${r.athlete.firstName} ${r.athlete.lastName}`,
    type: d.type,
    label: null,
    expiresOn: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
    uploadedByName: "Hessa Desk",
    uploadedAt: new Date().toISOString(),
    occurredAt: new Date().toISOString(),
    details: {
      issuedOn: "2026-01-10",
      uploadedBy: W.frontDesk.userID,
      verifiedBy: null,
      verifiedByName: null,
      verifiedAt: null,
      numberMasked: "•••• 5678",
    },
  });
  return {
    W,
    athleteId: r.athlete.id,
    documentId: d.id,
    guardian: W.guardianAuth(g, "Mona Nasser"),
  };
}

describe("documents isolation", () => {
  let A: Side;
  let B: Side;
  let templateA: string;
  let requestA: string;

  beforeAll(async () => {
    A = await side("da");
    B = await side("db");
    const t = await documents.saveDocumentTemplate(
      {
        idempotencyKey: idem(),
        kind: "waiver",
        title: "Participation waiver",
        body: "I agree that {athlete} may take part in training at {academy}.",
        validForMonths: 12,
        requiredForRegistration: true,
      },
      { authData: A.W.owner },
    );
    templateA = t.id;
    const sent = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: templateA, athleteIds: [A.athleteId] },
      { authData: A.W.owner },
    );
    requestA = sent.sent[0]!.id;
    await documents.signDocument(
      {
        idempotencyKey: idem(),
        requestId: requestA,
        typedName: "Mona Nasser",
        drawnSvgPath: "M10 10 L20 20 L30 15 L40 30 L50 20",
        agreed: true,
      },
      { authData: A.guardian },
    );
  });

  it("list: B's staff see none of A's documents, templates or signature requests", async () => {
    const q = await documents.documentQueue({}, { authData: B.W.owner });
    expect(q.rows.map((r) => r.id)).not.toContain(A.documentId);
    expect(q.rows.map((r) => r.id)).toContain(B.documentId);
    const t = await documents.documentTemplates({}, { authData: B.W.owner });
    expect(JSON.stringify(t)).not.toContain(templateA);
    const reqs = await documents.signatureRequests({}, { authData: B.W.owner });
    expect(reqs.requests.map((r) => r.id)).not.toContain(requestA);
    const mine = await documents.myDocuments({ authData: B.guardian });
    expect(JSON.stringify(mine)).not.toContain(A.documentId);
  });

  it("get: B reading A's signature request is not_found", async () => {
    await expect(
      documents.signatureRequest({ id: requestA }, { authData: B.W.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      documents.signatureRequest({ id: requestA }, { authData: B.guardian }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("get: B reading A's signed PDF is not_found; A's own guardian gets the file", async () => {
    await expect(
      documents.signedFormPdf({ id: requestA }, { authData: B.W.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      documents.signedFormPdf({ id: requestA }, { authData: B.guardian }),
    ).rejects.toMatchObject({ code: "not_found" });
    const own = await documents.signedFormPdf({ id: requestA }, { authData: A.guardian });
    expect(Buffer.from(own.content, "base64").subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("update: B rejecting A's document is not_found", async () => {
    await expect(
      documents.rejectDocument(
        {
          idempotencyKey: idem(),
          documentId: A.documentId,
          reason: "The photo is blurred or cut off",
        },
        { authData: B.W.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("sign / cancel: B acting on A's signature request is not_found", async () => {
    await expect(
      documents.signDocument(
        {
          idempotencyKey: idem(),
          requestId: requestA,
          typedName: "Mona Nasser",
          drawnSvgPath: "M10 10 L20 20 L30 15 L40 30 L50 20",
          agreed: true,
        },
        { authData: B.guardian },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      documents.cancelSignatureRequest(
        { idempotencyKey: idem(), requestId: requestA },
        { authData: B.W.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) sees A's rows, withTenant(B) sees only B's", async () => {
    const orm = await getOrm();
    const inA = await withTenant(orm, A.W.owner, async (em) => ({
      docs: (await em.find(DocRow, {})).map((d) => d.id as string),
      templates: await em.count(TemplateRow, {}),
      requests: (await em.find(RequestRow, {})).map((r) => r.id as string),
      signatures: await em.count(SignatureRow, {}),
    }));
    expect(inA.docs).toContain(A.documentId);
    expect(inA.docs).not.toContain(B.documentId);
    expect(inA.templates).toBeGreaterThan(0);
    expect(inA.requests).toContain(requestA);
    expect(inA.signatures).toBeGreaterThan(0);
    const inB = await withTenant(orm, B.W.owner, async (em) => ({
      docs: (await em.find(DocRow, {})).map((d) => d.id as string),
      templates: await em.count(TemplateRow, {}),
      requests: await em.count(RequestRow, {}),
      signatures: await em.count(SignatureRow, {}),
    }));
    expect(inB.docs).toEqual([B.documentId]);
    expect(inB).toMatchObject({ templates: 0, requests: 0, signatures: 0 });
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT (SELECT COUNT(*) FROM doc_records) + (SELECT COUNT(*) FROM templates)
              + (SELECT COUNT(*) FROM signature_requests) + (SELECT COUNT(*) FROM signatures) AS n`,
      ),
    );
    expect(Number(n[0]!.n)).toBe(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(DocRow, {})).rejects.toThrow(/tenant/);
  });

  it("tenant B cannot insert a template for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.W.owner, (em) =>
        em.execute(
          `INSERT INTO templates (id, tenant_id, kind, status, current_version, updated_by, updated_by_name, updated_at)
           VALUES (?, ?, 'waiver', 'active', 1, ?, 'x', now())`,
          [
            fromPublicId("documentTemplate", newPublicId("documentTemplate")),
            fromPublicId("tenant", A.W.tenantId),
            fromPublicId("user", B.W.owner.userID),
          ],
        ),
      ),
    ).rejects.toThrow();
  });
});
