import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { documents, people, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { forgetIdempotency, idempotencyActor } from "#lib/idempotency";
import { idem } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../academorix/people/src/__tests__/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { idempotencyStore } from "../infra/cache";
import { onDocumentChanged } from "../modules/documents/listeners/records.listener";

/*
 * The order of the writes of this service and of its six reads, pinned through what a caller and
 * the audit topic can see (the clients in `~encore/clients` and a spy on `audit.recorded`):
 *
 *   permission (where it is decided up front)  ->  input checks  ->  [safety's care context, send only]
 *     ->  Idempotency-Key checks and replay lookup  ->  one transaction, the AUDIT LINE INSIDE IT, before
 *     the commit (the five e-signature / template writes)  ->  answer
 *
 * What these cases hold fixed, for the writes the service generator does not write
 * (`saveDocumentTemplate`, `sendForSignature`, `signDocument`, `declineSignature`,
 * `cancelSignatureRequest`, `rejectDocument`, `attachDocumentFile`, `runExpiryReminders`) and for the
 * six reads it does:
 *   - where a permission refusal comes relative to the Idempotency-Key and to the input checks;
 *   - a replay returns the first answer and writes nothing again (no second row, no second audit line);
 *   - a replay never serves another caller's stored answer, nor one to a caller who lost the right;
 *   - the audit line is published BEFORE the commit: when the publish fails the write leaves nothing
 *     behind (no template, no request, no signature, status unchanged). An e-signature must not exist
 *     without its audit line;
 *   - a refused write audits nothing and leaves nothing;
 *   - what the audit line says (action word, scope, target, changes, reason, the request's key) and
 *     what it never carries (the drawn path, the device hint).
 * Any change to how these endpoints are built, by hand or by the service generator, must keep every
 * case here green without editing it. Not covered, because it is not visible through these two
 * windows: the live notice published after the commit (live-publish.test.ts), and the audit line of
 * `attachDocumentFile` (it needs an uploaded file; documents.test.ts covers the attach flow).
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("missing_permission", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// A header that is missing is refused by Encore before the handler runs; an empty one reaches it.
const noKey = "";

const MISSING_KEY: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};

const denied = (permission: string): Stable => ({
  code: "permission_denied",
  message: `missing permission ${permission}`,
  stable: "missing_permission",
});

const BAD_ID = { code: "invalid_argument", stable: "invalid_id" };

const FORM_NOT_FOUND: Stable = {
  code: "not_found",
  message: "form not found",
  stable: "documents_form_not_found",
};

const TEMPLATE_NOT_FOUND: Stable = {
  code: "not_found",
  message: "template not found",
  stable: "documents_template_not_found",
};

const TEXT =
  "I agree that {athlete} may take part in training and matches at {academy}, and I understand the risks of the sport.";
const SVG = "M10 10 L20 20 L30 15 L40 30 L50 20";
const HINT = "order-test-device-hint-7731";

type SaveReq = Parameters<typeof documents.saveDocumentTemplate>[0];

interface OrderWorld {
  W: TestWorld;
  /** Two athletes, each with one guardian, mirrored into safety and documents. */
  athleteIds: [string, string];
  documentId: string;
  guardian: AuthData;
  other: AuthData;
}

/**
 * The node safety holds an athlete on, which is the scope of its signature request's audit lines.
 * People places an athlete on the branch of its team and that versioned snapshot wins over this
 * file's own syncAthlete (which carries no sourceSeq), so it is the branch, not the team.
 */
async function nodeOf(W: TestWorld, athleteId: string): Promise<string | undefined> {
  const r = await safety.careContext({ athleteIds: [athleteId] }, { authData: W.owner });
  return r.athletes.find((x) => x.id === athleteId)?.scopePath;
}

async function registeredInSafety(W: TestWorld, athleteId: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const r = await safety.careContext({ athleteIds: [athleteId] }, { authData: W.owner });
    if (r.athletes.some((x) => x.id === athleteId)) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`athlete ${athleteId} never reached safety`);
}

/** A people world with two athletes (each with a guardian and a passport record) mirrored into safety + documents. */
async function orderWorld(label: string): Promise<OrderWorld> {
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
  return {
    W,
    athleteIds: [a.athleteId, b.athleteId],
    documentId: a.documentId,
    guardian: a.guardian,
    other: b.guardian,
  };
}

describe("order of the documents writes and reads", () => {
  // The real publish, kept for the cases that make the audit topic fail on one action.
  const realPublish = auditRecorded.publish.bind(auditRecorded);
  const audits = vi.spyOn(auditRecorded, "publish");
  let failAction: string | null = null;
  // The lines that were really published: the spy also records an attempt the topic refused, and
  // a refused publish is not a published line.
  const published: Parameters<typeof auditRecorded.publish>[0][] = [];

  let w: OrderWorld;
  const owner = () => ({ authData: w.W.owner });
  const desk = () => ({ authData: w.W.frontDesk });
  const guardian = () => ({ authData: w.guardian });
  const other = () => ({ authData: w.other });

  beforeAll(async () => {
    w = await orderWorld("ord");
    audits.mockClear();
    published.length = 0;
    audits.mockImplementation(async (m) => {
      if (failAction && m.tenantId === w.W.tenantId && m.action === failAction)
        throw new Error("audit down");
      const id = await realPublish(m);
      published.push(m);
      return id;
    });
  });
  // A block body: a function returned from a hook is run as its teardown.
  afterAll(() => {
    audits.mockRestore();
  });

  /** The template / signature audit lines this tenant published, oldest first. */
  const lines = (match: (m: Parameters<typeof auditRecorded.publish>[0]) => boolean = () => true) =>
    published.filter(
      (m) =>
        m.tenantId === w.W.tenantId &&
        /^(document_template|signature_request)\./.test(m.action) &&
        match(m),
    );
  const forTarget = (action: string, id: string) =>
    lines((m) => m.action === action && m.target.id === id);

  /** Make the audit topic fail for one action while `run` goes, then put it back. */
  const withFailingAudit = async <T>(action: string, run: () => Promise<T>): Promise<T> => {
    failAction = action;
    try {
      return await run();
    } finally {
      failAction = null;
    }
  };

  let n = 0;
  const title = (label: string) => `Order form ${label} ${++n}`;
  const save = (key: string, over: Partial<SaveReq> = {}, as = owner()) =>
    documents.saveDocumentTemplate(
      {
        idempotencyKey: key,
        kind: "waiver",
        title: title("t"),
        body: TEXT,
        validForMonths: null,
        requiredForRegistration: false,
        ...over,
      },
      as,
    );
  const send = (templateId: string, athleteIds: string[], key = idem(), dueOn?: string | null) =>
    documents.sendForSignature({ idempotencyKey: key, templateId, athleteIds, dueOn }, owner());
  /** A fresh template, sent to the first athlete: its request is pending, addressed to `w.guardian`. */
  const pending = async () => {
    const t = await save(idem());
    const sent = await send(t.id, [w.athleteIds[0]]);
    return { t, requestId: sent.sent[0]!.id };
  };
  const signReq = (requestId: string, key = idem(), over: { agreed?: boolean } = {}) => ({
    idempotencyKey: key,
    requestId,
    typedName: "Mona Nasser",
    drawnSvgPath: SVG,
    agreed: true,
    deviceHint: HINT,
    ...over,
  });

  it("O1 permission is checked before the key where it is decided up front; elsewhere the key comes first", async () => {
    const before = lines().length;
    const draftBody = {
      kind: "waiver",
      title: "O1 form",
      body: TEXT,
      validForMonths: null,
      requiredForRegistration: false,
    };
    const tpl = newPublicId("documentTemplate");
    const req = newPublicId("signatureRequest");

    // A guardian with no key: the permission refusal, never the key message.
    expect(
      await failure(
        documents.saveDocumentTemplate({ idempotencyKey: noKey, ...draftBody }, guardian()),
      ),
    ).toEqual(denied("documents.templates.manage"));
    expect(
      await failure(
        documents.sendForSignature(
          { idempotencyKey: noKey, templateId: tpl, athleteIds: [w.athleteIds[0]] },
          guardian(),
        ),
      ),
    ).toEqual(denied("documents.signatures.send"));
    expect(
      await failure(
        documents.cancelSignatureRequest({ idempotencyKey: noKey, requestId: req }, guardian()),
      ),
    ).toEqual(denied("documents.signatures.send"));
    expect(
      await failure(documents.runExpiryReminders({ idempotencyKey: noKey }, guardian())),
    ).toEqual(denied("documents.manage"));

    // The same four, with the right and no key: now the key message.
    expect(
      await failure(
        documents.saveDocumentTemplate({ idempotencyKey: noKey, ...draftBody }, owner()),
      ),
    ).toEqual(MISSING_KEY);
    expect(
      await failure(
        documents.sendForSignature(
          { idempotencyKey: noKey, templateId: tpl, athleteIds: [w.athleteIds[0]] },
          owner(),
        ),
      ),
    ).toEqual(MISSING_KEY);
    expect(
      await failure(
        documents.cancelSignatureRequest({ idempotencyKey: noKey, requestId: req }, owner()),
      ),
    ).toEqual(MISSING_KEY);
    expect(await failure(documents.runExpiryReminders({ idempotencyKey: noKey }, desk()))).toEqual(
      MISSING_KEY,
    );

    // Permission (or the row rule) is decided INSIDE the replay for these four: the key comes
    // first for everyone, the guardian included.
    expect(
      await failure(
        documents.rejectDocument(
          { idempotencyKey: noKey, documentId: w.documentId, reason: "Not readable" },
          guardian(),
        ),
      ),
    ).toEqual(MISSING_KEY);
    expect(
      await failure(
        documents.attachDocumentFile(
          { idempotencyKey: noKey, documentId: w.documentId, fileId: newPublicId("file") },
          guardian(),
        ),
      ),
    ).toEqual(MISSING_KEY);
    expect(await failure(documents.signDocument(signReq(req, noKey), guardian()))).toEqual(
      MISSING_KEY,
    );
    expect(
      await failure(
        documents.declineSignature(
          { idempotencyKey: noKey, requestId: req, reason: "We do not agree" },
          guardian(),
        ),
      ),
    ).toEqual(MISSING_KEY);
    expect(lines().length).toBe(before);
  });

  it("O2 input checks come before the key, where they are today", async () => {
    const before = lines().length;
    // saveDocumentTemplate: the draft, then the status word, before the key.
    expect(
      await failure(
        documents.saveDocumentTemplate(
          {
            idempotencyKey: noKey,
            kind: "waiver",
            title: "ab",
            body: TEXT,
            validForMonths: null,
            requiredForRegistration: false,
          },
          owner(),
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "Give the form a title",
      stable: "documents_invalid_argument",
    });
    expect(
      await failure(
        documents.saveDocumentTemplate(
          {
            idempotencyKey: noKey,
            kind: "waiver",
            title: "O2 form",
            body: TEXT,
            validForMonths: null,
            requiredForRegistration: false,
            status: "x",
          },
          owner(),
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "unknown status",
      stable: "documents_unknown_status",
    });

    // sendForSignature: template id, athlete count, due date; all before the key.
    const tpl = newPublicId("documentTemplate");
    expect(
      await failure(
        documents.sendForSignature(
          { idempotencyKey: noKey, templateId: "not-an-id", athleteIds: [w.athleteIds[0]] },
          owner(),
        ),
      ),
    ).toMatchObject(BAD_ID);
    const choose = {
      code: "invalid_argument",
      message: "Choose 1–200 athletes",
      stable: "documents_choose_1_200_athletes",
    };
    expect(
      await failure(
        documents.sendForSignature(
          { idempotencyKey: noKey, templateId: tpl, athleteIds: [] },
          owner(),
        ),
      ),
    ).toEqual(choose);
    expect(
      await failure(
        documents.sendForSignature(
          {
            idempotencyKey: noKey,
            templateId: tpl,
            athleteIds: Array.from({ length: 201 }, () => newPublicId("athlete")),
          },
          owner(),
        ),
      ),
    ).toEqual(choose);
    expect(
      await failure(
        documents.sendForSignature(
          {
            idempotencyKey: noKey,
            templateId: tpl,
            athleteIds: [w.athleteIds[0]],
            dueOn: "2020-01-01",
          },
          owner(),
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "The due date must be today or later",
      stable: "documents_due_date_must_be_today",
    });

    // declineSignature: the reason, before the key. rejectDocument: the id, then the reason.
    expect(
      await failure(
        documents.declineSignature(
          { idempotencyKey: noKey, requestId: newPublicId("signatureRequest"), reason: "abc" },
          guardian(),
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "Tell the academy why (at least a few words)",
      stable: "documents_tell_academy_why_at_least",
    });
    expect(
      await failure(
        documents.rejectDocument(
          { idempotencyKey: noKey, documentId: "not-an-id", reason: "Not readable" },
          desk(),
        ),
      ),
    ).toMatchObject(BAD_ID);
    expect(
      await failure(
        documents.rejectDocument(
          { idempotencyKey: noKey, documentId: w.documentId, reason: "x" },
          desk(),
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "Tell the family why (at least a few words)",
      stable: "documents_invalid_argument",
    });

    // signDocument: the id is checked INSIDE the replay, so with no key the key message wins and
    // with a key the id error comes.
    expect(await failure(documents.signDocument(signReq("not-an-id", noKey), guardian()))).toEqual(
      MISSING_KEY,
    );
    expect(await failure(documents.signDocument(signReq("not-an-id"), guardian()))).toMatchObject(
      BAD_ID,
    );
    expect(lines().length).toBe(before);
  });

  it("O3 a replay returns the first answer and writes nothing again", async () => {
    // saveDocumentTemplate
    const key = idem();
    const name = title("replay");
    const first = await save(key, { title: name });
    expect(first.version).toBe(1);
    expect(await save(key, { title: name })).toEqual(first);
    const all = await documents.documentTemplates({ includeArchived: true }, owner());
    expect(all.templates.filter((t) => t.title === name)).toHaveLength(1);
    expect(
      (await documents.documentTemplateVersions({ id: first.id }, owner())).versions,
    ).toHaveLength(1);
    expect(forTarget("document_template.saved", first.id)).toHaveLength(1);

    // sendForSignature: one request per athlete, one line per request
    const sendKey = idem();
    const sent = await send(first.id, [w.athleteIds[0], w.athleteIds[1]], sendKey);
    expect(sent.sent).toHaveLength(2);
    expect(await send(first.id, [w.athleteIds[0], w.athleteIds[1]], sendKey)).toEqual(sent);
    expect(
      (await documents.signatureRequests({ templateId: first.id }, owner())).requests,
    ).toHaveLength(2);
    for (const r of sent.sent) expect(forTarget("signature_request.sent", r.id)).toHaveLength(1);

    // declineSignature (the guardian of athlete 1)
    const [mine] = sent.sent;
    const declineKey = idem();
    const decline = {
      idempotencyKey: declineKey,
      requestId: mine!.id,
      reason: "We do not agree to this",
    };
    const declined = await documents.declineSignature(decline, guardian());
    expect(declined.status).toBe("declined");
    expect(await documents.declineSignature(decline, guardian())).toEqual(declined);
    expect(forTarget("signature_request.declined", mine!.id)).toHaveLength(1);

    // cancelSignatureRequest (the owner, the request of athlete 2): once audited, a no-op after
    const theirs = sent.sent[1]!;
    const cancelKey = idem();
    const cancelled = await documents.cancelSignatureRequest(
      { idempotencyKey: cancelKey, requestId: theirs.id },
      owner(),
    );
    expect(cancelled.status).toBe("cancelled");
    expect(
      await documents.cancelSignatureRequest(
        { idempotencyKey: cancelKey, requestId: theirs.id },
        owner(),
      ),
    ).toEqual(cancelled);
    const again = await documents.cancelSignatureRequest(
      { idempotencyKey: idem(), requestId: theirs.id },
      owner(),
    );
    expect(again.status).toBe("cancelled");
    expect(forTarget("signature_request.cancelled", theirs.id)).toHaveLength(1);

    // rejectDocument: the first answer again, no second rejection
    const rejectReq = {
      idempotencyKey: idem(),
      documentId: w.documentId,
      reason: "The photo is blurred or cut off",
    };
    const rejected = await documents.rejectDocument(rejectReq, desk());
    expect(rejected.state).toBe("rejected");
    expect(await documents.rejectDocument(rejectReq, desk())).toEqual(rejected);
  });

  it("O4 a replay is never served to a caller who lacks the right, nor to another caller", async () => {
    // Permission up front: the guardian with the owner's key is refused, not served the owner's body.
    const key = idem();
    await save(key);
    expect(
      await failure(
        documents.saveDocumentTemplate(
          {
            idempotencyKey: key,
            kind: "waiver",
            title: "O4 form",
            body: TEXT,
            validForMonths: null,
            requiredForRegistration: false,
          },
          guardian(),
        ),
      ),
    ).toEqual(denied("documents.templates.manage"));

    const { requestId } = await pending();
    const cancelKey = idem();
    await documents.cancelSignatureRequest({ idempotencyKey: cancelKey, requestId }, owner());
    expect(
      await failure(
        documents.cancelSignatureRequest({ idempotencyKey: cancelKey, requestId }, guardian()),
      ),
    ).toEqual(denied("documents.signatures.send"));

    const runKey = idem();
    await documents.runExpiryReminders({ idempotencyKey: runKey }, desk());
    expect(
      await failure(documents.runExpiryReminders({ idempotencyKey: runKey }, guardian())),
    ).toEqual(denied("documents.manage"));

    // The key is per caller: another guardian with the signer's key is not served the signer's answer.
    const second = await pending();
    const declineKey = idem();
    const declined = await documents.declineSignature(
      { idempotencyKey: declineKey, requestId: second.requestId, reason: "We do not agree" },
      guardian(),
    );
    expect(declined.status).toBe("declined");
    expect(
      await failure(
        documents.declineSignature(
          { idempotencyKey: declineKey, requestId: second.requestId, reason: "We do not agree" },
          other(),
        ),
      ),
    ).toEqual(FORM_NOT_FOUND);
    expect(
      await failure(documents.signDocument(signReq(second.requestId, declineKey), other())),
    ).toEqual(FORM_NOT_FOUND);
  });

  it("O5 the audit line comes before the commit: when it fails the write leaves nothing", async () => {
    // saveDocumentTemplate: no template, and the same key then runs the write once
    const name = title("o5");
    const key = idem();
    expect(
      await withFailingAudit("document_template.saved", async () =>
        failure(save(key, { title: name })),
      ),
    ).not.toBe("ok");
    const listed = async () =>
      (await documents.documentTemplates({ includeArchived: true }, owner())).templates.filter(
        (t) => t.title === name,
      );
    expect(await listed()).toHaveLength(0);
    const saved = await save(key, { title: name });
    expect(await listed()).toHaveLength(1);
    expect(forTarget("document_template.saved", saved.id)).toHaveLength(1);

    // sendForSignature: no request is created
    const t = await save(idem());
    expect(
      await withFailingAudit("signature_request.sent", async () =>
        failure(send(t.id, [w.athleteIds[0]])),
      ),
    ).not.toBe("ok");
    expect(
      (await documents.signatureRequests({ templateId: t.id }, owner())).requests,
    ).toHaveLength(0);

    // signDocument: no signature, the request is still pending; the same key then signs once
    const a = await pending();
    const key2 = idem();
    expect(
      await withFailingAudit("signature_request.signed", async () =>
        failure(documents.signDocument(signReq(a.requestId, key2), guardian())),
      ),
    ).not.toBe("ok");
    const unsigned = await documents.signatureRequest({ id: a.requestId }, guardian());
    expect(unsigned).toMatchObject({ status: "pending", signature: null });
    const signed = await documents.signDocument(signReq(a.requestId, key2), guardian());
    expect(signed.status).toBe("signed");
    expect(forTarget("signature_request.signed", a.requestId)).toHaveLength(1);

    // declineSignature and cancelSignatureRequest: the status does not change
    const b = await pending();
    expect(
      await withFailingAudit("signature_request.declined", async () =>
        failure(
          documents.declineSignature(
            { idempotencyKey: idem(), requestId: b.requestId, reason: "We do not agree" },
            guardian(),
          ),
        ),
      ),
    ).not.toBe("ok");
    expect((await documents.signatureRequest({ id: b.requestId }, guardian())).status).toBe(
      "pending",
    );
    expect(
      await withFailingAudit("signature_request.cancelled", async () =>
        failure(
          documents.cancelSignatureRequest(
            { idempotencyKey: idem(), requestId: b.requestId },
            owner(),
          ),
        ),
      ),
    ).not.toBe("ok");
    expect((await documents.signatureRequest({ id: b.requestId }, owner())).status).toBe("pending");
    expect(forTarget("signature_request.declined", b.requestId)).toHaveLength(0);
    expect(forTarget("signature_request.cancelled", b.requestId)).toHaveLength(0);
  });

  it("O6 what the audit lines say, and what they never carry", async () => {
    const root = w.W.owner.grantedPaths[0] ?? "";
    const key = idem();
    const name = title("o6");
    const t = await save(key, { title: name });
    const [saved] = forTarget("document_template.saved", t.id);
    expect(saved).toMatchObject({
      action: "document_template.saved",
      tenantId: w.W.tenantId,
      scopePath: root,
      idempotencyKey: key,
      target: { type: "document_template", id: t.id, label: name },
    });
    expect(saved!.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "version", after: 1 }),
        expect.objectContaining({ field: "status", after: "active" }),
      ]),
    );

    const sendKey = idem();
    const sent = await send(t.id, [w.athleteIds[0]], sendKey);
    const req = sent.sent[0]!;
    const [sentLine] = forTarget("signature_request.sent", req.id);
    expect(sentLine).toMatchObject({
      scopePath: await nodeOf(w.W, w.athleteIds[0]),
      idempotencyKey: sendKey,
      target: {
        type: "signature_request",
        id: req.id,
        label: name,
        athleteId: w.athleteIds[0],
      },
    });
    expect(sentLine!.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "templateVersion", after: 1 })]),
    );

    const signKey = idem();
    const signed = await documents.signDocument(signReq(req.id, signKey), guardian());
    const [signedLine] = forTarget("signature_request.signed", req.id);
    expect(signedLine).toMatchObject({
      scopePath: w.guardian.grantedPaths[0] ?? "",
      idempotencyKey: signKey,
      target: { type: "signature_request", id: req.id, label: name, athleteId: w.athleteIds[0] },
    });
    expect(signedLine!.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "documentHash", after: signed.signature!.documentHash }),
        expect.objectContaining({ field: "templateVersion", after: 1 }),
      ]),
    );
    // Neither the drawn path nor the device hint is in any audit line of this request.
    const text = JSON.stringify(lines((m) => m.target.id === req.id));
    expect(text).not.toContain(SVG);
    expect(text).not.toContain(HINT);

    const declinable = await pending();
    const declineKey = idem();
    await documents.declineSignature(
      {
        idempotencyKey: declineKey,
        requestId: declinable.requestId,
        reason: "  We do not agree  ",
      },
      guardian(),
    );
    expect(forTarget("signature_request.declined", declinable.requestId)[0]).toMatchObject({
      scopePath: w.guardian.grantedPaths[0] ?? "",
      idempotencyKey: declineKey,
      reason: "We do not agree",
      target: { type: "signature_request", id: declinable.requestId, athleteId: w.athleteIds[0] },
    });

    const cancellable = await pending();
    const cancelKey = idem();
    await documents.cancelSignatureRequest(
      { idempotencyKey: cancelKey, requestId: cancellable.requestId },
      owner(),
    );
    expect(forTarget("signature_request.cancelled", cancellable.requestId)[0]).toMatchObject({
      scopePath: root,
      idempotencyKey: cancelKey,
      target: { type: "signature_request", id: cancellable.requestId, athleteId: w.athleteIds[0] },
    });
  });

  it("O7 a refused write audits nothing and leaves nothing", async () => {
    const t = await save(idem());
    const a = await pending();
    const before = lines().length;

    // sign: not agreed; a stranger; an unknown request
    expect(
      await failure(
        documents.signDocument(signReq(a.requestId, idem(), { agreed: false }), guardian()),
      ),
    ).toMatchObject({ code: "invalid_argument", stable: "documents_invalid_argument" });
    expect(await failure(documents.signDocument(signReq(a.requestId), other()))).toEqual(
      FORM_NOT_FOUND,
    );
    expect(
      await failure(documents.signDocument(signReq(newPublicId("signatureRequest")), guardian())),
    ).toEqual(FORM_NOT_FOUND);
    expect(await documents.signatureRequest({ id: a.requestId }, guardian())).toMatchObject({
      status: "pending",
      signature: null,
    });

    // send: an archived form
    const archived = await save(idem(), { status: "archived" });
    expect(
      await failure(
        documents.sendForSignature(
          { idempotencyKey: idem(), templateId: archived.id, athleteIds: [w.athleteIds[0]] },
          owner(),
        ),
      ),
    ).toMatchObject({ code: "failed_precondition", stable: "documents_this_form_is_archived" });
    expect(
      (await documents.signatureRequests({ templateId: archived.id }, owner())).requests,
    ).toHaveLength(0);

    // save: an unknown template id
    expect(
      await failure(save(idem(), { templateId: newPublicId("documentTemplate"), title: t.title })),
    ).toEqual(TEMPLATE_NOT_FOUND);

    // the lines so far are the ones of the two successful setup writes (the archived save), nothing else
    expect(lines().length).toBe(before + 1);
    expect(forTarget("document_template.saved", archived.id)).toHaveLength(1);

    // after a signature: a second signature with another key, and a cancel, are refused
    await documents.signDocument(signReq(a.requestId), guardian());
    const afterSign = lines().length;
    expect(
      await failure(documents.signDocument(signReq(a.requestId, idem()), guardian())),
    ).toMatchObject({ code: "failed_precondition", stable: "documents_failed_precondition" });
    expect(
      await failure(
        documents.cancelSignatureRequest(
          { idempotencyKey: idem(), requestId: a.requestId },
          owner(),
        ),
      ),
    ).toMatchObject({ code: "failed_precondition", stable: "documents_signed_form_cannot_be" });
    expect(lines().length).toBe(afterSign);
    expect((await documents.signatureRequest({ id: a.requestId }, owner())).status).toBe("signed");
  });

  it("O8 sendForSignature: skip rules, one line and one request per athlete sent", async () => {
    const t = await save(idem());
    const unknown = newPublicId("athlete");
    const sent = await send(t.id, [unknown, w.athleteIds[0], w.athleteIds[1]]);
    expect(sent.sent.map((r) => r.athleteId)).toEqual([w.athleteIds[0], w.athleteIds[1]]);
    expect(sent.skipped).toEqual([{ athleteId: unknown, reason: "Athlete not found" }]);
    const sentLines = lines(
      (m) => m.action === "signature_request.sent" && sent.sent.some((r) => r.id === m.target.id),
    );
    expect(sentLines).toHaveLength(2);
    for (const l of sentLines) expect(l.scopePath).toBe(await nodeOf(w.W, l.target.athleteId!));

    // A second send of the same form (a new key): both are waiting already, nothing new is audited.
    const again = await send(t.id, [w.athleteIds[0], w.athleteIds[1]]);
    expect(again.sent).toEqual([]);
    expect(again.skipped.map((s) => s.reason)).toEqual([
      "Already waiting for a signature",
      "Already waiting for a signature",
    ]);
    expect(
      lines(
        (m) => m.action === "signature_request.sent" && sent.sent.some((r) => r.id === m.target.id),
      ),
    ).toHaveLength(2);
  });

  it("O9 signDocument: a lost cache entry replays the stored signature, with no second line", async () => {
    const { requestId } = await pending();
    const req = signReq(requestId);
    const signed = await documents.signDocument(req, guardian());
    expect(signed.status).toBe("signed");
    // A plain retry is the cached first answer.
    expect(await documents.signDocument(req, guardian())).toEqual(signed);
    // The cache loses the entry: the signature row still answers, the same moment, no second line.
    await forgetIdempotency(idempotencyStore, {
      tenant: w.guardian.tenantID!,
      actor: idempotencyActor(w.guardian),
      op: "signDocument",
      key: req.idempotencyKey,
    });
    const replay = await documents.signDocument(req, guardian());
    expect(replay.status).toBe("signed");
    expect(replay.signature?.signedAt).toBe(signed.signature?.signedAt);
    expect(forTarget("signature_request.signed", requestId)).toHaveLength(1);
  });

  it("O10 the six reads: permission first, then the input, then the data", async () => {
    // documentQueue
    expect(await failure(documents.documentQueue({ uploadedBy: "not-an-id" }, guardian()))).toEqual(
      denied("documents.manage"),
    );
    expect(
      await failure(documents.documentQueue({ uploadedBy: "not-an-id" }, desk())),
    ).toMatchObject(BAD_ID);
    expect(
      (await documents.documentQueue({ uploadedBy: w.W.frontDesk.userID }, desk())).canReview,
    ).toBe(true);

    // documentTemplates: either role opens it; the refusal names the first key, with the service's own code
    expect(await failure(documents.documentTemplates({}, guardian()))).toEqual({
      code: "permission_denied",
      message: "missing permission documents.templates.manage",
      stable: "documents_missing_permission_documents_templates_manage",
    });
    // (the front desk holds `documents.signatures.send` but not `documents.templates.manage`)
    expect(await failure(documents.documentTemplates({}, desk()))).toBe("ok");
    expect(await failure(documents.documentTemplates({}, owner()))).toBe("ok");

    // documentTemplateVersions: permission, then the id, then the row
    expect(
      await failure(documents.documentTemplateVersions({ id: "not-an-id" }, guardian())),
    ).toEqual(denied("documents.templates.manage"));
    expect(
      await failure(documents.documentTemplateVersions({ id: "not-an-id" }, owner())),
    ).toMatchObject(BAD_ID);
    expect(
      await failure(
        documents.documentTemplateVersions({ id: newPublicId("documentTemplate") }, owner()),
      ),
    ).toEqual(TEMPLATE_NOT_FOUND);

    // signatureRequests / signatureRequest: guardians read only what is addressed to them
    const t = await save(idem());
    const sent = await send(t.id, [w.athleteIds[0], w.athleteIds[1]]);
    expect(
      (await documents.signatureRequests({ templateId: t.id }, owner())).requests.map(
        (r) => r.athleteId,
      ),
    ).toHaveLength(2);
    expect(
      (await documents.signatureRequests({ templateId: t.id }, guardian())).requests.map(
        (r) => r.athleteId,
      ),
    ).toEqual([w.athleteIds[0]]);
    expect(
      (await documents.signatureRequests({ templateId: t.id }, other())).requests.map(
        (r) => r.athleteId,
      ),
    ).toEqual([w.athleteIds[1]]);
    expect(
      await failure(documents.signatureRequests({ signerUserId: "not-an-id" }, guardian())),
    ).toMatchObject(BAD_ID);
    const theirs = sent.sent.find((r) => r.athleteId === w.athleteIds[1])!;
    expect(await failure(documents.signatureRequest({ id: theirs.id }, guardian()))).toEqual(
      FORM_NOT_FOUND,
    );
    expect(await failure(documents.signatureRequest({ id: theirs.id }, other()))).toBe("ok");

    // myDocuments: a guardian reads their own children's records; someone who is nobody's guardian, none
    const mine = await documents.myDocuments(guardian());
    expect(mine.children.map((c) => c.athleteId)).toEqual([w.athleteIds[0]]);
    expect((await documents.myDocuments(owner())).children).toEqual([]);
  });

  it("O11 another academy's ids are not_found on every write and change nothing", async () => {
    const B = await buildTestWorld("ordb");
    const intruder = { authData: B.owner };
    const t = await save(idem());
    const a = await pending();
    const before = lines().length;

    expect(await failure(documents.documentTemplateVersions({ id: t.id }, intruder))).toEqual(
      TEMPLATE_NOT_FOUND,
    );
    expect(
      await failure(save(idem(), { templateId: t.id, title: "Hijacked form" }, intruder)),
    ).toEqual(TEMPLATE_NOT_FOUND);
    expect(
      await failure(
        documents.cancelSignatureRequest(
          { idempotencyKey: idem(), requestId: a.requestId },
          intruder,
        ),
      ),
    ).toEqual(FORM_NOT_FOUND);
    expect(
      await failure(
        documents.declineSignature(
          { idempotencyKey: idem(), requestId: a.requestId, reason: "We do not agree" },
          intruder,
        ),
      ),
    ).toEqual(FORM_NOT_FOUND);
    expect(await failure(documents.signDocument(signReq(a.requestId), intruder))).toEqual(
      FORM_NOT_FOUND,
    );
    expect(await failure(documents.signatureRequest({ id: a.requestId }, intruder))).toEqual(
      FORM_NOT_FOUND,
    );
    expect(
      await failure(
        documents.rejectDocument(
          { idempotencyKey: idem(), documentId: w.documentId, reason: "Not readable" },
          { authData: B.frontDesk },
        ),
      ),
    ).toMatchObject({ code: "not_found" });

    expect(await documents.signatureRequest({ id: a.requestId }, owner())).toMatchObject({
      status: "pending",
    });
    expect((await documents.documentTemplateVersions({ id: t.id }, owner())).versions).toHaveLength(
      1,
    );
    expect(lines().length).toBe(before);
  });
});
