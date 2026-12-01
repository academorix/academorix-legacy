import { describe, expect, it } from "vitest";

import { uploadSourceFromUri } from "../upload-source.function";

const reader = (type: string) => async () => ({
  blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type }),
});

describe("uploadSourceFromUri", () => {
  it("names the blob after the record kind and keeps the picker's extension", async () => {
    const f = await uploadSourceFromUri(
      "file:///data/Documents/pending-uploads/document-1712.heic",
      "passport",
      reader("image/heic"),
    );
    expect(f.name).toBe("passport.heic");
    expect(f.type).toBe("image/heic");
    expect(f.size).toBe(3);
  });

  it("never leaks the device path into the name", async () => {
    const f = await uploadSourceFromUri("file:///private/var/x/IMG_0001.JPG", "scan", reader(""));
    expect(f.name).toBe("scan.jpg");
    expect(f.name).not.toContain("IMG");
  });

  it("falls back to .jpg when the URI has no usable extension", async () => {
    const f = await uploadSourceFromUri("file:///tmp/picked", "scan", reader("image/jpeg"));
    expect(f.name).toBe("scan.jpg");
  });
});
