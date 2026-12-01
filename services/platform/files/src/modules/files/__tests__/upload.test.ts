import { describe, expect, it } from "vitest";

import { careFiles } from "../services/bucket.service";
import { issueUploadUrl, readCapped, storeUpload } from "../actions/upload.action";

const pdf = Buffer.from("%PDF-1.4 upload test");

async function slot(objectKey: string, bytes = pdf, mime = "application/pdf") {
  const url = await issueUploadUrl({ objectKey, mime, sizeBytes: bytes.length });
  expect(url).toMatch(/^https?:\/\/[^/]+.*\/file-uploads\?t=[A-Za-z0-9_-]{43}$/);
  return new URL(url).searchParams.get("t")!;
}

describe("upload via our API host (row 20.2)", () => {
  it("stores the declared bytes once; the token is single use", async () => {
    const key = `test/${crypto.randomUUID()}`;
    const token = await slot(key);
    expect(await storeUpload(token, "application/pdf; charset=binary", pdf)).toEqual({
      status: 200,
    });
    expect(await careFiles.exists(key)).toBe(true);
    expect((await storeUpload(token, "application/pdf", pdf)).status).toBe(404);
  });

  it("refuses an unknown or malformed token, a wrong type and a wrong size", async () => {
    expect((await storeUpload("nope", "application/pdf", pdf)).status).toBe(404);
    expect((await storeUpload("a".repeat(43), "application/pdf", pdf)).status).toBe(404);
    const key = `test/${crypto.randomUUID()}`;
    const token = await slot(key);
    expect((await storeUpload(token, "image/png", pdf)).status).toBe(415);
    expect((await storeUpload(token, "application/pdf", Buffer.from("short"))).status).toBe(400);
    expect((await storeUpload(token, "application/pdf", null)).status).toBe(400);
    expect(await careFiles.exists(key)).toBe(false);
    // a refused attempt doesn't spend the token
    expect((await storeUpload(token, "application/pdf", pdf)).status).toBe(200);
  });

  it("refuses bytes whose magic doesn't match the declared type, storing nothing (ACA-2218)", async () => {
    const key = `test/${crypto.randomUUID()}`;
    const html = Buffer.from("<html><script>alert(1)</script></html>");
    const token = await slot(key, html);
    const refused = await storeUpload(token, "application/pdf", html);
    expect(refused.status).toBe(415);
    expect(refused.message).toMatch(/don't match its file type/);
    expect(await careFiles.exists(key)).toBe(false);

    const pngKey = `test/${crypto.randomUUID()}`;
    const exe = Buffer.from("MZ\x90\x00 not a picture", "latin1");
    const pngToken = await slot(pngKey, exe, "image/png");
    expect((await storeUpload(pngToken, "image/png", exe)).status).toBe(415);
    expect(await careFiles.exists(pngKey)).toBe(false);

    // A real picture under the same kind of slot goes through.
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(24),
    ]);
    const okKey = `test/${crypto.randomUUID()}`;
    expect(await storeUpload(await slot(okKey, png, "image/png"), "image/png", png)).toEqual({
      status: 200,
    });
    expect(await careFiles.exists(okKey)).toBe(true);
  });

  it("stops reading a body past the cap", async () => {
    async function* chunks() {
      yield Buffer.alloc(6);
      yield "abcd";
      yield Buffer.alloc(1);
    }
    expect(await readCapped(chunks(), 10)).toBeNull();
    expect((await readCapped(chunks(), 11))?.length).toBe(11);
  });
});
