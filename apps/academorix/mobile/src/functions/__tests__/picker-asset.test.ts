import { describe, expect, it } from "vitest";

import { assetDraft, assetExtension } from "../picker-asset.function";

describe("assetExtension", () => {
  it("picks the extension by kind and mime type", () => {
    expect(assetExtension("photo", "image/png")).toBe("png");
    expect(assetExtension("photo", "image/heic")).toBe("jpg");
    expect(assetExtension("clip", "video/quicktime")).toBe("mov");
    expect(assetExtension("clip", "video/webm")).toBe("mp4");
  });
});

describe("assetDraft", () => {
  it("keeps what the picker sends", () => {
    expect(
      assetDraft(
        "photo",
        { uri: "file:///a.png", fileName: "a.png", mimeType: "image/png", fileSize: 12 },
        1,
      ),
    ).toEqual({ name: "a.png", mime: "image/png", sizeBytes: 12, url: "file:///a.png" });
  });

  it("fills a photo's missing name, mime type and size", () => {
    expect(assetDraft("photo", { uri: "file:///x" }, 42)).toEqual({
      name: "photo-42.jpg",
      mime: "image/jpeg",
      sizeBytes: 500_000,
      url: "file:///x",
    });
  });

  it("fills a clip's missing fields, and names a quicktime clip .mov", () => {
    expect(assetDraft("clip", { uri: "file:///v" }, 7)).toEqual({
      name: "clip-7.mp4",
      mime: "video/mp4",
      sizeBytes: 5_000_000,
      url: "file:///v",
    });
    expect(assetDraft("clip", { uri: "file:///v", mimeType: "video/quicktime" }, 7).name).toBe(
      "clip-7.mov",
    );
  });
});
