import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { SCAN_MS } from "../core/fixture/files";
import {
  BRAND_LOGO_MAX_BYTES,
  DOWNLOAD_URL_SECONDS,
  PREVIEW_URL_SECONDS,
  fetchDownload,
  isApiError,
  isCancelled,
  MAX_OPEN_UPLOADS,
  OVERSIGHT_DOMAINS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  RESUMABLE_FROM_BYTES,
  sha256Hex,
  UPLOAD_LIMITS,
  UPLOAD_PURPOSES,
  UPLOAD_URL_SECONDS,
  uploadBytes,
  type OversightApi,
  type UploadPurpose,
} from "../index";

/*
 * FILES (apps/academorix/help/src/internal/specs/oversight-api.md, "Files and exports"): the signed upload protocol, the scan,
 * the signed download and the writes that now take a `fileId`, for both sample authorities. The
 * fixture's clock is a variable here, so a 15-minute link and a scan move when the test says.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const ON_SITE = "ins_today_3";
const GYMNASTICS = 4;

const key = (() => {
  let n = 0;
  return () => `files-test-${(n += 1)}`;
})();

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const bytesOf = (text: string) => new TextEncoder().encode(text);

type UploadArgs = [
  purpose: UploadPurpose,
  fileName: string,
  contentType: string,
  bytes: Uint8Array,
  tags?: string[],
];

function make(authorityId: string) {
  const clock = { at: Date.parse("2026-11-14T12:00:00Z") };
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId,
    clock: () => clock.at,
  });
  const t = {
    api,
    clock,
    advance: (ms: number) => (clock.at += ms),
    async official(role: string, nth = 0) {
      const o = (await api.demo!.listDemoOfficials()).filter((x) => x.role === role)[nth]!;
      await api.demo!.signInAs({ officialId: o.id, idempotencyKey: key() });
      return o;
    },
    async academy(index: number) {
      const viewers = await api.demo!.listAcademyViewers();
      const pick = viewers.filter((v) => v.role === "owner")[index]!;
      await api.demo!.signInAsAcademy({
        academyId: pick.academyId,
        role: "owner",
        idempotencyKey: key(),
      });
    },
    /** The whole protocol: ticket, bytes, complete. The scan has not answered yet. */
    async upload(
      purpose: UploadPurpose,
      fileName: string,
      contentType: string,
      bytes: Uint8Array,
      tags?: string[],
    ) {
      const ticket = await api.createUpload({
        purpose,
        fileName,
        contentType,
        size: bytes.length,
        sha256: sha256Hex(bytes),
        ...(tags ? { tags } : {}),
        idempotencyKey: key(),
      });
      await uploadBytes(ticket, new Blob([bytes as BlobPart]));
      return api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
    },
    /** The same, then time passes until the scan has answered. */
    async scanned(...args: UploadArgs) {
      const file = await t.upload(...args);
      t.advance(SCAN_MS + 1);
      return api.getFile({ fileId: file.fileId });
    },
  };
  return t;
}

const PNG = bytesOf("not really a png, but the fixture reads bytes, not pictures");

describe("the files registry", () => {
  it("lists the calls in the files domain, the writes as writes and a read as a read", () => {
    expect(OVERSIGHT_DOMAINS).toContain("files");
    for (const m of [
      "createUpload",
      "completeUpload",
      "getFile",
      "createDownload",
      "createPreview",
      "deleteFile",
    ])
      expect(OVERSIGHT_METHOD_DOMAINS[m as keyof typeof OVERSIGHT_METHOD_DOMAINS]).toBe("files");
    for (const w of [
      "createUpload",
      "completeUpload",
      "createDownload",
      "createPreview",
      "deleteFile",
    ])
      expect(OVERSIGHT_WRITES).toContain(w);
    expect(OVERSIGHT_WRITES).not.toContain("getFile");
  });

  it("states the limits of every purpose, the logo's as it always was", () => {
    expect(Object.keys(UPLOAD_LIMITS).sort()).toEqual([...UPLOAD_PURPOSES].sort());
    for (const purpose of UPLOAD_PURPOSES) {
      const limit = UPLOAD_LIMITS[purpose];
      expect(limit.maxBytes).toBeGreaterThan(0);
      expect(limit.contentTypes.length).toBeGreaterThan(0);
      expect(limit.extensions.every((e) => e.startsWith(".") && e === e.toLowerCase())).toBe(true);
    }
    for (const purpose of ["brand_logo_light", "brand_logo_dark", "brand_tab_icon"] as const)
      expect(UPLOAD_LIMITS[purpose].maxBytes).toBe(BRAND_LOGO_MAX_BYTES);
    expect(UPLOAD_LIMITS.visit_photo.facilityOnly).toBe(true);
    expect(UPLOAD_LIMITS.quick_note_photo.facilityOnly).toBe(true);
    expect(UPLOAD_LIMITS.evidence_document.facilityOnly).toBe(false);
    expect(UPLOAD_URL_SECONDS).toBe(900);
    expect(DOWNLOAD_URL_SECONDS).toBe(300);
  });
});

describe.each(AUTHORITIES)("uploads (%s)", (authorityId) => {
  it("takes a file through ticket, bytes and completion, then scans it", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const progress: number[] = [];
    const ticket = await t.api.createUpload({
      purpose: "brand_logo_light",
      fileName: "logo-light.png",
      contentType: "image/png",
      size: PNG.length,
      sha256: sha256Hex(PNG),
      idempotencyKey: key(),
    });
    expect(ticket).toMatchObject({
      method: "PUT",
      headers: { "Content-Type": "image/png" },
      maxSize: BRAND_LOGO_MAX_BYTES,
    });
    expect(ticket.url.startsWith("fixture-object://")).toBe(true);
    expect(ticket.resumeFrom).toBeUndefined();
    // The link lasts a quarter of an hour, counted on the fixture's clock.
    expect(Date.parse(ticket.expiresAt) - t.clock.at).toBe(UPLOAD_URL_SECONDS * 1000);
    await uploadBytes(ticket, new Blob([PNG as BlobPart]), {
      onProgress: (p) => progress.push(p.sent),
    });
    expect(progress.at(-1)).toBe(PNG.length);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));

    const file = await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
    expect(file).toEqual({
      fileId: expect.any(String),
      name: "logo-light.png",
      size: PNG.length,
      contentType: "image/png",
      sha256: sha256Hex(PNG),
      purpose: "brand_logo_light",
      scanState: "pending",
    });
    t.advance(SCAN_MS + 1);
    expect((await t.api.getFile({ fileId: file.fileId })).scanState).toBe("clean");
  });

  it("replays createUpload and completeUpload on their keys", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const input = {
      purpose: "brand_logo_dark" as const,
      fileName: "logo-dark.png",
      contentType: "image/png",
      size: PNG.length,
      sha256: sha256Hex(PNG),
      idempotencyKey: key(),
    };
    const first = await t.api.createUpload(input);
    expect(await t.api.createUpload(input)).toEqual(first);
    await uploadBytes(first, new Blob([PNG as BlobPart]));
    const done = key();
    const file = await t.api.completeUpload({ uploadId: first.uploadId, idempotencyKey: done });
    expect(await t.api.completeUpload({ uploadId: first.uploadId, idempotencyKey: done })).toEqual(
      file,
    );
    // A second intent for a file that was completed is a new upload, not the old one.
    const second = await t.api.createUpload({ ...input, idempotencyKey: key() });
    expect(second.uploadId).not.toBe(first.uploadId);
  });

  it("refuses what the purpose does not accept, naming the field and the reason", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const ask = (over: Record<string, unknown>) =>
      failure(() =>
        t.api.createUpload({
          purpose: "brand_logo_light",
          fileName: "logo.png",
          contentType: "image/png",
          size: 100,
          sha256: sha256Hex(PNG),
          idempotencyKey: key(),
          ...over,
        } as Parameters<OversightApi["createUpload"]>[0]),
      );
    const tooLarge = (await ask({ size: BRAND_LOGO_MAX_BYTES + 1 })) as {
      code: string;
      reason: string;
      details: { field: string }[];
    };
    expect(tooLarge).toMatchObject({ code: "invalid_argument", reason: "too_large" });
    expect(tooLarge.details[0]!.field).toBe("size");
    for (const over of [
      { contentType: "application/pdf", fileName: "logo.pdf" },
      { contentType: "image/png", fileName: "logo.svg" },
      { contentType: "application/octet-stream" },
    ])
      expect(await ask(over)).toMatchObject({
        code: "invalid_argument",
        reason: "unsupported_type",
      });
    expect(await ask({ purpose: "avatar" })).toMatchObject({ reason: "unknown_purpose" });
    for (const over of [
      { sha256: "ABC" },
      { size: 0 },
      { size: 1.5 },
      { fileName: "a/b.png" },
      { fileName: "" },
    ])
      expect(isApiError(await ask(over), "invalid_argument")).toBe(true);
    // Each purpose's own limit.
    for (const purpose of UPLOAD_PURPOSES) {
      const limit = UPLOAD_LIMITS[purpose];
      const over = (await failure(() =>
        t.api.createUpload({
          purpose,
          fileName: `file${limit.extensions[0]}`,
          contentType: limit.contentTypes[0]!,
          size: limit.maxBytes + 1,
          sha256: sha256Hex(PNG),
          idempotencyKey: key(),
        }),
      )) as { code: string; reason?: string };
      // A purpose this official may not upload is refused before its size is read.
      expect(
        over.reason === "too_large" || over.code === "permission_denied",
        `${purpose}: ${JSON.stringify(over)}`,
      ).toBe(true);
    }
  });

  it("needs a session and a role that may send that kind of file", async () => {
    const t = make(authorityId);
    const input = {
      purpose: "brand_logo_light" as const,
      fileName: "logo.png",
      contentType: "image/png",
      size: 10,
      sha256: sha256Hex(PNG),
    };
    expect(
      isApiError(
        await failure(() => t.api.createUpload({ ...input, idempotencyKey: key() })),
        "unauthenticated",
      ),
    ).toBe(true);
    await t.official("analyst");
    expect(
      isApiError(
        await failure(() => t.api.createUpload({ ...input, idempotencyKey: key() })),
        "permission_denied",
      ),
    ).toBe(true);
  });

  it("limits how many uploads one person has open", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    for (let i = 0; i < MAX_OPEN_UPLOADS; i += 1)
      await t.api.createUpload({
        purpose: "brand_logo_light",
        fileName: `logo-${i}.png`,
        contentType: "image/png",
        size: 10 + i,
        sha256: sha256Hex(bytesOf(`file ${i}`)),
        idempotencyKey: key(),
      });
    const refused = (await failure(() =>
      t.api.createUpload({
        purpose: "brand_logo_light",
        fileName: "one-more.png",
        contentType: "image/png",
        size: 99,
        sha256: sha256Hex(bytesOf("one more")),
        idempotencyKey: key(),
      }),
    )) as { code: string; reason: string; retryAfterSeconds?: number };
    expect(refused).toMatchObject({ code: "resource_exhausted", reason: "too_many_uploads" });
    expect(refused.retryAfterSeconds).toBeGreaterThan(0);
    // The links run out, and the person may start again.
    t.advance(UPLOAD_URL_SECONDS * 1000 + 1);
    await t.official("head_of_licensing");
    await t.api.createUpload({
      purpose: "brand_logo_light",
      fileName: "one-more.png",
      contentType: "image/png",
      size: 99,
      sha256: sha256Hex(bytesOf("one more")),
      idempotencyKey: key(),
    });
  });

  it("lets a signed URL work for fifteen minutes and no longer", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const ticket = await t.api.createUpload({
      purpose: "brand_logo_light",
      fileName: "logo.png",
      contentType: "image/png",
      size: PNG.length,
      sha256: sha256Hex(PNG),
      idempotencyKey: key(),
    });
    t.advance(UPLOAD_URL_SECONDS * 1000 + 1);
    // The object store's own refusal reaches the caller as the same ApiError.
    const late = await failure(() => uploadBytes(ticket, new Blob([PNG as BlobPart])));
    expect(late).toMatchObject({ code: "permission_denied", reason: "expired" });
    // A session that is still the official's (the demo's lifetimes are hours, not minutes).
    const gone = await failure(() =>
      t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() }),
    );
    expect(gone).toMatchObject({ code: "failed_precondition", reason: "expired" });
  });

  it("checks the bytes that arrived against what was declared", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const open = (size: number, sha256: string) =>
      t.api.createUpload({
        purpose: "brand_logo_light",
        fileName: "logo.png",
        contentType: "image/png",
        size,
        sha256,
        idempotencyKey: key(),
      });
    const complete = (uploadId: string) =>
      failure(() => t.api.completeUpload({ uploadId, idempotencyKey: key() }));

    const empty = await open(PNG.length, sha256Hex(PNG));
    expect(await complete(empty.uploadId)).toMatchObject({ reason: "no_bytes" });

    const other = bytesOf("x".repeat(PNG.length));
    const wrong = await open(PNG.length, sha256Hex(PNG));
    await uploadBytes(wrong, new Blob([other as BlobPart]));
    expect(await complete(wrong.uploadId)).toMatchObject({
      code: "failed_precondition",
      reason: "checksum_mismatch",
    });

    const short = await open(PNG.length + 10, sha256Hex(PNG));
    await uploadBytes(short, new Blob([PNG as BlobPart]));
    expect(await complete(short.uploadId)).toMatchObject({ reason: "size_mismatch" });

    // Somebody else's upload is not found.
    await t.official("chairman");
    expect(isApiError(await complete(empty.uploadId), "not_found")).toBe(true);
  });

  it("refuses at the object store a type or a size the ticket did not agree to", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const ticket = await t.api.createUpload({
      purpose: "brand_logo_light",
      fileName: "logo.png",
      contentType: "image/png",
      size: 10,
      sha256: sha256Hex(PNG),
      idempotencyKey: key(),
    });
    const wrongType = await failure(() =>
      uploadBytes(
        { ...ticket, headers: { "Content-Type": "image/svg+xml" } },
        new Blob([new Uint8Array(10)]),
      ),
    );
    expect(wrongType).toMatchObject({ code: "invalid_argument", reason: "unsupported_type" });
    const tooMany = await failure(() => uploadBytes(ticket, new Blob([new Uint8Array(11)])));
    expect(tooMany).toMatchObject({ code: "invalid_argument", reason: "too_large" });
    // A URL that was tampered with is not valid.
    const forged = await failure(() =>
      uploadBytes(
        { ...ticket, url: ticket.url.replace(/sig=\w+/, "sig=0") },
        new Blob([PNG as BlobPart]),
      ),
    );
    expect(forged).toMatchObject({ code: "permission_denied", reason: "bad_signature" });
  });

  it("sends a large file in parts, can be cancelled, and carries on where it stopped", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const size = RESUMABLE_FROM_BYTES + 700_000;
    const bytes = new Uint8Array(size).map((_, i) => (i * 31 + (i >> 8)) & 255);
    const fields = {
      purpose: "boundary_import" as const,
      fileName: "zones.zip",
      contentType: "application/zip",
      size,
      sha256: sha256Hex(bytes),
    };
    const ticket = await t.api.createUpload({ ...fields, idempotencyKey: key() });
    expect(ticket.resumeFrom).toBeUndefined();

    // The first attempt is cancelled after the second part went.
    const controller = new AbortController();
    const seen: number[] = [];
    const cancelled = await failure(() =>
      uploadBytes(ticket, new Blob([bytes as BlobPart]), {
        chunkBytes: 2_000_000,
        signal: controller.signal,
        onProgress: ({ sent }) => {
          seen.push(sent);
          if (sent >= 4_000_000) controller.abort();
        },
      }),
    );
    expect(isCancelled(cancelled)).toBe(true);
    expect(seen.some((s) => s >= 4_000_000)).toBe(true);

    // A new intent for the very same file: the same upload, from where the store stopped.
    const again = await t.api.createUpload({ ...fields, idempotencyKey: key() });
    expect(again.uploadId).toBe(ticket.uploadId);
    expect(again.resumeFrom).toBe(4_000_000);
    const sent: number[] = [];
    await uploadBytes(again, new Blob([bytes as BlobPart]), {
      chunkBytes: 2_000_000,
      onProgress: ({ sent: n }) => sent.push(n),
    });
    expect(sent[0]).toBe(4_000_000);
    expect(sent.at(-1)).toBe(size);

    // The store can also be asked: a ticket with no `resumeFrom` starts from what it holds.
    const file = await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
    expect(file.size).toBe(size);
    t.advance(SCAN_MS + 1);
    expect((await t.api.getFile({ fileId: file.fileId })).scanState).toBe("clean");
  });

  it("asks the store how much it has when the ticket does not say", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const size = RESUMABLE_FROM_BYTES + 100;
    const bytes = new Uint8Array(size).fill(7);
    const ticket = await t.api.createUpload({
      purpose: "boundary_import",
      fileName: "zones.zip",
      contentType: "application/zip",
      size,
      sha256: sha256Hex(bytes),
      idempotencyKey: key(),
    });
    const controller = new AbortController();
    await failure(() =>
      uploadBytes(ticket, new Blob([bytes as BlobPart]), {
        chunkBytes: 3_000_000,
        signal: controller.signal,
        onProgress: ({ sent }) => sent >= 3_000_000 && controller.abort(),
      }),
    );
    // The same ticket again, with no `resumeFrom`: the question is asked of the store.
    const sent: number[] = [];
    await uploadBytes(ticket, new Blob([bytes as BlobPart]), {
      chunkBytes: 3_000_000,
      onProgress: ({ sent: n }) => sent.push(n),
    });
    expect(sent[0]).toBe(3_000_000);
    expect(
      (await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() })).size,
    ).toBe(size);
  });
});

describe.each(AUTHORITIES)("the scan and the download (%s)", (authorityId) => {
  it("says pending until the scan has answered", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const file = await t.upload("brand_logo_light", "logo.png", "image/png", PNG);
    expect(file.scanState).toBe("pending");
    t.advance(SCAN_MS - 1);
    expect((await t.api.getFile({ fileId: file.fileId })).scanState).toBe("pending");
    const early = await failure(() =>
      t.api.createDownload({ fileId: file.fileId, idempotencyKey: key() }),
    );
    expect(early).toMatchObject({ code: "failed_precondition", reason: "not_clean" });
    t.advance(2);
    expect((await t.api.getFile({ fileId: file.fileId })).scanState).toBe("clean");
  });

  it("rejects an image with script in it and a file the scanner knows", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const svg = await t.scanned(
      "brand_logo_light",
      "logo.svg",
      "image/svg+xml",
      bytesOf('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    );
    expect(svg).toMatchObject({ scanState: "rejected", reason: "unsafe_content" });
    const clean = await t.scanned(
      "brand_logo_light",
      "logo-ok.svg",
      "image/svg+xml",
      bytesOf('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>'),
    );
    expect(clean.scanState).toBe("clean");
    const virus = await t.scanned(
      "brand_logo_dark",
      "logo.png",
      "image/png",
      bytesOf("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"),
    );
    expect(virus).toMatchObject({ scanState: "rejected", reason: "malware_found" });
    // A rejected file has no download.
    const refused = await failure(() =>
      t.api.createDownload({ fileId: virus.fileId, idempotencyKey: key() }),
    );
    expect(refused).toMatchObject({ reason: "not_clean" });
  });

  it("refuses a facility photo that marks a person, by its name or its tags", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const named = await t.scanned("visit_photo", "children-on-court.jpg", "image/jpeg", PNG);
    expect(named).toMatchObject({ scanState: "rejected", reason: "photo_refused" });
    const tagged = await t.scanned("visit_photo", "court-four.jpg", "image/jpeg", bytesOf("a"), [
      "person",
    ]);
    expect(tagged).toMatchObject({ scanState: "rejected", reason: "photo_refused" });
    const place = await t.scanned("visit_photo", "court-four-gate.jpg", "image/jpeg", bytesOf("b"));
    expect(place.scanState).toBe("clean");
    // The same name is no problem for a file that is not a photo of a facility.
    await t.official("head_of_licensing");
    const doc = await t.scanned("appeal_document", "team-sheet.pdf", "application/pdf", PNG);
    expect(doc.scanState).toBe("clean");
  });

  it("answers a short-lived signed URL and no public one", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const file = await t.scanned("brand_logo_light", "logo.png", "image/png", PNG);
    const download = await t.api.createDownload({ fileId: file.fileId, idempotencyKey: key() });
    expect(download).toMatchObject({
      method: "GET",
      lastsSeconds: DOWNLOAD_URL_SECONDS,
      fileName: "logo.png",
      contentType: "image/png",
      size: PNG.length,
      sha256: sha256Hex(PNG),
      fileId: file.fileId,
    });
    expect(download.url).not.toMatch(/^https?:/);
    expect(Date.parse(download.expiresAt) - t.clock.at).toBe(DOWNLOAD_URL_SECONDS * 1000);
    const blob = await fetchDownload(download);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(PNG);
    expect(blob.type).toBe("image/png");
    t.advance(DOWNLOAD_URL_SECONDS * 1000 + 1);
    const late = await failure(() => fetchDownload(download));
    expect(late).toMatchObject({ code: "permission_denied", reason: "expired" });
  });

  it("records an official's download in the authority's audit log, never the file's name", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const before = (await t.api.listAuditEntries({ kind: "read" })).total;
    await t.official("head_of_licensing");
    const file = await t.scanned("brand_logo_light", "logo.png", "image/png", PNG);
    await t.api.createDownload({ fileId: file.fileId, idempotencyKey: key() });
    await t.official("chairman");
    const after = await t.api.listAuditEntries({ kind: "read", limit: 5 });
    expect(after.total).toBe(before + 1);
    expect(after.items[0]!.what.key).toBe("downloaded_file");
    expect(JSON.stringify(after.items[0])).not.toContain("logo.png");
  });

  it("previews a brand image for a minute, as a call of its own that is not a download", async () => {
    const t = make(authorityId);
    await t.official("chairman");
    const auditBefore = (await t.api.listAuditEntries({})).total;
    await t.official("head_of_licensing");
    const file = await t.scanned("brand_logo_light", "logo.png", "image/png", PNG);
    const preview = await t.api.createPreview({ fileId: file.fileId, idempotencyKey: key() });
    expect(preview).toMatchObject({
      fileId: file.fileId,
      method: "GET",
      lastsSeconds: PREVIEW_URL_SECONDS,
      contentType: "image/png",
      size: PNG.length,
    });
    expect(PREVIEW_URL_SECONDS).toBeLessThan(DOWNLOAD_URL_SECONDS);
    expect(preview.url).not.toMatch(/^https?:/);
    // No name and no checksum travel with it, and nothing reaches the audit log.
    expect(preview).not.toHaveProperty("fileName");
    expect(preview).not.toHaveProperty("sha256");
    await t.official("chairman");
    expect((await t.api.listAuditEntries({})).total).toBe(auditBefore);
    const blob = await fetchDownload(preview);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(PNG);
    t.advance(PREVIEW_URL_SECONDS * 1000 + 1);
    expect(await failure(() => fetchDownload(preview))).toMatchObject({ reason: "expired" });
  });

  it("previews the brand's images only, and only a clean one the caller may read", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const pending = await t.upload("brand_tab_icon", "icon.png", "image/png", PNG);
    expect(
      await failure(() => t.api.createPreview({ fileId: pending.fileId, idempotencyKey: key() })),
    ).toMatchObject({ code: "failed_precondition", reason: "not_clean" });
    const zones = await t.scanned("boundary_import", "zones.geojson", "application/geo+json", PNG);
    expect(
      await failure(() => t.api.createPreview({ fileId: zones.fileId, idempotencyKey: key() })),
    ).toMatchObject({ code: "failed_precondition", reason: "not_previewable" });
    expect(
      isApiError(
        await failure(() => t.api.createPreview({ fileId: "fil_none", idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
    await t.official("inspector");
    const photo = await t.scanned("visit_photo", "court-four-gate.jpg", "image/jpeg", PNG);
    // A facility photo is opened through createDownload only.
    expect(
      await failure(() => t.api.createPreview({ fileId: photo.fileId, idempotencyKey: key() })),
    ).toMatchObject({ reason: "not_previewable" });
  });

  it("shows a file only to who may read it", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const file = await t.scanned("boundary_import", "zones.geojson", "application/geo+json", PNG);
    // Another official with no part in settings cannot see it.
    await t.official("analyst");
    for (const run of [
      () => t.api.getFile({ fileId: file.fileId }),
      () => t.api.createDownload({ fileId: file.fileId, idempotencyKey: key() }),
      () => t.api.deleteFile({ fileId: file.fileId, idempotencyKey: key() }),
    ])
      expect(isApiError(await failure(run), "not_found")).toBe(true);
    expect(
      isApiError(await failure(() => t.api.getFile({ fileId: "fil_none" })), "not_found"),
    ).toBe(true);
  });

  it("deletes a file nothing refers to and keeps one a record still holds", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const used = await t.scanned("brand_logo_light", "logo.png", "image/png", PNG);
    const before = await t.api.getBrandSettings();
    await t.api.saveBrandDraft({
      ...before.draft,
      logo: { light: { name: "x.png", bytes: 1, fileId: used.fileId } },
      revision: before.revision,
      idempotencyKey: key(),
    });
    expect(
      await failure(() => t.api.deleteFile({ fileId: used.fileId, idempotencyKey: key() })),
    ).toMatchObject({ code: "failed_precondition", reason: "file_in_use" });
    // Discarding the draft lets the file go.
    await t.api.discardBrandDraft({ idempotencyKey: key() });
    expect(await t.api.deleteFile({ fileId: used.fileId, idempotencyKey: key() })).toEqual({
      fileId: used.fileId,
    });
    expect(
      isApiError(await failure(() => t.api.getFile({ fileId: used.fileId })), "not_found"),
    ).toBe(true);
    // The bytes are gone with it.
    const dl = await failure(() =>
      t.api.createDownload({ fileId: used.fileId, idempotencyKey: key() }),
    );
    expect(isApiError(dl, "not_found")).toBe(true);
  });
});

describe.each(AUTHORITIES)("writes that take a file (%s)", (authorityId) => {
  it("keeps the brand's logo as the file, with the name and size the server saw", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const light = await t.scanned("brand_logo_light", "crest-light.png", "image/png", PNG);
    const dark = await t.scanned("brand_logo_dark", "crest-dark.png", "image/png", bytesOf("dark"));
    const before = await t.api.getBrandSettings();
    const saved = await t.api.saveBrandDraft({
      ...before.draft,
      // The name and size a caller states are not believed when the file is named.
      logo: {
        light: { name: "whatever.png", bytes: 5, fileId: light.fileId },
        dark: { name: "other.png", bytes: 9, fileId: dark.fileId },
      },
      revision: before.revision,
      idempotencyKey: key(),
    });
    expect(saved.draft.logo).toEqual({
      light: { name: "crest-light.png", bytes: PNG.length, fileId: light.fileId },
      dark: { name: "crest-dark.png", bytes: 4, fileId: dark.fileId },
    });
    expect(saved.changes).toBe(1);

    // A file for the dark slot is not a light logo, another person's file is not found, and a
    // file whose scan has not answered is not yet usable.
    const wrong = await failure(() =>
      t.api.saveBrandDraft({
        ...saved.draft,
        logo: { light: { name: "x.png", bytes: 1, fileId: dark.fileId } },
        idempotencyKey: key(),
      }),
    );
    expect(wrong).toMatchObject({ code: "invalid_argument", reason: "wrong_purpose" });
    expect((wrong as { details: { field: string }[] }).details[0]!.field).toBe("logo.light");
    const fresh = await t.upload("brand_logo_light", "new.png", "image/png", bytesOf("new"));
    expect(
      await failure(() =>
        t.api.saveBrandDraft({
          ...saved.draft,
          logo: { light: { name: "x.png", bytes: 1, fileId: fresh.fileId } },
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ reason: "scan_pending" });
    const bad = await t.scanned(
      "brand_logo_light",
      "bad.svg",
      "image/svg+xml",
      bytesOf("<svg><script/></svg>"),
    );
    expect(
      await failure(() =>
        t.api.saveBrandDraft({
          ...saved.draft,
          logo: { light: { name: "x.png", bytes: 1, fileId: bad.fileId } },
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ code: "invalid_argument", reason: "unsafe_content" });
    // Another official never gets to use a file they did not send.
    await t.official("chairman");
    const other = (await failure(() =>
      t.api.saveBrandDraft({
        ...saved.draft,
        logo: { light: { name: "x.png", bytes: 1, fileId: light.fileId } },
        idempotencyKey: key(),
      }),
    )) as { code: string };
    expect(["not_found", "permission_denied"]).toContain(other.code);
  });

  it("keeps the files of an appeal, and the count is the number of files", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const list = await t.api.listCases();
    const caseId = list.items.find((c) => c.id.endsWith("-2026-036"))!.id;
    const grounds = "We ran every session within ratio since the new assistant coach started.";
    const a = await t.scanned("appeal_document", "ratio-log.pdf", "application/pdf", PNG);
    const b = await t.scanned("appeal_document", "rota.pdf", "application/pdf", bytesOf("rota"));
    expect(
      await failure(() =>
        t.api.fileAppeal({
          caseId,
          grounds,
          documents: 3,
          documentFileIds: [a.fileId, b.fileId],
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ code: "invalid_argument" });
    expect(
      await failure(() =>
        t.api.fileAppeal({
          caseId,
          grounds,
          documentFileIds: [a.fileId, a.fileId],
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ code: "invalid_argument" });
    const photo = await t.scanned("brand_logo_dark", "court.png", "image/png", bytesOf("court"));
    expect(
      await failure(() =>
        t.api.fileAppeal({
          caseId,
          grounds,
          documentFileIds: [photo.fileId],
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ reason: "wrong_purpose" });
    const appeal = await t.api.fileAppeal({
      caseId,
      grounds,
      documentFileIds: [a.fileId, b.fileId],
      idempotencyKey: key(),
    });
    expect(appeal.documents).toHaveLength(2);
    expect(appeal.documents.map((d) => d.fileId)).toEqual([a.fileId, b.fileId]);
    expect(appeal.documents.map((d) => d.fileName)).toEqual(["ratio-log.pdf", "rota.pdf"]);
    // The record holds them: they cannot be deleted from under it, and they open by signed link.
    expect(
      await failure(() => t.api.deleteFile({ fileId: a.fileId, idempotencyKey: key() })),
    ).toMatchObject({ reason: "file_in_use" });
    const dl = await t.api.createDownload({ fileId: a.fileId, idempotencyKey: key() });
    expect(new Uint8Array(await (await fetchDownload(dl)).arrayBuffer())).toEqual(PNG);
  });

  it("keeps a visit's photos as objects the server's scan decided, in no order that matters", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.api.startVisit({ inspectionId: ON_SITE, idempotencyKey: key() }).catch(() => undefined);
    const place = await t.upload("visit_photo", "gate-court-4.jpg", "image/jpeg", bytesOf("gate"));
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    const all = checklist.sections.flatMap((s) => s.items);
    // The sample visit is on site with one item still to look at (the fence); the others are answered.
    const item = all.find((i) => i.answer === null)!;
    // A second item of the visit's own looking, answered already, for the finding at the end.
    const other = all.find((i) => i.id !== item.id && i.source === "on_site" && !i.recheck)!;
    // A photo is kept only once the scan has answered.
    expect(
      await failure(() =>
        t.api.answerChecklistItem({
          inspectionId: ON_SITE,
          itemId: item.id,
          answer: "met",
          photoFileIds: [place.fileId],
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ code: "failed_precondition", reason: "scan_pending" });
    t.advance(SCAN_MS + 1);
    // Neither a refused photo nor somebody else's file can be recorded.
    const person = await t.scanned("visit_photo", "player-selfie.jpg", "image/jpeg", bytesOf("p"));
    expect(
      await failure(() =>
        t.api.answerChecklistItem({
          inspectionId: ON_SITE,
          itemId: item.id,
          answer: "met",
          photoFileIds: [person.fileId],
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ code: "invalid_argument", reason: "photo_refused" });
    const answered = await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: item.id,
      answer: "met",
      photos: ["fence-court-4.jpg"],
      photoFileIds: [place.fileId],
      idempotencyKey: key(),
    });
    const row = answered.sections.flatMap((s) => s.items).find((i) => i.id === item.id)!;
    // One object per photo: the file with its id and scan, the name the device recorded with none.
    expect(row.photoList).toHaveLength(2);
    expect(row.photoList).toContainEqual({
      name: "gate-court-4.jpg",
      fileId: place.fileId,
      state: "clean",
    });
    expect(row.photoList).toContainEqual({ name: "fence-court-4.jpg", state: "clean" });
    // The old read fields are gone: nothing is read by the order of two lists.
    expect(row).not.toHaveProperty("photos");
    expect(row).not.toHaveProperty("photoFileIds");
    // Sending the answer again from the list keeps every photo, whatever order they come in.
    const again = await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: item.id,
      answer: "met",
      photos: row.photoList.filter((p) => !p.fileId).map((p) => p.name),
      photoFileIds: row.photoList.flatMap((p) => (p.fileId ? [p.fileId] : [])),
      idempotencyKey: key(),
    });
    const kept = again.sections.flatMap((s) => s.items).find((i) => i.id === item.id)!;
    expect([...kept.photoList].sort((a, b) => a.name.localeCompare(b.name))).toEqual(
      [...row.photoList].sort((a, b) => a.name.localeCompare(b.name)),
    );
    // A finding keeps its photos the same way.
    const found = await t.api.recordFinding({
      inspectionId: ON_SITE,
      itemId: other.id,
      // Never below the pack's floor, whatever the item's: the highest severity.
      severity: "critical",
      what: "The gate does not latch.",
      photoFileIds: [place.fileId],
      idempotencyKey: key(),
    });
    expect(found.findings.at(-1)!.photoList).toEqual([
      { name: "gate-court-4.jpg", fileId: place.fileId, state: "clean" },
    ]);
    expect(found.findings.at(-1)).not.toHaveProperty("photos");
  });

  it("keeps the quick note's photo as a file and refuses a person in it", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await t.scanned("quick_note_photo", "latch.jpg", "image/jpeg", bytesOf("latch"));
    const note = await t.api.saveQuickNote({
      inspectionId: ON_SITE,
      text: "Car park gate has no self-closing latch.",
      photoFileId: place.fileId,
      idempotencyKey: key(),
    });
    expect(note).toMatchObject({ photo: "latch.jpg", photoFileId: place.fileId });
    expect((await t.api.getQuickNotes()).notes[0]!.photoFileId).toBe(place.fileId);
    const person = await t.scanned(
      "quick_note_photo",
      "team-photo.jpg",
      "image/jpeg",
      bytesOf("t"),
    );
    const refused = (await failure(() =>
      t.api.saveQuickNote({
        inspectionId: ON_SITE,
        text: "Gate by court four.",
        photoFileId: person.fileId,
        idempotencyKey: key(),
      }),
    )) as { code: string; reason: string; details: { field: string }[] };
    expect(refused).toMatchObject({ code: "invalid_argument", reason: "photo_refused" });
    expect(refused.details[0]!.field).toBe("photoFileId");
    expect(
      await failure(() =>
        t.api.saveQuickNote({
          inspectionId: ON_SITE,
          text: "Both.",
          photo: "a.jpg",
          photoFileId: place.fileId,
          idempotencyKey: key(),
        }),
      ),
    ).toMatchObject({ code: "invalid_argument" });
  });

  it("reads a boundary file it holds, and imports from it", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const collection = JSON.stringify({
      type: "FeatureCollection",
      features: [1, 2, 3].map((n) => ({ type: "Feature", properties: { NAME: `Zone ${n}` } })),
    });
    const file = await t.scanned(
      "boundary_import",
      "zones.geojson",
      "application/geo+json",
      bytesOf(collection),
    );
    const read = await t.api.inspectBoundaryFile({
      fileName: "ignored.geojson",
      sizeBytes: 1,
      fileId: file.fileId,
      idempotencyKey: key(),
    });
    expect(read).toMatchObject({
      fileName: "zones.geojson",
      status: "ready",
      shapes: 3,
      importable: 3,
    });
    const set = await t.api.importBoundaries({
      fileName: "ignored.geojson",
      sizeBytes: 1,
      fileId: file.fileId,
      nameColumn: read.nameColumns[0]!,
      repair: false,
      idempotencyKey: key(),
    });
    expect(set).toMatchObject({ fileName: "zones.geojson", shapes: 3, fileId: file.fileId });
    expect((await t.api.getBoundaries()).own[0]!.fileId).toBe(file.fileId);
    expect(
      await failure(() => t.api.deleteFile({ fileId: file.fileId, idempotencyKey: key() })),
    ).toMatchObject({ reason: "file_in_use" });
    await t.api.removeBoundaries({ id: set.id, idempotencyKey: key() });
    await t.api.deleteFile({ fileId: file.fileId, idempotencyKey: key() });

    const broken = await t.scanned(
      "boundary_import",
      "broken.geojson",
      "application/geo+json",
      bytesOf("{nope"),
    );
    expect(
      await t.api.inspectBoundaryFile({
        fileName: "x",
        sizeBytes: 1,
        fileId: broken.fileId,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ status: "rejected", rejected: "unsupported_format" });
    // The name-and-size path of before still answers the board's sample findings.
    expect(
      await t.api.inspectBoundaryFile({
        fileName: "zones.zip",
        sizeBytes: 4_300_000,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ status: "needs_you", shapes: 48 });
  });

  it("reads the header of the portal's CSV and refuses a column that could hold a name", async () => {
    const t = make(authorityId);
    const form = await t.api.getPortalReportForm();
    const report = {
      athletes: { rows: form.athletes.rows.map((r) => ({ ...r })), total: form.athletes.total },
      staff: form.staff,
      incidents: form.incidents.byKind,
      declaration: { confirmed: true as const, signedBy: form.declaration.signer.en },
    };
    const names = await t.scanned(
      "portal_import",
      "athletes.csv",
      "text/csv",
      bytesOf("name,age_band,girls\nx,u8,3\n"),
    );
    const refused = (await failure(() =>
      t.api.submitPortalReport({ ...report, importFileId: names.fileId, idempotencyKey: key() }),
    )) as { code: string; reason: string; details: { field: string }[] };
    expect(refused).toMatchObject({ code: "failed_precondition", reason: "names_not_accepted" });
    expect(refused.details[0]!.field).toBe("importFileId");
    expect((await t.api.getPortalHome()).nextReport.status).toBe("open");
    const counts = await t.scanned(
      "portal_import",
      "counts.csv",
      "text/csv",
      bytesOf("sport,age_band,girls,boys\nfootball,u8,14,52\n"),
    );
    const receipt = await t.api.submitPortalReport({
      ...report,
      importFileId: counts.fileId,
      idempotencyKey: key(),
    });
    expect(receipt.importedFrom).toEqual({ fileId: counts.fileId, name: "counts.csv" });
  });

  it("takes the academy's own documents and photos as files", async () => {
    const t = make(authorityId);
    await t.academy(GYMNASTICS);
    const doc = await t.scanned("evidence_document", "insurance.pdf", "application/pdf", PNG);
    expect(doc).toMatchObject({ scanState: "clean", purpose: "evidence_document" });
    const requirements = await t.api.getAcademyRequirements();
    // The first requirement still waiting for a file, if the academy has one.
    const open = requirements.groups
      .flatMap((g) => g.rows)
      .filter((r) => r.action === "add")
      .slice(0, 1);
    for (const row of open) {
      const sent = await t.api.sendAcademyRequirement({
        requirementId: row.id,
        source: "upload",
        fileId: doc.fileId,
        idempotencyKey: key(),
      });
      expect(sent.sent).toMatchObject({
        fileName: "insurance.pdf",
        fileId: doc.fileId,
        reused: false,
      });
      expect(
        await failure(() => t.api.deleteFile({ fileId: doc.fileId, idempotencyKey: key() })),
      ).toMatchObject({ reason: "file_in_use" });
    }
    const finding = (await t.api.getAcademyFindings()).findings[0]!;
    const place = await t.scanned("visit_photo", "mats-after.jpg", "image/jpeg", bytesOf("m"));
    const person = await t.scanned(
      "visit_photo",
      "children-on-the-mats.jpg",
      "image/jpeg",
      bytesOf("c"),
    );
    // Another academy's session cannot use the file.
    const refused = await failure(() =>
      t.api.replyToFinding({
        findingId: finding.id,
        text: "We fixed the mat edge and replaced the latch.",
        files: [{ name: "x", kind: "photo", fileId: person.fileId }],
        idempotencyKey: key(),
      }),
    );
    expect(refused).toMatchObject({ code: "invalid_argument", reason: "photo_refused" });
    const detail = await t.api.replyToFinding({
      findingId: finding.id,
      text: "We fixed the mat edge and replaced the latch.",
      files: [{ name: "ignored.jpg", kind: "photo", fileId: place.fileId }],
      idempotencyKey: key(),
    });
    expect(detail.reply?.files).toEqual([
      { name: "mats-after.jpg", kind: "photo", fileId: place.fileId },
    ]);
  });
});
