import { fromPublicId, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { documents, files, people, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../../../../platform/files/src/infra/buckets";
import { onFileUploaded } from "../../../../../../../platform/files/src/modules/files/actions/scan.action";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../../../../academorix/people/src/__tests__/testing";
import { onDocumentChanged } from "../../listeners/records.listener";
import * as events from "../../../../../../../platform/live/src/infra/topics";

/**
 * Spec: documents announces record-changed v1 after each committed write.
 * One test per resource key; PII does not leak into the message.
 */

async function registeredInSafety(W: TestWorld, athleteId: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const r = await safety.careContext({ athleteIds: [athleteId] }, { authData: W.owner });
    if (r.athletes.some((x) => x.id === athleteId)) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`athlete ${athleteId} never reached safety`);
}

export interface DocWorld {
  W: TestWorld;
  athleteId: string;
  documentId: string;
  guardian: AuthData;
  other: AuthData;
}

export async function docWorld(label: string): Promise<DocWorld> {
  const W = await buildTestWorld(label);
  const make = async () => {
    const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    const g = r.guardians[0]!.userId;
    await registeredInSafety(W, r.athlete.id);
    await W.claim(g);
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
      athleteId: r.athlete.id,
      documentId: d.id,
      guardian: W.guardianAuth(g, "Mona Nasser"),
    };
  };
  const a = await make();
  const b = await make();
  return { W, ...a, other: b.guardian };
}

let w: DocWorld;

/**
 * The notices for one record in this tenant. `encore test` delivers Pub/Sub asynchronously, so other
 * services' subscribers (from setup or earlier tests) announce on the same topic while a test runs;
 * counting every publish made these tests flaky. Each test still proves exactly one notice per write.
 */
function noticesFor(
  spy: { mock: { calls: ReadonlyArray<readonly [events.RecordChangedV1, ...unknown[]]> } },
  resource: string,
  id?: string,
): events.RecordChangedV1[] {
  return spy.mock.calls
    .map((c) => c[0])
    .filter(
      (m) =>
        m.tenantId === w.W.tenantId && m.resource === resource && (id === undefined || m.id === id),
    );
}

/**
 * A signature request's record scope is its athlete's node as safety holds it (`requestScope`).
 * People places an athlete on the BRANCH of its team (`branchScopeOf`), and its versioned snapshot
 * wins over the test's own `syncAthlete` (which carries no sourceSeq), so the node is the branch,
 * not the team. Read it the way the action does and pin that it is in the branch, never the root.
 */
async function athleteNode(): Promise<string> {
  const r = await safety.careContext({ athleteIds: [w.athleteId] }, { authData: w.W.owner });
  const node = r.athletes.find((x) => x.id === w.athleteId)?.scopePath ?? "";
  expect(node.startsWith(w.W.branch.path)).toBe(true);
  return node;
}

beforeAll(async () => {
  w = await docWorld("live");
});

describe("live publish", () => {
  it("rejectDocument publishes document update (through people.document-changed)", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const desk = { authData: w.W.frontDesk };
    const result = await documents.rejectDocument(
      {
        idempotencyKey: idem(),
        documentId: w.documentId,
        reason: "The photo is blurred or cut off",
      },
      desk,
    );
    expect(result.state).toBe("rejected");
    // encore test delivers Pub/Sub asynchronously: the real document-changed reaches `documents-records`
    // and announces by itself. Let it land here so it cannot leak into a later test's spy.
    await vi.waitFor(() => expect(noticesFor(spy, "document", w.documentId)).toHaveLength(1), {
      timeout: 5000,
    });
    spy.mockClear();
    // Simulate the document-changed event that people would publish
    await onDocumentChanged({
      version: 1,
      dedupeKey: `rejected:${w.documentId}`,
      tenantId: w.W.tenantId,
      scopePath: w.W.teams.u10.scopePath,
      documentId: w.documentId,
      state: "rejected",
      athleteId: w.athleteId,
      athleteName: "Another Kid",
      type: "passport",
      label: null,
      expiresOn: null,
      uploadedByName: "Hessa Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(noticesFor(spy, "document", w.documentId)).toHaveLength(1);
    const call = noticesFor(spy, "document", w.documentId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "document",
      id: w.documentId,
      op: "update",
    });
    // scopePath comes from the message
    expect(call.scopePath).toBeTruthy();
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Tariq");
    spy.mockRestore();
  });

  it("attachDocumentFile publishes document update", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "document",
        name: "passport.jpg",
        mime: "image/jpeg",
        sizeBytes: 5,
      },
      { authData: w.guardian },
    );
    const key = `${fromPublicId("tenant", w.W.tenantId)}/${fromPublicId("file", up.file.id)}`;
    await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/jpeg" });
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: up.file.id },
      { authData: w.guardian },
    );
    await onFileUploaded({
      version: 1,
      dedupeKey: "x",
      tenantId: w.W.tenantId,
      fileId: up.file.id,
      purpose: "document",
      ownerId: null,
      mime: "image/jpeg",
      sizeBytes: 5,
      occurredAt: new Date().toISOString(),
    });
    const result = await documents.attachDocumentFile(
      { idempotencyKey: idem(), documentId: w.documentId, fileId: up.file.id },
      { authData: w.guardian },
    );
    expect(result).toMatchObject({ state: "pending", rejection: null });
    expect(noticesFor(spy, "document", w.documentId)).toHaveLength(1);
    const call = noticesFor(spy, "document", w.documentId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "document",
      id: w.documentId,
      op: "update",
    });
    // scopePath comes from the stored document row
    expect(call.scopePath).toBeTruthy();
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Tariq");
    spy.mockRestore();
  });

  it("saveDocumentTemplate publishes template create", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const o = { authData: w.W.owner };
    const body =
      "I agree that {athlete} may take part in training and matches at {academy}, and I understand the risks of the sport.";
    const t = await documents.saveDocumentTemplate(
      {
        idempotencyKey: idem(),
        kind: "waiver",
        title: "Participation waiver",
        body,
        validForMonths: 12,
        requiredForRegistration: true,
      },
      o,
    );
    expect(t.version).toBe(1);
    expect(noticesFor(spy, "document_template", t.id)).toHaveLength(1);
    const call = noticesFor(spy, "document_template", t.id)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "document_template",
      id: t.id,
      op: "create",
    });
    expect(call.scopePath).toBe(w.W.rootPath);
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Tariq");
    spy.mockRestore();
  });

  it("sendForSignature publishes signature_request create", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const o = { authData: w.W.owner };
    const t = await documents.saveDocumentTemplate(
      {
        idempotencyKey: idem(),
        kind: "waiver",
        title: "Waiver for live test",
        body: "I agree that {athlete} may participate in all activities at {academy}. I understand the risks involved.",
        validForMonths: 12,
        requiredForRegistration: true,
      },
      o,
    );
    spy.mockClear(); // Clear the template create publish
    const sent = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: t.id, athleteIds: [w.athleteId] },
      o,
    );
    expect(sent.sent).toHaveLength(1);
    expect(noticesFor(spy, "signature_request", sent.sent[0]!.id)).toHaveLength(1);
    const call = noticesFor(spy, "signature_request", sent.sent[0]!.id)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "signature_request",
      id: sent.sent[0]!.id,
      op: "create",
    });
    expect(call.scopePath).toBe(await athleteNode());
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Tariq");
    spy.mockRestore();
  });

  it("signDocument publishes signature_request update", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const o = { authData: w.W.owner };
    const t = await documents.saveDocumentTemplate(
      {
        idempotencyKey: idem(),
        kind: "waiver",
        title: "Waiver for signing test",
        body: "I agree that {athlete} may participate in all activities at {academy}. I understand the risks involved.",
        validForMonths: 12,
        requiredForRegistration: true,
      },
      o,
    );
    const sent = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: t.id, athleteIds: [w.athleteId] },
      o,
    );
    spy.mockClear();
    const reqId = sent.sent[0]!.id;
    const g = { authData: w.guardian };
    const svg = "M10 10 L20 20 L30 15 L40 30 L50 20";
    const signed = await documents.signDocument(
      {
        idempotencyKey: idem(),
        requestId: reqId,
        typedName: "Mona Nasser",
        drawnSvgPath: svg,
        agreed: true,
        deviceHint: "iOS 26",
      },
      g,
    );
    expect(signed.status).toBe("signed");
    expect(noticesFor(spy, "signature_request", reqId)).toHaveLength(1);
    const call = noticesFor(spy, "signature_request", reqId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "signature_request",
      id: reqId,
      op: "update",
    });
    expect(call.scopePath).toBe(await athleteNode());
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Tariq");
    spy.mockRestore();
  });

  it("declineSignature publishes signature_request update", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const o = { authData: w.W.owner };
    const t = await documents.saveDocumentTemplate(
      {
        idempotencyKey: idem(),
        kind: "waiver",
        title: "Waiver for decline test",
        body: "I agree that {athlete} may participate in all activities at {academy}. I understand the risks involved.",
        validForMonths: 12,
        requiredForRegistration: true,
      },
      o,
    );
    const sent = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: t.id, athleteIds: [w.athleteId] },
      o,
    );
    spy.mockClear();
    const reqId = sent.sent[0]!.id;
    const g = { authData: w.guardian };
    const declined = await documents.declineSignature(
      {
        idempotencyKey: idem(),
        requestId: reqId,
        reason: "I need more information before signing",
      },
      g,
    );
    expect(declined.status).toBe("declined");
    expect(noticesFor(spy, "signature_request", reqId)).toHaveLength(1);
    const call = noticesFor(spy, "signature_request", reqId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "signature_request",
      id: reqId,
      op: "update",
    });
    expect(call.scopePath).toBe(await athleteNode());
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Tariq");
    spy.mockRestore();
  });

  it("cancelSignatureRequest publishes signature_request archive", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const o = { authData: w.W.owner };
    const t = await documents.saveDocumentTemplate(
      {
        idempotencyKey: idem(),
        kind: "waiver",
        title: "Waiver for cancel test",
        body: "I agree that {athlete} may participate in all activities at {academy}. I understand the risks involved.",
        validForMonths: 12,
        requiredForRegistration: true,
      },
      o,
    );
    const sent = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: t.id, athleteIds: [w.athleteId] },
      o,
    );
    spy.mockClear();
    const reqId = sent.sent[0]!.id;
    const cancelled = await documents.cancelSignatureRequest(
      { idempotencyKey: idem(), requestId: reqId },
      o,
    );
    expect(cancelled.status).toBe("cancelled");
    expect(noticesFor(spy, "signature_request", reqId)).toHaveLength(1);
    const call = noticesFor(spy, "signature_request", reqId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "signature_request",
      id: reqId,
      op: "archive",
    });
    expect(call.scopePath).toBe(await athleteNode());
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Tariq");
    spy.mockRestore();
  });

  it("onDocumentChanged publishes document create/update", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const newDocId = newPublicId("document");
    // Create
    await onDocumentChanged({
      version: 1,
      dedupeKey: `new:${newDocId}`,
      tenantId: w.W.tenantId,
      scopePath: w.W.teams.u10.scopePath,
      documentId: newDocId,
      state: "pending",
      athleteId: w.athleteId,
      athleteName: "Another Kid",
      type: "passport",
      label: null,
      expiresOn: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
      uploadedByName: "Hessa Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(noticesFor(spy, "document", newDocId)).toHaveLength(1);
    let call = noticesFor(spy, "document", newDocId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "document",
      id: newDocId,
      op: "create",
    });
    expect(call.scopePath).toBe(w.W.teams.u10.scopePath);
    spy.mockClear();
    // Update
    await onDocumentChanged({
      version: 1,
      dedupeKey: `upd:${newDocId}`,
      tenantId: w.W.tenantId,
      scopePath: w.W.teams.u10.scopePath,
      documentId: newDocId,
      state: "verified",
      athleteId: w.athleteId,
      athleteName: "Another Kid",
      type: "passport",
      label: null,
      expiresOn: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
      uploadedByName: "Hessa Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(noticesFor(spy, "document", newDocId)).toHaveLength(1);
    call = noticesFor(spy, "document", newDocId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "document",
      id: newDocId,
      op: "update",
    });
    expect(call.scopePath).toBe(w.W.teams.u10.scopePath);
    spy.mockClear();
    // Delete
    await onDocumentChanged({
      version: 1,
      dedupeKey: `del:${newDocId}`,
      tenantId: w.W.tenantId,
      scopePath: w.W.teams.u10.scopePath,
      documentId: newDocId,
      state: "deleted",
      athleteId: w.athleteId,
      athleteName: "Another Kid",
      type: "passport",
      label: null,
      expiresOn: null,
      uploadedByName: "Hessa Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(noticesFor(spy, "document", newDocId)).toHaveLength(1);
    call = noticesFor(spy, "document", newDocId)[0]!;
    expect(call).toMatchObject({
      version: 1,
      tenantId: w.W.tenantId,
      resource: "document",
      id: newDocId,
      op: "delete",
    });
    expect(call.scopePath).toBe(w.W.teams.u10.scopePath);
    const json = JSON.stringify(spy.mock.calls);
    expect(json).not.toContain("Mona");
    expect(json).not.toContain("Nasser");
    expect(json).not.toContain("Another");
    spy.mockRestore();
  });

  it("permission denied publishes nothing", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const result = await documents
      .saveDocumentTemplate(
        {
          idempotencyKey: idem(),
          kind: "waiver",
          title: "X form",
          body: "x".repeat(50),
          validForMonths: null,
          requiredForRegistration: false,
        },
        { authData: w.guardian },
      )
      .catch((e) => e);
    expect((result as { code?: string }).code ?? String(result)).toContain("permission_denied");
    expect(noticesFor(spy, "document_template")).toEqual([]);
    spy.mockRestore();
  });
});
