import { createHash, randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";

const SVC = "documents";
type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => asRecord(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const ALL: PersonaKey[] = [
  "owner",
  "admin",
  "branchManager",
  "finance",
  "coach",
  "frontDesk",
  "medical",
  "guardian",
  "athlete",
];
const notIn = (some: PersonaKey[]): PersonaKey[] => ALL.filter((p) => !some.includes(p));

type Want = "2xx" | "4xx" | number | readonly number[] | ((status: number) => boolean);

/** Assert the status. On a miss, record a finding (5xx / wrong-status / isolation) and then fail. */
function must(
  r: ApiResponse,
  want: Want,
  ep: string,
  who: string,
  what: string,
  body?: unknown,
  severity?: Severity,
): ApiResponse {
  const ok =
    typeof want === "function"
      ? want(r.status)
      : typeof want === "number"
        ? r.status === want
        : want === "2xx"
          ? r.status >= 200 && r.status < 300
          : want === "4xx"
            ? r.status >= 400 && r.status < 500 && !!r.code
            : want.includes(r.status);
  if (!ok)
    record({
      severity: r.status >= 500 ? "5xx" : (severity ?? "wrong-status"),
      check: "scenario",
      service: SVC,
      endpoint: ep,
      method: r.method,
      path: r.path,
      persona: who,
      summary: `${what}: got ${r.status} ${r.code ?? ""} ${r.message ?? ""}`.trim(),
      request: { body },
      res: r,
    });
  expect(
    ok,
    `${what}: ${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.message ?? r.text.slice(0, 160)}`,
  ).toBe(true);
  return r;
}
const noServerError = (s: number): boolean => s < 500;

/** Required keys of a response object, by type. A gap is recorded as a schema-gap finding. */
function shape(
  r: ApiResponse,
  ep: string,
  who: string,
  spec: Record<string, "string" | "number" | "boolean" | "array" | "object">,
  node: Rec = obj(r.json),
): void {
  const bad = Object.entries(spec).filter(([k, t]) => {
    const v = node[k];
    return t === "array"
      ? !Array.isArray(v)
      : t === "object"
        ? !(v && typeof v === "object")
        : typeof v !== t;
  });
  if (bad.length)
    record({
      severity: "schema-gap",
      check: "scenario",
      service: SVC,
      endpoint: ep,
      method: r.method,
      path: r.path,
      persona: who,
      summary: `missing or mistyped: ${bad.map(([k, t]) => `${k}:${t}`).join(", ")}`,
      request: {},
      res: r,
    });
  expect(
    bad.map(([k]) => k),
    `${r.method} ${r.path} shape`,
  ).toEqual([]);
}

/** Every persona in `who` is refused (403 or 404) by `call`. */
async function refused(
  as: (p: PersonaKey) => Promise<ApiClient>,
  who: PersonaKey[],
  call: (c: ApiClient) => Promise<ApiResponse>,
  ep: string,
  what: string,
  body?: unknown,
): Promise<void> {
  for (const p of who)
    must(await call(await as(p)), [403, 404], ep, p, `${what} must be refused for ${p}`, body);
}

/*
 * Documents + e-signatures (services/care/documents). Rules from AGENTS.md and packages/academorix/domain/documents:
 *   templates      documents.templates.manage (owner admin branchManager); saving changed text makes
 *                  a new version, an unchanged save does not; archived templates cannot be sent
 *   send           documents.signatures.send (owner admin branchManager frontDesk); one open request
 *                  per template+athlete; signers are the athlete's guardians
 *   sign           only an addressed signer, typed name must match the account, a drawn path is
 *                  required, "agreed" must be true; signed requests are immutable evidence
 *   review queue   documents.manage (owner admin frontDesk): reject needs a 5-300 char reason,
 *                  a verified document cannot be rejected
 * Device hints are stored hashed only, never returned.
 */
const ghost = (id: string): string => id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
const SIGN_PATH = "M 10 10 L 20 40 L 30 10 L 40 40 L 50 10 L 60 40";
const BODY =
  "I, the parent or guardian of {athlete}, confirm that I have read and accept the {academy} participation terms.";
const SEND_ROLES: PersonaKey[] = ["owner", "admin", "branchManager", "frontDesk"];
const TEMPLATE_ROLES: PersonaKey[] = ["owner", "admin", "branchManager"];
const REVIEW_ROLES: PersonaKey[] = ["owner", "admin", "frontDesk"];

const template = (over: Rec = {}): Rec => ({
  kind: "waiver",
  title: unique("waiver"),
  body: BODY,
  validForMonths: 12,
  requiredForRegistration: false,
  ...over,
});

interface World {
  kids: string[];
  adam: string | undefined;
}
let worldP: Promise<World> | undefined;
function world(as: (p: PersonaKey) => Promise<ApiClient>): Promise<World> {
  worldP ??= (async () => {
    const fam = await (await as("guardian")).get("/safety/family");
    const kids = list(obj(fam.json).children)
      .map((c) => str(c.athleteId))
      .filter(Boolean);
    return { kids, adam: kids[0] };
  })();
  return worldP;
}

async function newTemplate(owner: ApiClient, over: Rec = {}): Promise<Rec> {
  const r = must(
    await owner.post("/documents/templates", template(over)),
    "2xx",
    "saveDocumentTemplate",
    "owner",
    "create template",
    over,
  );
  return obj(r.json);
}
async function send(
  owner: ApiClient,
  templateId: string,
  athleteIds: string[],
  over: Rec = {},
): Promise<ApiResponse> {
  return owner.post("/documents/signature-requests", { templateId, athleteIds, ...over });
}
const sentIds = (r: ApiResponse): string[] => list(obj(r.json).sent).map((x) => str(x.id));

test.describe("documents: templates", () => {
  test("create, version, archive; list filters archived", async ({ as }) => {
    const owner = await as("owner");
    const title = unique("waiver");
    const key = randomUUID();
    const body = template({ title });
    const t = must(
      await owner.post("/documents/templates", body, { idempotencyKey: key }),
      "2xx",
      "saveDocumentTemplate",
      "owner",
      "create",
      body,
    );
    shape(t, "saveDocumentTemplate", "owner", {
      id: "string",
      kind: "string",
      title: "string",
      body: "string",
      version: "number",
      status: "string",
      stats: "object",
      canEdit: "boolean",
    });
    const tpl = obj(t.json);
    expect(tpl.version).toBe(1);
    expect(tpl.status).toBe("active");
    const replay = must(
      await owner.post("/documents/templates", body, { idempotencyKey: key }),
      "2xx",
      "saveDocumentTemplate",
      "owner",
      "create replay",
    );
    expect(obj(replay.json).id, "same key, same template").toBe(tpl.id);
    const all = await owner.get("/documents/templates");
    expect(
      list(obj(all.json).templates).filter((x) => x.title === title),
      "no duplicate",
    ).toHaveLength(1);

    const same = must(
      await owner.post("/documents/templates", { ...body, templateId: tpl.id }),
      "2xx",
      "saveDocumentTemplate",
      "owner",
      "save unchanged",
    );
    expect(obj(same.json).version, "an unchanged save is not a new version").toBe(1);
    const changed = must(
      await owner.post("/documents/templates", {
        ...body,
        templateId: tpl.id,
        body: `${BODY} Updated.`,
      }),
      "2xx",
      "saveDocumentTemplate",
      "owner",
      "save changed text",
    );
    expect(obj(changed.json).version, "changed text is a new version").toBe(2);

    const arch = must(
      await owner.post("/documents/templates", {
        ...body,
        templateId: tpl.id,
        body: `${BODY} Updated.`,
        status: "archived",
      }),
      "2xx",
      "saveDocumentTemplate",
      "owner",
      "archive",
    );
    expect(obj(arch.json).status).toBe("archived");
    const active = await owner.get("/documents/templates");
    expect(
      list(obj(active.json).templates).map((x) => x.id),
      "archived is hidden by default",
    ).not.toContain(tpl.id);
    const withArchived = await owner.get("/documents/templates", {
      query: { includeArchived: true },
    });
    expect(list(obj(withArchived.json).templates).map((x) => x.id)).toContain(tpl.id);
    const restored = must(
      await owner.post("/documents/templates", {
        ...body,
        templateId: tpl.id,
        body: `${BODY} Updated.`,
        status: "active",
      }),
      "2xx",
      "saveDocumentTemplate",
      "owner",
      "reactivate",
    );
    expect(obj(restored.json).status).toBe("active");
  });

  test("template validation", async ({ as }) => {
    const owner = await as("owner");
    const bad: [string, Rec][] = [
      ["unknown kind", template({ kind: "contract" })],
      ["title too short", template({ title: "ab" })],
      ["title over 80", template({ title: "t".repeat(81) })],
      ["body too short", template({ body: "short" })],
      ["body over 20,000", template({ body: "b".repeat(20001) })],
      ["validity 0 months", template({ validForMonths: 0 })],
      ["validity 61 months", template({ validForMonths: 61 })],
      ["fractional validity", template({ validForMonths: 1.5 })],
      ["unknown status", template({ status: "deleted" })],
    ];
    for (const [what, b] of bad)
      must(
        await owner.post("/documents/templates", b),
        "4xx",
        "saveDocumentTemplate",
        "owner",
        what,
        b,
      );
    must(
      await owner.post("/documents/templates", { kind: "waiver" }),
      "4xx",
      "saveDocumentTemplate",
      "owner",
      "missing fields",
    );
    must(
      await owner.post("/documents/templates", template({ templateId: "nope" })),
      "4xx",
      "saveDocumentTemplate",
      "owner",
      "bad template id",
    );
    const real = await newTemplate(owner);
    must(
      await owner.post("/documents/templates", template({ templateId: ghost(str(real.id)) })),
      404,
      "saveDocumentTemplate",
      "owner",
      "unknown template id",
    );
    must(
      await owner.post("/documents/templates", template({ validForMonths: null })),
      "2xx",
      "saveDocumentTemplate",
      "owner",
      "no expiry is allowed",
    );
  });

  test("role matrix and tenant isolation", async ({ as, tenantB }) => {
    for (const p of SEND_ROLES)
      must(
        await (await as(p)).get("/documents/templates"),
        "2xx",
        "documentTemplates",
        p,
        "list templates",
      );
    await refused(
      as,
      notIn(SEND_ROLES),
      (c) => c.get("/documents/templates"),
      "documentTemplates",
      "list templates",
    );
    await refused(
      as,
      notIn(TEMPLATE_ROLES),
      (c) => c.post("/documents/templates", template()),
      "saveDocumentTemplate",
      "save a template",
      template(),
    );
    const t = await newTemplate(await as("owner"));
    must(
      await tenantB.post("/documents/templates", template({ templateId: t.id })),
      404,
      "saveDocumentTemplate",
      "tenantB",
      "tenant B edits A's template",
      undefined,
      "isolation",
    );
    const bl = await tenantB.get("/documents/templates", { query: { includeArchived: true } });
    expect(
      list(obj(bl.json).templates).map((x) => x.id),
      "A's templates are not B's",
    ).not.toContain(t.id);
  });
});

test.describe("documents: signature requests", () => {
  test("send, view, sign: immutable evidence with a hashed device hint", async ({ as }) => {
    const w = await world(as);
    test.skip(!w.adam, "no child");
    const owner = await as("owner");
    const g = await as("guardian");
    const t = await newTemplate(owner);
    const sent = must(
      await send(owner, str(t.id), [w.adam!], {}),
      "2xx",
      "sendForSignature",
      "owner",
      "send",
    );
    shape(sent, "sendForSignature", "owner", { sent: "array", skipped: "array" });
    expect(sentIds(sent)).toHaveLength(1);
    const id = sentIds(sent)[0]!;
    expect(id).toMatch(/^sig_/);
    const req0 = list(obj(sent.json).sent)[0]!;
    expect(req0.status).toBe("pending");
    expect(req0.templateVersion).toBe(1);

    const dup = must(
      await send(owner, str(t.id), [w.adam!]),
      "2xx",
      "sendForSignature",
      "owner",
      "send again",
    );
    expect(sentIds(dup), "one open request per template and athlete").toHaveLength(0);
    expect(
      list(obj(dup.json).skipped)
        .map((s) => s.reason)
        .join(),
    ).toMatch(/already/i);

    // The signer's view carries the filled text and the document hash.
    const view = must(
      await g.get(`/documents/signature-requests/${id}`),
      "2xx",
      "signatureRequest",
      "guardian",
      "signer opens the form",
    );
    shape(view, "signatureRequest", "guardian", {
      text: "string",
      documentHash: "string",
      signerName: "object",
      status: "string",
      effectiveStatus: "string",
    });
    expect(str(obj(view.json).text)).not.toContain("{athlete}");
    expect(str(obj(view.json).text)).not.toContain("{academy}");
    expect(obj(view.json).signBlocked ?? null).toBeNull();
    const nm = obj(obj(view.json).signerName);
    const typed = `${str(nm.firstName)} ${str(nm.lastName)}`.trim();
    const hint = `sentinel-device-${randomUUID().slice(0, 8)}-never-printed`;

    const sign = (b: Rec, k?: string) =>
      g.put(`/documents/signature-requests/${id}/sign`, b, k ? { idempotencyKey: k } : undefined);
    must(
      await sign({ typedName: typed, drawnSvgPath: SIGN_PATH, agreed: false }),
      "4xx",
      "signDocument",
      "guardian",
      "not agreed",
    );
    must(
      await sign({ typedName: "Wrong Person", drawnSvgPath: SIGN_PATH, agreed: true }),
      "4xx",
      "signDocument",
      "guardian",
      "typed name does not match the account",
    );
    must(
      await sign({ typedName: typed, drawnSvgPath: "", agreed: true }),
      "4xx",
      "signDocument",
      "guardian",
      "no drawn signature",
    );
    must(
      await sign({ typedName: typed, drawnSvgPath: "M 1 1", agreed: true }),
      "4xx",
      "signDocument",
      "guardian",
      "too few points",
    );
    must(
      await sign({ typedName: typed, drawnSvgPath: "<script>alert(1)</script>", agreed: true }),
      "4xx",
      "signDocument",
      "guardian",
      "script instead of a path",
    );
    must(
      await sign({ typedName: typed, drawnSvgPath: `M ${"1 ".repeat(30000)}`, agreed: true }),
      "4xx",
      "signDocument",
      "guardian",
      "oversize path",
    );
    must(await sign({ typedName: typed }), "4xx", "signDocument", "guardian", "missing fields");
    expect(
      obj((await g.get(`/documents/signature-requests/${id}`)).json).status,
      "failed attempts sign nothing",
    ).toBe("pending");

    const sk = randomUUID();
    const body = { typedName: typed, drawnSvgPath: SIGN_PATH, agreed: true, deviceHint: hint };
    const signed = must(await sign(body, sk), "2xx", "signDocument", "guardian", "sign", {
      ...body,
      deviceHint: "[hint]",
    });
    expect(obj(signed.json).status).toBe("signed");
    const sig = obj(obj(signed.json).signature);
    expect(sig.typedName).toBe(typed);
    expect(str(sig.documentHash)).toMatch(/^[0-9a-f]{64}$/);
    expect(signed.text, "the raw device hint is never returned").not.toContain(hint);
    const replay = must(await sign(body, sk), "2xx", "signDocument", "guardian", "sign replay");
    expect(obj(obj(replay.json).signature).signedAt, "same key, same signature").toBe(sig.signedAt);

    // The signed copy: a PDF for the signer and staff, a refusal before signing.
    const pdf = must(
      await g.get(`/documents/signature-requests/${id}/pdf`),
      "2xx",
      "signedFormPdf",
      "guardian",
      "signer downloads the signed PDF",
    );
    expect(obj(pdf.json).contentType).toBe("application/pdf");
    expect(
      Buffer.from(str(obj(pdf.json).content), "base64")
        .subarray(0, 5)
        .toString("latin1"),
    ).toBe("%PDF-");
    must(
      await g.get(`/documents/signature-requests/${id}/pdf?lang=fr`),
      "4xx",
      "signedFormPdf",
      "guardian",
      "unknown language",
    );
    must(
      await owner.get(`/documents/signature-requests/${id}/pdf?lang=ar`),
      "2xx",
      "signedFormPdf",
      "owner",
      "staff download the Arabic copy",
    );

    // Immutable: signed cannot be signed, declined, cancelled or re-sent while valid.
    must(await sign(body), 412, "signDocument", "guardian", "sign twice");
    must(
      await g.put(`/documents/signature-requests/${id}/decline`, { reason: "changed my mind" }),
      412,
      "declineSignature",
      "guardian",
      "decline a signed form",
    );
    must(
      await owner.put(`/documents/signature-requests/${id}/cancel`),
      412,
      "cancelSignatureRequest",
      "owner",
      "withdraw a signed form",
    );
    const after = await owner.get(`/documents/signature-requests/${id}`);
    expect(obj(obj(after.json).signature).documentHash, "evidence unchanged").toBe(
      sig.documentHash,
    );
    const stats = list(obj((await owner.get("/documents/templates")).json).templates).find(
      (x) => x.id === t.id,
    );
    expect(obj(stats?.stats).signed, "template stats count the signature").toBeGreaterThanOrEqual(
      1,
    );
  });

  test("a new template version does not rewrite what was already sent", async ({ as }) => {
    const w = await world(as);
    test.skip(!w.adam, "no child");
    const owner = await as("owner");
    const t = await newTemplate(owner);
    const sent = await send(owner, str(t.id), [w.adam!]);
    const id = sentIds(sent)[0];
    test.skip(!id, "could not send");
    await owner.post(
      "/documents/templates",
      template({
        templateId: t.id,
        title: str(t.title),
        body: `${BODY} A completely different second version of the terms.`,
      }),
    );
    const r = await owner.get(`/documents/signature-requests/${id}`);
    expect(obj(r.json).templateVersion, "the request keeps the version it was sent with").toBe(1);
    expect(str(obj(r.json).text)).not.toContain("completely different");
  });

  test("decline and cancel paths", async ({ as }) => {
    const w = await world(as);
    test.skip(!w.adam, "no child");
    const owner = await as("owner");
    const g = await as("guardian");
    const t = await newTemplate(owner);
    const a = sentIds(await send(owner, str(t.id), [w.adam!]))[0];
    test.skip(!a, "could not send");
    must(
      await g.put(`/documents/signature-requests/${a}/decline`, { reason: "no" }),
      "4xx",
      "declineSignature",
      "guardian",
      "reason too short",
    );
    const d = must(
      await g.put(`/documents/signature-requests/${a}/decline`, {
        reason: "We do not agree with clause 3",
      }),
      "2xx",
      "declineSignature",
      "guardian",
      "decline",
    );
    expect(obj(d.json).status).toBe("declined");
    expect(obj(d.json).declineReason).toBe("We do not agree with clause 3");
    must(
      await g.put(`/documents/signature-requests/${a}/decline`, { reason: "again again" }),
      412,
      "declineSignature",
      "guardian",
      "decline twice",
    );
    must(
      await g.put(`/documents/signature-requests/${a}/sign`, {
        typedName: "x y",
        drawnSvgPath: SIGN_PATH,
        agreed: true,
      }),
      412,
      "signDocument",
      "guardian",
      "sign a declined form",
    );

    // A declined request no longer blocks a re-send; then the academy withdraws it.
    const b = sentIds(await send(owner, str(t.id), [w.adam!]))[0];
    expect(b, "a declined request can be sent again").toBeTruthy();
    must(
      await g.put(`/documents/signature-requests/${b}/cancel`),
      "4xx",
      "cancelSignatureRequest",
      "guardian",
      "families cannot withdraw",
    );
    const c = must(
      await owner.put(`/documents/signature-requests/${b}/cancel`),
      "2xx",
      "cancelSignatureRequest",
      "owner",
      "withdraw",
    );
    expect(obj(c.json).status).toBe("cancelled");
    const c2 = must(
      await owner.put(`/documents/signature-requests/${b}/cancel`),
      "2xx",
      "cancelSignatureRequest",
      "owner",
      "withdraw twice is a no-op",
    );
    expect(obj(c2.json).status).toBe("cancelled");
    must(
      await g.put(`/documents/signature-requests/${b}/sign`, {
        typedName: "x y",
        drawnSvgPath: SIGN_PATH,
        agreed: true,
      }),
      412,
      "signDocument",
      "guardian",
      "sign a withdrawn form",
    );
  });

  test("send validation and archived templates", async ({ as }) => {
    const w = await world(as);
    test.skip(!w.adam, "no child");
    const owner = await as("owner");
    const t = await newTemplate(owner);
    const id = str(t.id);
    must(await send(owner, id, []), "4xx", "sendForSignature", "owner", "no athletes");
    must(
      await send(
        owner,
        id,
        Array.from({ length: 201 }, () => w.adam!),
      ),
      "4xx",
      "sendForSignature",
      "owner",
      "more than 200 athletes",
    );
    must(
      await send(owner, id, [w.adam!], { dueOn: "2020-01-01" }),
      "4xx",
      "sendForSignature",
      "owner",
      "due date in the past",
    );
    must(
      await send(owner, id, [w.adam!], { dueOn: "next week" }),
      "4xx",
      "sendForSignature",
      "owner",
      "due date not a date",
    );
    must(
      await send(owner, "nope", [w.adam!]),
      "4xx",
      "sendForSignature",
      "owner",
      "bad template id",
    );
    must(
      await send(owner, ghost(id), [w.adam!]),
      404,
      "sendForSignature",
      "owner",
      "unknown template",
    );
    must(
      await owner.post("/documents/signature-requests", { athleteIds: [w.adam] }),
      "4xx",
      "sendForSignature",
      "owner",
      "missing templateId",
    );
    const miss = must(
      await send(owner, id, [ghost(w.adam!)]),
      "2xx",
      "sendForSignature",
      "owner",
      "unknown athlete is skipped, not an error",
    );
    expect(list(obj(miss.json).skipped)).toHaveLength(1);
    expect(sentIds(miss)).toHaveLength(0);
    await owner.post(
      "/documents/templates",
      template({ templateId: id, title: str(t.title), status: "archived" }),
    );
    must(
      await send(owner, id, [w.adam!]),
      412,
      "sendForSignature",
      "owner",
      "an archived form cannot be sent",
    );
  });

  test("who can send, read, sign and cancel", async ({ as }) => {
    const w = await world(as);
    test.skip(!w.adam, "no child");
    const owner = await as("owner");
    const t = await newTemplate(owner);
    await refused(
      as,
      notIn(SEND_ROLES),
      (c) => c.post("/documents/signature-requests", { templateId: t.id, athleteIds: [w.adam] }),
      "sendForSignature",
      "send a form",
    );
    const id = sentIds(await send(owner, str(t.id), [w.adam!]))[0];
    if (!id) throw new Error("could not send a signature request");
    for (const p of SEND_ROLES)
      must(
        await (await as(p)).get(`/documents/signature-requests/${id}`),
        "2xx",
        "signatureRequest",
        p,
        "staff read a request",
      );
    await refused(
      as,
      ["coach", "finance", "medical", "athlete"],
      (c) => c.get(`/documents/signature-requests/${id}`),
      "signatureRequest",
      "read a request addressed to someone else",
    );
    const staffSign = await owner.put(`/documents/signature-requests/${id}/sign`, {
      typedName: "Reem Aziz",
      drawnSvgPath: SIGN_PATH,
      agreed: true,
    });
    must(staffSign, [403, 412], "signDocument", "owner", "staff cannot sign a family's form");
    await refused(
      as,
      ["coach", "finance", "medical", "athlete"],
      (c) =>
        c.put(`/documents/signature-requests/${id}/sign`, {
          typedName: "x y",
          drawnSvgPath: SIGN_PATH,
          agreed: true,
        }),
      "signDocument",
      "sign a form addressed to someone else",
    );
    await refused(
      as,
      notIn(SEND_ROLES),
      (c) => c.put(`/documents/signature-requests/${id}/cancel`),
      "cancelSignatureRequest",
      "cancel a request",
    );
    must(
      await owner.get(`/documents/signature-requests/${ghost(id)}`),
      404,
      "signatureRequest",
      "owner",
      "unknown request",
    );
    must(
      await owner.get("/documents/signature-requests/nope"),
      "4xx",
      "signatureRequest",
      "owner",
      "bad request id",
    );
    for (const p of SEND_ROLES)
      must(
        await (await as(p)).get("/documents/signature-requests"),
        "2xx",
        "signatureRequests",
        p,
        "staff list",
      );
    const mine = list(
      obj((await (await as("guardian")).get("/documents/signature-requests")).json).requests,
    );
    expect(
      mine.map((r) => r.id),
      "the signer sees their request",
    ).toContain(id);
    const other = list(
      obj((await (await as("coach")).get("/documents/signature-requests")).json).requests,
    );
    expect(
      other.map((r) => r.id),
      "other roles do not see it",
    ).not.toContain(id);
  });

  test("list filters narrow the result", async ({ as }) => {
    const w = await world(as);
    test.skip(!w.adam, "no child");
    const owner = await as("owner");
    const t = await newTemplate(owner);
    const id = sentIds(await send(owner, str(t.id), [w.adam!]))[0];
    test.skip(!id, "could not send");
    const byTemplate = await owner.get("/documents/signature-requests", {
      query: { templateId: str(t.id) },
    });
    expect(list(obj(byTemplate.json).requests).map((r) => r.id)).toEqual([id]);
    const pending = await owner.get("/documents/signature-requests", {
      query: { status: "pending", athleteId: w.adam! },
    });
    expect(list(obj(pending.json).requests).map((r) => r.id)).toContain(id);
    const signed = await owner.get("/documents/signature-requests", {
      query: { status: "signed", templateId: str(t.id) },
    });
    expect(list(obj(signed.json).requests)).toHaveLength(0);
    must(
      await owner.get("/documents/signature-requests", { query: { status: "nonsense" } }),
      noServerError,
      "signatureRequests",
      "owner",
      "unknown status filter",
    );
    must(
      await owner.get("/documents/signature-requests", { query: { templateId: "nope" } }),
      noServerError,
      "signatureRequests",
      "owner",
      "bad template filter",
    );
  });

  test("tenant B cannot see or touch A's requests", async ({ as, tenantB }) => {
    const w = await world(as);
    test.skip(!w.adam, "no child");
    const owner = await as("owner");
    const t = await newTemplate(owner);
    const id = sentIds(await send(owner, str(t.id), [w.adam!]))[0];
    test.skip(!id, "could not send");
    must(
      await tenantB.get(`/documents/signature-requests/${id}`),
      404,
      "signatureRequest",
      "tenantB",
      "read",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/documents/signature-requests/${id}/cancel`),
      404,
      "cancelSignatureRequest",
      "tenantB",
      "cancel",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/documents/signature-requests/${id}/decline`, {
        reason: "not yours to decline",
      }),
      404,
      "declineSignature",
      "tenantB",
      "decline",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/documents/signature-requests/${id}/sign`, {
        typedName: "a b",
        drawnSvgPath: SIGN_PATH,
        agreed: true,
      }),
      404,
      "signDocument",
      "tenantB",
      "sign",
      undefined,
      "isolation",
    );
    must(
      await send(tenantB, str(t.id), [w.adam!]),
      404,
      "sendForSignature",
      "tenantB",
      "send A's template to A's athlete",
      undefined,
      "isolation",
    );
    const bl = await tenantB.get("/documents/signature-requests", {
      query: { tenantId: "ignored" },
    });
    expect(list(obj(bl.json).requests).map((r) => r.id)).not.toContain(id);
    const bq = await tenantB.get("/documents/queue");
    must(bq, (s) => s === 200 || s === 403, "documentQueue", "tenantB", "B's queue");
    const mineB = await tenantB.get("/documents/mine");
    expect(JSON.stringify(mineB.json)).not.toContain(w.adam!);
  });
});

test.describe("documents: review queue and document files", () => {
  test("queue is for documents.manage; filters and counts agree", async ({ as }) => {
    for (const p of REVIEW_ROLES) {
      const r = must(
        await (await as(p)).get("/documents/queue"),
        "2xx",
        "documentQueue",
        p,
        "queue",
      );
      shape(r, "documentQueue", p, { rows: "array", counts: "object", canReview: "boolean" });
    }
    await refused(
      as,
      notIn(REVIEW_ROLES),
      (c) => c.get("/documents/queue"),
      "documentQueue",
      "read the review queue",
    );
    const owner = await as("owner");
    const all = obj((await owner.get("/documents/queue", { query: { state: "all" } })).json);
    const counts = obj(all.counts);
    for (const state of ["pending", "rejected", "verified"]) {
      const r = await owner.get("/documents/queue", { query: { state } });
      const rows = list(obj(r.json).rows);
      expect(rows.length, `${state} filter matches counts.${state}`).toBe(Number(counts[state]));
      for (const row of rows) expect(row.state).toBe(state);
    }
    const exp = await owner.get("/documents/queue", { query: { expiring: true } });
    for (const row of list(obj(exp.json).rows))
      expect(["expiring", "expired"]).toContain(str(row.status));
    must(
      await owner.get("/documents/queue", { query: { athleteId: "nope" } }),
      noServerError,
      "documentQueue",
      "owner",
      "bad athlete filter",
    );
  });

  test("the family's document list and its action count", async ({ as }) => {
    const r = must(
      await (await as("guardian")).get("/documents/mine"),
      "2xx",
      "myDocuments",
      "guardian",
      "mine",
    );
    shape(r, "myDocuments", "guardian", {
      children: "array",
      signatures: "array",
      actionCount: "number",
    });
    const rejected = list(obj(r.json).children)
      .flatMap((c) => list(c.documents))
      .filter((d) => d.state === "rejected").length;
    const blocked = list(obj(r.json).signatures).filter(
      (s) => (s.signBlocked ?? null) === null,
    ).length;
    expect(obj(r.json).actionCount, "action count = rejected documents + signable forms").toBe(
      rejected + blocked,
    );
    for (const p of ALL)
      must(
        await (await as(p)).get("/documents/mine"),
        "2xx",
        "myDocuments",
        p,
        "mine never errors",
      );
    const coach = await (await as("coach")).get("/documents/mine");
    expect(list(obj(coach.json).children), "no children, no documents").toHaveLength(0);
  });

  test("reject with a reason, family re-uploads, it returns to pending", async ({ as }) => {
    const owner = await as("owner");
    const g = await as("guardian");
    const q = await owner.get("/documents/queue", { query: { state: "pending" } });
    const row = list(obj(q.json).rows).find((r) => r.state === "pending");
    const mine = list(obj((await g.get("/documents/mine")).json).children).flatMap((c) =>
      list(c.documents),
    );
    const doc = row && mine.find((d) => d.id === row.id) ? row : undefined;
    test.skip(!row, "no pending document in the queue");
    const id = str(row!.id);

    must(
      await owner.put(`/documents/${id}/reject`, { reason: "no" }),
      "4xx",
      "rejectDocument",
      "owner",
      "reason too short",
    );
    must(
      await owner.put(`/documents/${id}/reject`, { reason: "r".repeat(301) }),
      "4xx",
      "rejectDocument",
      "owner",
      "reason too long",
    );
    must(
      await owner.put("/documents/nope/reject", { reason: "Photo is blurry" }),
      "4xx",
      "rejectDocument",
      "owner",
      "bad id",
    );
    must(
      await owner.put(`/documents/${ghost(id)}/reject`, { reason: "Photo is blurry" }),
      404,
      "rejectDocument",
      "owner",
      "unknown document",
    );
    await refused(
      as,
      notIn(REVIEW_ROLES),
      (c) => c.put(`/documents/${id}/reject`, { reason: "Photo is blurry" }),
      "rejectDocument",
      "reject a document",
    );

    const key = randomUUID();
    const rej = must(
      await owner.put(
        `/documents/${id}/reject`,
        { reason: "Photo is blurry, please retake" },
        { idempotencyKey: key },
      ),
      "2xx",
      "rejectDocument",
      "owner",
      "reject",
    );
    expect(obj(rej.json).state).toBe("rejected");
    expect(obj(obj(rej.json).rejection).reason).toBe("Photo is blurry, please retake");
    const replay = must(
      await owner.put(
        `/documents/${id}/reject`,
        { reason: "Photo is blurry, please retake" },
        { idempotencyKey: key },
      ),
      "2xx",
      "rejectDocument",
      "owner",
      "reject replay",
    );
    expect(obj(obj(replay.json).rejection).rejectedAt, "same key, same decision").toBe(
      obj(obj(rej.json).rejection).rejectedAt,
    );

    if (doc) {
      const seen = list(obj((await g.get("/documents/mine")).json).children)
        .flatMap((c) => list(c.documents))
        .find((d) => d.id === id);
      expect(seen?.state).toBe("rejected");
      // Re-upload and attach: back to the review queue, rejection cleared.
      const bytes = Buffer.from(`%PDF-1.4\n% e2e ${randomUUID()}\n%%EOF\n`);
      const rq = must(
        await g.post("/files/uploads", {
          purpose: "document",
          name: `${unique("doc")}.pdf`,
          mime: "application/pdf",
          sizeBytes: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        }),
        "2xx",
        "requestUpload",
        "guardian",
        "request upload",
      );
      const fid = str(obj(obj(rq.json).file).id);
      must(
        await g.put(`/documents/${id}/file`, { fileId: fid }),
        412,
        "attachDocumentFile",
        "guardian",
        "attach a file that is still pending",
      );
      const up = await fetch(str(obj(rq.json).uploadUrl), {
        method: "PUT",
        body: new Uint8Array(bytes),
        headers: { "content-type": "application/pdf" },
      });
      expect(up.status).toBeLessThan(300);
      must(await g.put(`/files/${fid}/complete`), "2xx", "completeUpload", "guardian", "complete");
      await refused(
        as,
        ["coach", "finance", "medical", "athlete", "branchManager"],
        (c) => c.put(`/documents/${id}/file`, { fileId: fid }),
        "attachDocumentFile",
        "attach a file to a family's document",
      );
      const att = must(
        await g.put(`/documents/${id}/file`, { fileId: fid }),
        "2xx",
        "attachDocumentFile",
        "guardian",
        "attach",
      );
      expect(obj(att.json).state, "a new copy goes back to review").toBe("pending");
      expect(obj(att.json).rejection ?? null).toBeNull();
      expect(obj(att.json).fileId).toBe(fid);
    }
  });

  test("a verified document cannot be rejected", async ({ as }) => {
    const owner = await as("owner");
    const q = await owner.get("/documents/queue", { query: { state: "verified" } });
    const row = list(obj(q.json).rows)[0];
    test.skip(!row, "no verified document in the seed");
    must(
      await owner.put(`/documents/${row!.id}/reject`, { reason: "Please send a new copy" }),
      412,
      "rejectDocument",
      "owner",
      "reject a verified document",
    );
  });

  test("attach validation and isolation", async ({ as, tenantB }) => {
    const g = await as("guardian");
    const owner = await as("owner");
    const row = list(obj((await owner.get("/documents/queue")).json).rows)[0];
    test.skip(!row, "no documents");
    const id = str(row!.id);
    must(
      await g.put(`/documents/${id}/file`, {}),
      "4xx",
      "attachDocumentFile",
      "guardian",
      "missing fileId",
    );
    must(
      await g.put(`/documents/${id}/file`, { fileId: "nope" }),
      "4xx",
      "attachDocumentFile",
      "guardian",
      "bad file id",
    );
    must(
      await g.put("/documents/nope/file", { fileId: "fil_x" }),
      "4xx",
      "attachDocumentFile",
      "guardian",
      "bad document id",
    );
    must(
      await tenantB.put(`/documents/${id}/file`, { fileId: ghost(id).replace(/^[a-z]+_/, "fil_") }),
      (s) => s >= 400 && s < 500,
      "attachDocumentFile",
      "tenantB",
      "tenant B attaches to A's document",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/documents/${id}/reject`, { reason: "not your document" }),
      (s) => s === 403 || s === 404,
      "rejectDocument",
      "tenantB",
      "tenant B rejects A's document",
      undefined,
      "isolation",
    );
    const bq = await tenantB.get("/documents/queue");
    if (bq.ok) expect(list(obj(bq.json).rows).map((r) => r.id)).not.toContain(id);
  });

  test("expiry reminders: staff only, and running twice sends nothing new", async ({ as }) => {
    await refused(
      as,
      notIn(REVIEW_ROLES),
      (c) => c.post("/documents/reminders/run"),
      "runExpiryReminders",
      "run expiry reminders",
    );
    const owner = await as("owner");
    const first = must(
      await owner.post("/documents/reminders/run"),
      "2xx",
      "runExpiryReminders",
      "owner",
      "run",
    );
    shape(first, "runExpiryReminders", "owner", { sent: "number", documents: "number" });
    const second = must(
      await owner.post("/documents/reminders/run"),
      "2xx",
      "runExpiryReminders",
      "owner",
      "run again",
    );
    expect(obj(second.json).documents, "each threshold is sent once").toBe(0);
  });
});
