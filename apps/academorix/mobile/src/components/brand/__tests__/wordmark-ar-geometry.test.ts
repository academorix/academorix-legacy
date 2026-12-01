import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { WORDMARK_AR } from "../wordmark-ar-geometry";

const asset = (mode: "light" | "dark") =>
  readFileSync(
    new URL(
      `../../../../../../../packages/academorix/brand/assets/logos/wordmark-ar-${mode}.svg`,
      import.meta.url,
    ),
    "utf8",
  );

describe("the phone's Arabic wordmark", () => {
  it.each(["light", "dark"] as const)("is the brand kit's %s asset, unchanged", (mode) => {
    const svg = asset(mode);
    expect(svg).toContain(`viewBox="${WORDMARK_AR.viewBox}"`);
    expect(svg).toContain(`points="${WORDMARK_AR.bar}"`);
    expect(svg).toContain(`transform="${WORDMARK_AR.nameTransform}" d="${WORDMARK_AR.name}"`);
  });
});
