import { describe, expect, it } from "vitest";

import { cachedImageSource, imageCacheKey } from "../image-cache.function";

describe("imageCacheKey", () => {
  it("keys a signed URL by its object path, ignoring the signature", () => {
    const a =
      "https://files.example.com/care-files/fil_01ABC.jpg?X-Amz-Signature=aaa&X-Amz-Expires=300";
    const b = "https://files.example.com/care-files/fil_01ABC.jpg?X-Amz-Signature=bbb#x";
    expect(imageCacheKey(a)).toBe("files.example.com/care-files/fil_01ABC.jpg");
    expect(imageCacheKey(a)).toBe(imageCacheKey(b));
  });

  it("keeps different objects apart", () => {
    expect(imageCacheKey("https://h/a.jpg?s=1")).not.toBe(imageCacheKey("https://h/b.jpg?s=1"));
  });

  it("gives no key to local and inline images", () => {
    expect(imageCacheKey("file:///doc/pending-uploads/card-photo-1.jpg")).toBeNull();
    expect(imageCacheKey("data:image/png;base64,AAAA")).toBeNull();
    expect(cachedImageSource("file:///x.jpg")).toEqual({ uri: "file:///x.jpg" });
  });

  it("builds the expo-image source", () => {
    expect(cachedImageSource("https://h/p/o.png?sig=1")).toEqual({
      uri: "https://h/p/o.png?sig=1",
      cacheKey: "h/p/o.png",
    });
  });
});
