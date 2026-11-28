import { describe, expect, it } from "vitest";

import { IMAGE_TYPES, MAX_IMAGE_BYTES, parseImages, sniffImage } from "./images";

/*
 * Image input for ai.generate (ACA-1275): what is accepted, what is refused, before anything is spent. Pure: no
 * provider, no database. Written, run by box-green.
 */

// a 1 x 1 PNG
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 0,
]).toString("base64");
const WEBP = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]).toString("base64");

const code = (f: () => unknown) => {
  try {
    f();
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

describe("parseImages", () => {
  it("takes nothing as no images", () => {
    expect(parseImages(undefined)).toBeUndefined();
    expect(parseImages([])).toBeUndefined();
  });

  it("accepts one PNG, JPEG or WebP whose first bytes match its type", () => {
    expect(parseImages([{ mediaType: "image/png", data: PNG }])).toEqual([
      { mediaType: "image/png", data: PNG },
    ]);
    expect(parseImages([{ mediaType: "image/jpeg", data: JPEG }])?.[0]?.mediaType).toBe(
      "image/jpeg",
    );
    expect(parseImages([{ mediaType: "image/webp", data: WEBP }])?.[0]?.mediaType).toBe(
      "image/webp",
    );
    expect(IMAGE_TYPES).toEqual(["image/png", "image/jpeg", "image/webp"]);
  });

  it("refuses more than one, another type, a renamed file, not base64, empty and over the cap", () => {
    const one = { mediaType: "image/png", data: PNG };
    expect(code(() => parseImages([one, one]))).toBe("invalid_argument");
    expect(code(() => parseImages([{ mediaType: "image/gif", data: PNG }]))).toBe(
      "invalid_argument",
    );
    expect(code(() => parseImages([{ mediaType: "image/jpeg", data: PNG }]))).toBe(
      "invalid_argument",
    );
    expect(code(() => parseImages([{ mediaType: "image/png", data: "not base64!" }]))).toBe(
      "invalid_argument",
    );
    expect(code(() => parseImages([{ mediaType: "image/png", data: "" }]))).toBe(
      "invalid_argument",
    );
    const big = Buffer.alloc(MAX_IMAGE_BYTES + 3);
    Buffer.from(PNG, "base64").copy(big);
    expect(
      code(() => parseImages([{ mediaType: "image/png", data: big.toString("base64") }])),
    ).toBe("invalid_argument");
    expect(code(() => parseImages("x"))).toBe("invalid_argument");
    expect(code(() => parseImages([null]))).toBe("invalid_argument");
  });
});

describe("sniffImage", () => {
  it("reads the type from the first bytes only", () => {
    expect(sniffImage(Buffer.from(PNG, "base64"))).toBe("image/png");
    expect(sniffImage(Buffer.from(JPEG, "base64"))).toBe("image/jpeg");
    expect(sniffImage(Buffer.from(WEBP, "base64"))).toBe("image/webp");
    expect(sniffImage(Buffer.from("GIF89a"))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});
