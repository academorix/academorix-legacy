import { createHash, randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";

const SVC = "files";
type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => asRecord(v);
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
 * Files scenarios (services/platform/files): signed-URL uploads (PDF / images, <= 10 MB), a scan state
 * machine (pending -> scanning -> clean), and download rules: the uploader, readers the owning
 * service granted, or `documents.manage` staff for purpose "document". Locally the scan is the
 * deterministic EICAR check (services/platform/files/src/modules/files/actions/scan.action.ts) run through a Pub/Sub subscription, so a fresh
 * file is "scanning" for a moment and a download then answers 412 until it is clean.
 * Bytes go straight to the signed URL (not through the API client).
 */
const ghost = (id: string): string => id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");

const pdf = (marker = "e2e"): Buffer =>
  Buffer.from(`%PDF-1.4\n% ${marker} ${randomUUID()}\n%%EOF\n`);
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const declare = (b: Buffer, over: Rec = {}): Rec => ({
  purpose: "message",
  name: `${unique("scan")}.pdf`,
  mime: "application/pdf",
  sizeBytes: b.length,
  sha256: sha(b),
  ...over,
});

async function putBytes(url: string, b: Buffer): Promise<number> {
  const res = await fetch(url, {
    method: "PUT",
    body: new Uint8Array(b),
    headers: { "content-type": "application/pdf" },
  });
  return res.status;
}

/** request -> upload -> complete; returns the file id. */
async function upload(
  c: ApiClient,
  who: string,
  over: Rec = {},
): Promise<{ id: string; bytes: Buffer }> {
  const bytes = pdf();
  const req = declare(bytes, over);
  const r = must(
    await c.post("/files/uploads", req),
    "2xx",
    "requestUpload",
    who,
    "request upload",
    req,
  );
  const id = str(obj(obj(r.json).file).id);
  const status = await putBytes(str(obj(r.json).uploadUrl), bytes);
  expect(status, "the signed upload URL accepts the bytes").toBeLessThan(300);
  must(await c.put(`/files/${id}/complete`), "2xx", "completeUpload", who, "complete");
  return { id, bytes };
}

test.describe("files: upload and download", () => {
  test("request, upload, complete, scan, download: the bytes round-trip", async ({ as }) => {
    const g = await as("guardian");
    const bytes = pdf("roundtrip");
    const key = randomUUID();
    const req = declare(bytes);
    const r = must(
      await g.post("/files/uploads", req, { idempotencyKey: key }),
      "2xx",
      "requestUpload",
      "guardian",
      "request",
      req,
    );
    shape(r, "requestUpload", "guardian", {
      file: "object",
      uploadUrl: "string",
      expiresAt: "string",
    });
    const f = obj(obj(r.json).file);
    expect(str(f.id)).toMatch(/^fil_/);
    expect(f.status).toBe("pending");
    expect(f.url, "a URL is minted per read, never stored").toBeNull();
    expect(f.name).toBe(req.name);
    const replay = must(
      await g.post("/files/uploads", req, { idempotencyKey: key }),
      "2xx",
      "requestUpload",
      "guardian",
      "request replay",
    );
    expect(obj(obj(replay.json).file).id, "same key, one file row").toBe(f.id);

    must(
      await g.put(`/files/${f.id}/complete`),
      412,
      "completeUpload",
      "guardian",
      "complete before the bytes are uploaded",
    );
    must(
      await g.get(`/files/${f.id}/download`),
      412,
      "downloadUrl",
      "guardian",
      "download a file that is not clean yet",
    );

    expect(
      await putBytes(str(obj(r.json).uploadUrl), bytes),
      "bytes accepted by the signed URL",
    ).toBeLessThan(300);
    const done = must(
      await g.put(`/files/${f.id}/complete`),
      "2xx",
      "completeUpload",
      "guardian",
      "complete",
    );
    expect(["scanning", "clean"]).toContain(str(obj(done.json).status));
    const again = must(
      await g.put(`/files/${f.id}/complete`),
      "2xx",
      "completeUpload",
      "guardian",
      "complete twice",
    );
    expect(["scanning", "clean"], "a second complete changes nothing").toContain(
      str(obj(again.json).status),
    );

    await expect
      .poll(async () => (await g.get(`/files/${f.id}/download`)).status, {
        message: "the scan marks the file clean",
        timeout: 30_000,
      })
      .toBe(200);
    const dl = await g.get(`/files/${f.id}/download`);
    shape(dl, "downloadUrl", "guardian", { url: "string", expiresAt: "string", file: "object" });
    expect(obj(obj(dl.json).file).status).toBe("clean");
    const fetched = await fetch(str(obj(dl.json).url));
    expect(fetched.status).toBe(200);
    expect(
      Buffer.from(await fetched.arrayBuffer()).equals(bytes),
      "downloaded bytes equal uploaded bytes",
    ).toBe(true);
  });

  test("only the uploader reads a message file; staff read document files", async ({
    as,
    tenantB,
  }) => {
    const g = await as("guardian");
    const msg = await upload(g, "guardian", { purpose: "message" });
    const doc = await upload(g, "guardian", { purpose: "document" });
    for (const f of [msg, doc])
      await expect
        .poll(async () => (await g.get(`/files/${f.id}/download`)).status, { timeout: 30_000 })
        .toBe(200);

    await refused(
      as,
      notIn(["guardian"]),
      (c) => c.get(`/files/${msg.id}/download`),
      "downloadUrl",
      "download someone else's message file",
    );
    for (const p of ["owner", "admin", "frontDesk"] as PersonaKey[])
      must(
        await (await as(p)).get(`/files/${doc.id}/download`),
        "2xx",
        "downloadUrl",
        p,
        "documents.manage staff read document files",
      );
    await refused(
      as,
      ["coach", "finance", "medical", "athlete", "branchManager"],
      (c) => c.get(`/files/${doc.id}/download`),
      "downloadUrl",
      "download a document file without documents.manage",
    );
    must(
      await tenantB.get(`/files/${doc.id}/download`),
      404,
      "downloadUrl",
      "tenantB",
      "tenant B downloads A's file",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/files/${doc.id}/complete`),
      404,
      "completeUpload",
      "tenantB",
      "tenant B completes A's upload",
      undefined,
      "isolation",
    );
  });

  test("only the uploader completes an upload", async ({ as }) => {
    const g = await as("guardian");
    const bytes = pdf();
    const r = await g.post("/files/uploads", declare(bytes));
    const id = str(obj(obj(r.json).file).id);
    test.skip(!id, "no file");
    await putBytes(str(obj(r.json).uploadUrl), bytes);
    await refused(
      as,
      notIn(["guardian"]),
      (c) => c.put(`/files/${id}/complete`),
      "completeUpload",
      "complete another user's upload",
    );
    must(
      await g.put(`/files/${ghost(id)}/complete`),
      404,
      "completeUpload",
      "guardian",
      "complete an unknown file",
    );
    must(
      await g.get(`/files/${ghost(id)}/download`),
      404,
      "downloadUrl",
      "guardian",
      "download an unknown file",
    );
  });

  test("a size that does not match the declaration is rejected", async ({ as }) => {
    const g = await as("guardian");
    const bytes = pdf();
    const r = await g.post("/files/uploads", declare(bytes, { sizeBytes: bytes.length + 50 }));
    must(r, "2xx", "requestUpload", "guardian", "request");
    const id = str(obj(obj(r.json).file).id);
    await putBytes(str(obj(r.json).uploadUrl), bytes);
    must(
      await g.put(`/files/${id}/complete`),
      "4xx",
      "completeUpload",
      "guardian",
      "declared size differs from the object",
    );
    must(
      await g.get(`/files/${id}/download`),
      "4xx",
      "downloadUrl",
      "guardian",
      "a rejected upload is not downloadable",
    );
  });
});

test.describe("files: validation", () => {
  test("every bad upload request is a 4xx", async ({ as }) => {
    const g = await as("guardian");
    const b = pdf();
    const bad: [string, Rec][] = [
      ["unknown purpose", declare(b, { purpose: "avatar" })],
      ["name with a slash", declare(b, { name: "a/b.pdf" })],
      ["empty name", declare(b, { name: "  " })],
      ["name over 120", declare(b, { name: `${"n".repeat(121)}.pdf` })],
      ["executable type", declare(b, { mime: "application/x-msdownload" })],
      ["html type", declare(b, { mime: "text/html" })],
      ["zero bytes", declare(b, { sizeBytes: 0 })],
      ["negative size", declare(b, { sizeBytes: -5 })],
      ["over 10 MB", declare(b, { sizeBytes: 10 * 1024 * 1024 + 1 })],
      ["malformed hash", declare(b, { sha256: "xyz" })],
      ["size as a string", declare(b, { sizeBytes: "10" })],
      ["fractional size", declare(b, { sizeBytes: 10.5 })],
    ];
    for (const [what, body] of bad)
      must(await g.post("/files/uploads", body), "4xx", "requestUpload", "guardian", what, body);
    must(
      await g.post("/files/uploads", { purpose: "message" }),
      "4xx",
      "requestUpload",
      "guardian",
      "missing fields",
    );
    must(
      await g.call("POST", "/files/uploads", { rawBody: "not json" }),
      "4xx",
      "requestUpload",
      "guardian",
      "malformed JSON",
    );
    must(await g.put("/files/not-an-id/complete"), "4xx", "completeUpload", "guardian", "bad id");
    must(await g.get("/files/not-an-id/download"), "4xx", "downloadUrl", "guardian", "bad id");
    for (const t of ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"])
      must(
        await g.post("/files/uploads", declare(b, { mime: t })),
        "2xx",
        "requestUpload",
        "guardian",
        `allowed type ${t}`,
      );
  });

  test("every role may request an upload (it is only a pending slot)", async ({ as }) => {
    const b = pdf();
    for (const p of ALL)
      must(
        await (await as(p)).post("/files/uploads", declare(b)),
        "2xx",
        "requestUpload",
        p,
        "request upload",
      );
  });
});
