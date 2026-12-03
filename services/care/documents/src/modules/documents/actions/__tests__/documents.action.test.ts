import { fromPublicId, withTenant } from "@academorix/db";
import { encodeDocumentOpenNote } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { documents, files, people, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { careFiles } from "../../../../../../../platform/files/src/infra/buckets";
import { onFileUploaded } from "../../../../../../../platform/files/src/modules/files/actions/scan.action";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../../../../academorix/people/src/__tests__/testing";
import { onDocumentChanged } from "../../listeners/records.listener";
import { forgetIdempotency, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../../infra/cache";
import { DocRow, SignatureRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";

/* Ported from the retired fixture adapter's documents tests, over people's real records. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

export interface DocWorld {
  W: TestWorld;
  athleteId: string;
  documentId: string;
  guardian: AuthData;
  other: AuthData;
}

/** A people world with one athlete (+ guardian + passport record) mirrored into safety + documents. */
export async function docWorld(label: string): Promise<DocWorld> {
  const W = await buildTestWorld(label);
  const make = async () => {
    const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    const g = r.guardians[0]!.userId;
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
    // people.document-changed, as the subscription would deliver it.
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
beforeAll(async () => {
  w = await docWorld("doc");
});

describe("review queue", () => {
  it("staff see the queue; reject goes through people and back to the family", async () => {
    const desk = { authData: w.W.frontDesk };
    const q = await documents.documentQueue({}, desk);
    expect(q.rows.map((r) => r.id)).toContain(w.documentId);
    expect(q.counts.expiring).toBeGreaterThanOrEqual(1);
    // The record details travel on people.document-changed; the number arrives masked.
    expect(q.rows.find((r) => r.id === w.documentId)).toMatchObject({
      issuedOn: "2026-01-10",
      uploadedBy: w.W.frontDesk.userID,
      numberMasked: "•••• 5678",
      verifiedBy: null,
      canEdit: true,
    });
    expect(await code(documents.documentQueue({}, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    expect(
      await code(
        documents.rejectDocument(
          { idempotencyKey: idem(), documentId: w.documentId, reason: "x" },
          desk,
        ),
      ),
    ).toBe("invalid_argument");
    const r = await documents.rejectDocument(
      {
        idempotencyKey: idem(),
        documentId: w.documentId,
        reason: "The photo is blurred or cut off",
      },
      desk,
    );
    expect(r.state).toBe("rejected");
    expect(r.rejectedByName).toBe("Hessa Desk");
    const mine = await documents.myDocuments({ authData: w.guardian });
    expect(mine.children[0]!.documents[0]!.state).toBe("rejected");
    expect(mine.actionCount).toBeGreaterThanOrEqual(1);
  });

  it("a new file from the guardian puts the record back in the queue; another family can't", async () => {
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
    expect(
      await code(
        documents.attachDocumentFile(
          { idempotencyKey: idem(), documentId: w.documentId, fileId: up.file.id },
          { authData: w.other },
        ),
      ),
    ).toBe("not_found");
    const d = await documents.attachDocumentFile(
      { idempotencyKey: idem(), documentId: w.documentId, fileId: up.file.id },
      { authData: w.guardian },
    );
    expect(d).toMatchObject({ state: "pending", rejection: null });
    expect(d.file?.url).toBeNull();
  });

  it("only a document upload can be attached: a safety record is refused", async () => {
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "pickup_photo",
        name: "grandpa.jpg",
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
      dedupeKey: "x-safety",
      tenantId: w.W.tenantId,
      fileId: up.file.id,
      purpose: "pickup_photo",
      ownerId: null,
      mime: "image/jpeg",
      sizeBytes: 5,
      occurredAt: new Date().toISOString(),
    });
    const e = await documents
      .attachDocumentFile(
        { idempotencyKey: idem(), documentId: w.documentId, fileId: up.file.id },
        { authData: w.guardian },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "invalid_argument" });
    expect(
      (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields,
    ).toContainEqual({ field: "code", message: "files_file_was_uploaded_for_something_else" });
  });

  it("expiry reminders go once per threshold", async () => {
    // people's own document-changed events reach this service through its subscription some time
    // after the world is built, and a changed expiry resets a document's reminders (api.ts). Wait
    // until those deliveries have landed (three reads a second apart agree), so the reminder
    // runs below are not raced by a late sync.
    const expiries = async () =>
      JSON.stringify(
        (await withTenant(await getOrm(), w.W.owner, (em) => em.find(DocRow, {})))
          .map((x) => [x.id, x.expiresOn])
          .sort(),
      );
    let prev = "";
    for (let i = 0, same = 0; i < 30 && same < 2; i++) {
      const now = await expiries();
      same = now === prev ? same + 1 : 0;
      prev = now;
      await new Promise((r) => setTimeout(r, 1000));
    }
    const first = await documents.runExpiryReminders(
      { idempotencyKey: idem() },
      { authData: w.W.frontDesk },
    );
    expect(first.documents).toBeGreaterThanOrEqual(1);
    const again = await documents.runExpiryReminders(
      { idempotencyKey: idem() },
      { authData: w.W.frontDesk },
    );
    expect(again.documents).toBe(0);
    // (w's own record now carries people's real expiry — people's document-changed was delivered.)
    const all = await withTenant(await getOrm(), w.W.owner, (em) => em.find(DocRow, {}));
    // Each reminded document records exactly one threshold. Which one depends on its expiry: the
    // record synced from people carries people's own expiry, which can fall in another window
    // than the 14-day one, so the test counts thresholds, not the 14-day one only.
    const reminded = all.filter((x) => x.remindersSent.length > 0);
    expect(reminded).toHaveLength(first.documents);
    for (const x of reminded) expect(x.remindersSent).toHaveLength(1);
  });

  it("archived records leave the queue; deleted ones are gone (people.document-changed)", async () => {
    const msg = (state: "archived" | "deleted") => ({
      version: 1 as const,
      dedupeKey: `${state}:${w.documentId}`,
      tenantId: w.W.tenantId,
      scopePath: w.W.teams.u10.scopePath,
      documentId: w.documentId,
      state,
      athleteId: w.athleteId,
      athleteName: "Verified Kid",
      type: "passport",
      label: null,
      expiresOn: null,
      uploadedByName: "Hessa Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    const ids = async () =>
      (await documents.documentQueue({}, { authData: w.W.frontDesk })).rows.map((r) => r.id);
    expect(await ids()).toContain(w.documentId);
    await onDocumentChanged(msg("archived"));
    expect(await ids()).not.toContain(w.documentId);
    await onDocumentChanged(msg("deleted"));
    expect(await ids()).not.toContain(w.documentId);
    const all = await withTenant(await getOrm(), w.W.owner, (em) =>
      em.find(DocRow, { id: w.documentId as never }),
    );
    expect(all).toHaveLength(0);
  });

  it("verification happens in people (M2); a verified record can't then be rejected here", async () => {
    await people.verifyDocument(
      { idempotencyKey: idem(), documentId: w.documentId },
      { authData: w.W.frontDesk },
    );
    // people.document-changed, as the subscription would deliver it.
    await onDocumentChanged({
      version: 1,
      dedupeKey: `verified:${w.documentId}`,
      tenantId: w.W.tenantId,
      scopePath: w.W.teams.u10.scopePath,
      documentId: w.documentId,
      state: "verified",
      athleteId: w.athleteId,
      athleteName: "Verified Kid",
      type: "passport",
      label: null,
      expiresOn: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
      uploadedByName: "Hessa Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
      details: {
        issuedOn: "2026-01-10",
        uploadedBy: w.W.frontDesk.userID,
        verifiedBy: w.W.frontDesk.userID,
        verifiedByName: "Hessa Desk",
        verifiedAt: new Date().toISOString(),
        numberMasked: "•••• 5678",
      },
    });
    expect(
      await code(
        documents.rejectDocument(
          { idempotencyKey: idem(), documentId: w.documentId, reason: "Changed my mind" },
          { authData: w.W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("templates + e-signature", () => {
  const body =
    "I agree that {athlete} may take part in training and matches at {academy}, and I understand the risks of the sport.";

  it("versions the text; a signature binds to the exact version and is immutable", async () => {
    const o = { authData: w.W.owner };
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
    const sent = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: t.id, athleteIds: [w.athleteId] },
      o,
    );
    expect(sent.sent).toHaveLength(1);
    const again = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: t.id, athleteIds: [w.athleteId] },
      o,
    );
    expect(again.skipped[0]?.reason).toBe("Already waiting for a signature");
    const t2 = await documents.saveDocumentTemplate(
      {
        idempotencyKey: idem(),
        templateId: t.id,
        kind: "waiver",
        title: "Participation waiver",
        body: `${body} Updated.`,
        validForMonths: 12,
        requiredForRegistration: true,
      },
      o,
    );
    expect(t2.version).toBe(2);
    const history = await documents.documentTemplateVersions({ id: t.id }, o);
    expect(history.versions.map((v) => [v.version, v.sent])).toEqual([
      [2, 0],
      [1, 1],
    ]);
    expect(history.versions[1]!.body).toBe(body);
    expect(
      await code(documents.documentTemplateVersions({ id: t.id }, { authData: w.guardian })),
    ).toBe("permission_denied");

    const reqId = sent.sent[0]!.id;
    const g = { authData: w.guardian };
    const doc = await documents.signatureRequest({ id: reqId }, g);
    expect(doc.templateVersion).toBe(1);
    expect(doc.text).not.toContain("Updated.");
    expect(doc.documentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await code(documents.signatureRequest({ id: reqId }, { authData: w.other }))).toBe(
      "not_found",
    );
    const svg = "M10 10 L20 20 L30 15 L40 30 L50 20";
    expect(
      await code(
        documents.signDocument(
          {
            idempotencyKey: idem(),
            requestId: reqId,
            typedName: "Someone Else",
            drawnSvgPath: svg,
            agreed: true,
          },
          g,
        ),
      ),
    ).toBe("invalid_argument");
    const signReq = {
      idempotencyKey: idem(),
      requestId: reqId,
      typedName: "Mona Nasser",
      drawnSvgPath: svg,
      agreed: true,
      deviceHint: "iOS 26",
    };
    const signed = await documents.signDocument(signReq, g);
    expect(signed.status).toBe("signed");
    // A retry with the same key replays the signature even when the cache lost the entry.
    await forgetIdempotency(idempotencyStore, {
      tenant: g.authData.tenantID!,
      actor: idempotencyActor(g.authData),
      op: "signDocument",
      key: signReq.idempotencyKey,
    });
    const replay = await documents.signDocument(signReq, g);
    expect(replay.signature?.signedAt).toBe(signed.signature?.signedAt);
    expect(signed.signature?.documentHash).toBe(doc.documentHash);
    expect(signed.validUntil).toBeTruthy();
    expect(
      await code(
        documents.signDocument(
          {
            idempotencyKey: idem(),
            requestId: reqId,
            typedName: "Mona Nasser",
            drawnSvgPath: svg,
            agreed: true,
          },
          g,
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(documents.cancelSignatureRequest({ idempotencyKey: idem(), requestId: reqId }, o)),
    ).toBe("failed_precondition");
    // The database refuses to change a signature (append-only).
    await expect(
      withTenant(await getOrm(), w.W.owner, (em) =>
        em.execute("UPDATE signatures SET typed_name = 'x'"),
      ),
    ).rejects.toThrow(/append-only/);
    const n = await withTenant(await getOrm(), w.W.owner, (em) => em.count(SignatureRow, {}));
    expect(n).toBe(1);
    // The new version goes out again; the earlier signature still binds to its own version.
    const v2 = await documents.sendForSignature(
      { idempotencyKey: idem(), templateId: t.id, athleteIds: [w.athleteId] },
      o,
    );
    expect(v2.sent).toHaveLength(1);
    expect(v2.sent[0]!.templateVersion).toBe(2);
    const old = await documents.signatureRequest({ id: reqId }, g);
    expect(old.templateVersion).toBe(1);
    expect(old.documentHash).toBe(old.signature!.documentHash);
    // Only template managers edit forms.
    expect(
      await code(
        documents.saveDocumentTemplate(
          {
            idempotencyKey: idem(),
            kind: "waiver",
            title: "X form",
            body: "x".repeat(50),
            validForMonths: null,
            requiredForRegistration: false,
          },
          { authData: w.W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("documents isolation", () => {
  let B: DocWorld;
  beforeAll(async () => {
    B = await docWorld("docb");
  });

  it("tenant B sees none of A's records and gets not_found on them", async () => {
    const q = await documents.documentQueue({}, { authData: B.W.frontDesk });
    expect(q.rows.map((r) => r.id)).not.toContain(w.documentId);
    expect(
      await code(
        documents.rejectDocument(
          { idempotencyKey: idem(), documentId: w.documentId, reason: "Blurred photo" },
          { authData: B.W.frontDesk },
        ),
      ),
    ).toBe("not_found");
    const reqs = await documents.signatureRequests({}, { authData: B.W.owner });
    expect(reqs.requests).toHaveLength(0);
  });

  it("RLS fail-closed + ORM guard", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "doc_records",
      "templates",
      "template_versions",
      "signature_requests",
      "signatures",
    ])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
    await expect((await getOrm()).em.fork().find(DocRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});

/*
 * ACA-3225: staff open a child's document reason first. The open signs a five-minute link only
 * after the family's access log has its line; another family's document is not_found; the
 * child's guardian opens without a family line; with `documents.openWithReason` on (development
 * and staging default) the generic signed download refuses the document to staff and still
 * answers the guardian who uploaded it. The athlete's own login is not a reader (not_found).
 */

describe("documents.openDocument (ACA-3225)", () => {
  let fileId: string;
  beforeAll(async () => {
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
    fileId = up.file.id;
    const key = `${fromPublicId("tenant", w.W.tenantId)}/${fromPublicId("file", up.file.id)}`;
    await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/jpeg" });
    await files.completeUpload({ idempotencyKey: idem(), fileId }, { authData: w.guardian });
    await onFileUploaded({
      version: 1,
      dedupeKey: "open-doc",
      tenantId: w.W.tenantId,
      fileId,
      purpose: "document",
      ownerId: null,
      mime: "image/jpeg",
      sizeBytes: 5,
      occurredAt: new Date().toISOString(),
    });
    await documents.attachDocumentFile(
      { idempotencyKey: idem(), documentId: w.documentId, fileId },
      { authData: w.guardian },
    );
  });

  const familyLines = async () =>
    (await safety.accessLog({ athleteId: w.athleteId }, { authData: w.guardian })).entries.filter(
      (e) => e.resource === "documents",
    );

  describe("open a document", () => {
    it("refuses an open with no reason, an unknown one, or Other without words", async () => {
      const desk = { authData: w.W.frontDesk };
      expect(
        await code(documents.openDocument({ documentId: w.documentId, reason: "" }, desk)),
      ).toBe("invalid_argument");
      expect(
        await code(documents.openDocument({ documentId: w.documentId, reason: "browsing" }, desk)),
      ).toBe("invalid_argument");
      expect(
        await code(
          documents.openDocument({ documentId: w.documentId, reason: "other", note: " " }, desk),
        ),
      ).toBe("invalid_argument");
      expect(await familyLines()).toHaveLength(0);
    });

    it("staff get a five-minute link, and the family's log gets the reason", async () => {
      const before = Date.now();
      const r = await documents.openDocument(
        { documentId: w.documentId, reason: "checking_upload" },
        { authData: w.W.frontDesk },
      );
      expect(r.url).toBeTruthy();
      expect(r.loggedForFamily).toBe(true);
      const ttl = Date.parse(r.expiresAt) - before;
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(5 * 60_000 + 5_000);
      const lines = await familyLines();
      expect(lines).toHaveLength(1);
      expect(lines[0]!.actorUserId).toBe(w.W.frontDesk.userID);
      expect(lines[0]!.reason).toBe("Passport: Checking the upload");
    });

    it("another family's guardian gets not_found, as if it did not exist", async () => {
      expect(
        await code(
          documents.openDocument(
            { documentId: w.documentId, reason: "family_asked" },
            { authData: w.other },
          ),
        ),
      ).toBe("not_found");
    });

    it("the child's guardian opens without a family line", async () => {
      const r = await documents.openDocument(
        { documentId: w.documentId, reason: "family_asked" },
        { authData: w.guardian },
      );
      expect(r.loggedForFamily).toBe(false);
      expect(await familyLines()).toHaveLength(1);
    });

    it("the generic download refuses staff a child's document, not its uploader", async () => {
      const e = await files.downloadUrl({ fileId }, { authData: w.W.frontDesk }).catch((x) => x);
      expect(e).toMatchObject({ code: "failed_precondition" });
      expect(
        (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields,
      ).toContainEqual({ field: "code", message: "files_document_opens_from_its_record" });
      expect(await code(files.downloadUrl({ fileId }, { authData: w.guardian }))).toBe("ok");
    });

    // Fix round 1: the athlete's own login is no reader of their documents, at any age. The
    // file's readers are the guardians (attachDocumentFile) and the PII table names the child's
    // guardians and documents.manage staff only; an open by the child would leave no family line.
    it("the athlete's own login gets not_found, under 18 and over", async () => {
      const born = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
      for (const years of [15, 19]) {
        const login = authAs({
          tenantID: w.W.tenantId,
          grants: [grant("athlete", w.W.rootPath)],
          name: `Own ${years}`,
        });
        await safety.syncAthlete(
          {
            athleteId: w.athleteId,
            scopePath: w.W.teams.u10.scopePath,
            firstName: "Tariq",
            lastName: "Own",
            dateOfBirth: born(years),
            athleteUserId: login.userID,
            guardians: [{ userId: w.guardian.userID, name: "Mona Nasser", isPrimary: true }],
            teams: [
              { teamId: w.W.teams.u10.id, teamName: "U10 Boys", teamPath: w.W.teams.u10.scopePath },
            ],
          },
          { authData: w.W.owner },
        );
        expect(
          await code(
            documents.openDocument(
              { documentId: w.documentId, reason: "family_asked" },
              { authData: login },
            ),
          ),
        ).toBe("not_found");
      }
      expect(await familyLines()).toHaveLength(1);
    });

    // p2 (a): the Other note rides in the X-Document-Open-Note header, percent-encoded, never in
    // the URL; it reads back in the staff member's own words, in any language.
    it("reads the Other note from its header, percent-encoded, and refuses a broken one", async () => {
      const desk = { authData: w.W.frontDesk };
      const before = (await familyLines()).length;
      expect(
        await code(
          documents.openDocument(
            { documentId: w.documentId, reason: "other", note: "%E0%A4%A" },
            desk,
          ),
        ),
      ).toBe("invalid_argument");
      expect(await familyLines()).toHaveLength(before);
      const r = await documents.openDocument(
        {
          documentId: w.documentId,
          reason: "other",
          note: encodeDocumentOpenNote("ولي الأمر سأل عن الوثيقة"),
        },
        desk,
      );
      expect(r.loggedForFamily).toBe(true);
      const lines = await familyLines();
      expect(lines).toHaveLength(before + 1);
      expect(lines.map((l) => l.reason)).toContain(
        'Passport: Other reason, in their words: "ولي الأمر سأل عن الوثيقة"',
      );
    });

    // p2 (b): a staff member who uploads the document's file reads it through the generic link
    // only until it is attached; then they open it from its record, reason first, like any staff.
    it("the generic download refuses the staff uploader once the file is attached", async () => {
      const desk = { authData: w.W.frontDesk };
      const up = await files.requestUpload(
        {
          idempotencyKey: idem(),
          purpose: "document",
          name: "passport-staff.jpg",
          mime: "image/jpeg",
          sizeBytes: 5,
        },
        desk,
      );
      const staffFileId = up.file.id;
      const key = `${fromPublicId("tenant", w.W.tenantId)}/${fromPublicId("file", staffFileId)}`;
      await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/jpeg" });
      await files.completeUpload({ idempotencyKey: idem(), fileId: staffFileId }, desk);
      await onFileUploaded({
        version: 1,
        dedupeKey: "open-doc-staff-upload",
        tenantId: w.W.tenantId,
        fileId: staffFileId,
        purpose: "document",
        ownerId: null,
        mime: "image/jpeg",
        sizeBytes: 5,
        occurredAt: new Date().toISOString(),
      });
      // attached to nothing yet: the upload's own preview still answers its uploader
      expect(await code(files.downloadUrl({ fileId: staffFileId }, desk))).toBe("ok");
      await documents.attachDocumentFile(
        { idempotencyKey: idem(), documentId: w.documentId, fileId: staffFileId },
        desk,
      );
      const e = await files.downloadUrl({ fileId: staffFileId }, desk).catch((x) => x);
      expect(e).toMatchObject({ code: "failed_precondition" });
      expect(
        (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields,
      ).toContainEqual({ field: "code", message: "files_document_opens_from_its_record" });
      // the guardians are its granted readers; staff open it from the record, and the family sees it
      expect(await code(files.downloadUrl({ fileId: staffFileId }, { authData: w.guardian }))).toBe(
        "ok",
      );
      const before = (await familyLines()).length;
      const r = await documents.openDocument(
        { documentId: w.documentId, reason: "checking_upload" },
        desk,
      );
      expect(r.loggedForFamily).toBe(true);
      expect(await familyLines()).toHaveLength(before + 1);
    });
  });
});
