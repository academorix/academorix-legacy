import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  canOpenClip,
  lengthLabel,
  newestFirst,
  savedClipsView,
  type SavedClip,
} from "../saved-clip-model";

const clip = (id: string, savedAt: string, over: Partial<SavedClip> = {}): SavedClip => ({
  id,
  kind: "reel",
  title: id,
  savedAt,
  durationSec: 30,
  available: true,
  ...over,
});

describe("newestFirst", () => {
  it("puts the newest saved first and keeps the given order for equal times", () => {
    const out = newestFirst([
      clip("a", "2026-11-01T10:00:00Z"),
      clip("b", "2026-11-03T10:00:00Z"),
      clip("c", "2026-11-03T10:00:00Z"),
      clip("d", "2026-11-02T10:00:00Z"),
    ]);
    expect(out.map((c) => c.id)).toEqual(["b", "c", "d", "a"]);
  });

  it("does not change the list it was given", () => {
    const given = [clip("a", "2026-11-01T10:00:00Z"), clip("b", "2026-11-03T10:00:00Z")];
    newestFirst(given);
    expect(given.map((c) => c.id)).toEqual(["a", "b"]);
  });
});

describe("lengthLabel", () => {
  it("is m:ss, and nothing for an unknown or non-positive length", () => {
    expect(lengthLabel(75)).toBe("1:15");
    expect(lengthLabel(9)).toBe("0:09");
    expect(lengthLabel(600)).toBe("10:00");
    expect(lengthLabel(null)).toBeNull();
    expect(lengthLabel(0)).toBeNull();
    expect(lengthLabel(Number.NaN)).toBeNull();
  });
});

describe("savedClipsView", () => {
  it("is loading with no answer, an error when the read failed, empty or the list otherwise", () => {
    expect(savedClipsView({ items: undefined, isError: false })).toBe("loading");
    expect(savedClipsView({ items: undefined, isError: true })).toBe("error");
    expect(savedClipsView({ items: [], isError: false })).toBe("empty");
    expect(savedClipsView({ items: [clip("a", "2026-11-01T10:00:00Z")], isError: true })).toBe(
      "list",
    );
  });
});

describe("a clip that is gone", () => {
  it("is never opened", () => {
    expect(canOpenClip(clip("a", "2026-11-01T10:00:00Z", { available: false }))).toBe(false);
    expect(canOpenClip(clip("a", "2026-11-01T10:00:00Z"))).toBe(true);
  });
});

describe("the list component", () => {
  const src = readFileSync(
    join(fileURLToPath(new URL(".", import.meta.url)), "..", "saved-clips-list.tsx"),
    "utf8",
  );

  it("opens only an available clip, removes each one on its own, retries a failed read", () => {
    expect(src).toContain("...(open ? { onPress: () => onOpen(clip) } : {})");
    expect(src).toContain("clips.saved.remove.${clip.id}");
    expect(src).toContain("onAction={onRetry}");
  });

  it("is props-driven: no hook of the api package, no fetch", () => {
    expect(src).not.toContain("@academorix/api");
    expect(src).not.toContain("fetch(");
  });
});
