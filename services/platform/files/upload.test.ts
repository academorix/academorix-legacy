import { describe, expect, it } from "vitest";

import { careFiles } from "./bucket";
import { issueUploadUrl, readCapped, storeUpload } from "./upload";

const pdf = Buffer.from("%PDF-1.4 upload test");

async function slot(objectKey: string, bytes = pdf, mime = "application/pdf") {
  const url = await issueUploadUrl({ objectKey, mime, sizeBytes: bytes.length });
  expect(url).toMatch(/^https?:\/\/[^/]+.*\/file-uploads\/[A-Za-z0-9_-]{43}$/);
  return url.split("/").pop()!;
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
