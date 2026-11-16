import { describe, expect, it, vi } from "vitest";

import type { AcademorixClient } from "../client";
import { marketingKeys } from "./marketing";
import {
  endSitePreviewIfOpen,
  mintSharedPreview,
  previewRenewIn,
  resetSharedPreview,
  websiteKeys,
} from "./website";

describe("Website editor hooks (sites-builder §3, §10)", () => {
  it("keeps the editor's key under marketing, so any marketing write refreshes it", () => {
    expect(websiteKeys.editor.slice(0, 1)).toEqual([...marketingKeys.all]);
    // …but apart from the old editor's key (its invalidation is `exact`).
    expect(websiteKeys.editor).not.toEqual(marketingKeys.site);
  });

  it("renews the preview token 90 s before it runs out, never sooner than every 30 s", () => {
    const now = Date.parse("2026-11-12T10:00:00Z");
    expect(previewRenewIn("2026-11-12T10:10:00Z", now)).toBe(10 * 60_000 - 90_000);
    expect(previewRenewIn("2026-11-12T10:01:00Z", now)).toBe(30_000);
    expect(previewRenewIn("2026-11-12T09:59:00Z", now)).toBe(30_000);
    expect(previewRenewIn("not a time", now)).toBe(30_000);
  });

  it("ends no preview at sign-out when none was opened in this tab", async () => {
    const endSitePreview = vi.fn(async () => undefined);
    await endSitePreviewIfOpen({ endSitePreview } as unknown as AcademorixClient);
    expect(endSitePreview).not.toHaveBeenCalled();
  });

  it("two mounts minting at once share one token: the second joins the mint in flight", async () => {
    resetSharedPreview();
    let n = 0;
    const mintSitePreview = vi.fn(async (current?: string) => ({
      token: current ?? `token-${++n}`,
      expiresAt: "2026-11-12T10:10:00Z",
    }));
    const api = { mintSitePreview } as unknown as AcademorixClient;
    const [a, b] = await Promise.all([mintSharedPreview(api), mintSharedPreview(api)]);
    expect(mintSitePreview).toHaveBeenCalledTimes(1);
    expect(a.token).toBe(b.token);
    // A renewal presents the tab's token, so the server keeps the same one.
    await mintSharedPreview(api);
    expect(mintSitePreview).toHaveBeenLastCalledWith(a.token);
    resetSharedPreview();
  });

  it("another client never reuses a token it did not mint", async () => {
    resetSharedPreview();
    const first = vi.fn(async () => ({ token: "one", expiresAt: "2026-11-12T10:10:00Z" }));
    const second = vi.fn(async (_current?: string) => ({
      token: "two",
      expiresAt: "2026-11-12T10:10:00Z",
    }));
    await mintSharedPreview({ mintSitePreview: first } as unknown as AcademorixClient);
    await mintSharedPreview({ mintSitePreview: second } as unknown as AcademorixClient);
    expect(second).toHaveBeenCalledWith(undefined);
    resetSharedPreview();
  });
});
