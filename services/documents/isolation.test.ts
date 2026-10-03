import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { documents } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import type { AuthData } from "../lib/auth-data";
import { buildWorld, draft, type TestWorld } from "../people/testing";
import { getOrm } from "./orm";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's documents
 * and signatures; RLS is fail-closed.
 */
describe("documents isolation", () => {
  let worldA: TestWorld;
  let worldB: TestWorld;
  let ownerA: AuthData;
  let ownerB: AuthData;
  let documentIdA: string;
  let signatureRequestIdA: string;

  beforeAll(async () => {
    // Create world A
    worldA = await buildWorld("da");
    ownerA = worldA.owner;

    // Create world B
    worldB = await buildWorld("db");
    ownerB = worldB.owner;

    // Create an athlete with documents in world A
    const athleteResult = await people.createAthlete(
      draft(worldA.teams.u10.id) as never,
      { authData: worldA.frontDesk }
    );

    documentIdA = athleteResult.documents[0]!.id;

    // Sync athlete to safety and documents
    await safety.syncAthlete(
      {
        athleteId: athleteResult.athlete.id,
        scopePath: worldA.teams.u10.scopePath,
        firstName: athleteResult.athlete.firstName,
        lastName: athleteResult.athlete.lastName,
        dateOfBirth: "2017-03-02",
        guardians: [{
          userId: athleteResult.guardians[0]!.userId,
          name: "Guardian A",
          isPrimary: true
        }],
        teams: [{
          teamId: worldA.teams.u10.id,
          teamName: "U10",
          teamPath: worldA.teams.u10.scopePath
        }],
      },
      { authData: ownerA }
    );

    // Trigger document sync (normally via event)
    await onDocumentChanged({
      version: 1,
      dedupeKey: `t:${documentIdA}`,
      tenantId: worldA.tenantId,
      scopePath: worldA.teams.u10.scopePath,
      documentId: documentIdA,
      state: "pending",
      athleteId: athleteResult.athlete.id,
      type: "passport",
      number: "•••• 1234",
      issueDate: "2020-01-01",
      expiryDate: "2030-01-01",
      uploaderId: worldA.frontDesk.userID,
      verifierId: null,
      verifierName: null,
      rejectedReason: null,
      firstName: athleteResult.athlete.firstName,
      lastName: athleteResult.athlete.lastName,
    });

    // Create a signature request for world A
    const signatureRequest = await documents.createSignatureRequest({
      idempotencyKey: idem(),
      documentId: documentIdA,
      signers: [{
        userId: athleteResult.guardians[0]!.userId,
        name: "Guardian A",
        email: "guardian.a@example.com",
        role: "guardian",
      }],
      message: "Please sign",
      deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }, { authData: ownerA });

    signatureRequestIdA = signatureRequest.id;
  });

  it("list: B's staff see none of A's documents", async () => {
    const docsB = await documents.listDocuments({
      athleteId: null,
      state: null,
      type: null,
    }, { authData: ownerB });

    expect(docsB.documents.map(d => d.id)).not.toContain(documentIdA);
    expect(docsB.documents).toHaveLength(0);
  });

  it("get: B reading A's document is not_found", async () => {
    await expect(
      documents.getDocument({ id: documentIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("list: B's staff see none of A's signature requests", async () => {
    const requestsB = await documents.listSignatureRequests({
      athleteId: null,
      state: null,
    }, { authData: ownerB });

    expect(requestsB.requests.map(r => r.id)).not.toContain(signatureRequestIdA);
    expect(requestsB.requests).toHaveLength(0);
  });

  it("get: B reading A's signature request is not_found", async () => {
    await expect(
      documents.getSignatureRequest({ id: signatureRequestIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("sign: B signing A's signature request is not_found", async () => {
    await expect(
      documents.signDocument({
        idempotencyKey: idem(),
        requestId: signatureRequestIdA,
        signerId: worldB.owner.userID,
        typedName: "Fake Signer",
        signaturePath: null,
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("reject: B rejecting A's document is not_found", async () => {
    await expect(
      documents.rejectDocument({
        idempotencyKey: idem(),
        id: documentIdA,
        reason: "Invalid",
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's documents, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(worldA.tenantId, async () => {
      const docsA = await orm.em.findAll("DocRow", {});
      expect(docsA.length).toBeGreaterThan(0);
      expect(docsA.map(d => d.documentId)).toContain(documentIdA);
    });

    await withTenant(worldB.tenantId, async () => {
      const docsB = await orm.em.findAll("DocRow", {});
      expect(docsB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert a document for tenant A's athlete", async () => {
    await withTenant(worldB.tenantId, async () => {
      const orm = await getOrm();
      const doc = orm.em.create("DocRow", {
        documentId: documentIdA,
        tenantId: worldA.tenantId, // Wrong tenant
        scopeId: worldA.teams.u10.scopeId,
        scopePath: worldA.teams.u10.scopePath,
        athleteId: newPublicId("athlete"),
        type: "passport",
        state: "pending",
        firstName: "Test",
        lastName: "Athlete",
        number: "•••• 9999",
        issueDate: "2020-01-01",
        expiryDate: "2030-01-01",
        uploaderId: worldB.owner.userID,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
