import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// HIGH RISK (verdict M15): the pass holds a live gate code and the child's name. No general share
// API may touch it (it could be sent on through any app), and the signed file is never written to
// disk. Source test over the whole wallet folder and the wallet route.

const ROOT = join(__dirname, "..", "..", "..", "..");
const files = [
  ...readdirSync(join(__dirname, ".."))
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(".test.ts"))
    .map((f) => join(__dirname, "..", f)),
  join(ROOT, "src", "src", "app", "wallet.tsx"),
  // The routes that open the pass sheet and the hub rows that lead to it.
  join(ROOT, "src", "src", "app", "wallet-pass", "[athleteId].tsx"),
];

/** Code without comments (the explanations name what they forbid). */
const code = (file: string) =>
  readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("the wallet pass flow does not call a general share API", () => {
  it("scans the wallet sources", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  it("no Share, Sharing, shareAsync or expo-sharing anywhere in it", () => {
    for (const f of files) {
      const src = code(f);
      expect(src, f).not.toMatch(/\bShare\b/);
      expect(src, f).not.toMatch(
        /\bSharing\b|shareAsync|expo-sharing|activityType|excludedActivityTypes/,
      );
    }
  });

  it("the signed Apple file is never written to disk", () => {
    for (const f of files) {
      const src = code(f);
      expect(src, f).not.toMatch(/openApplePass|\.pkpass`|new File\(/);
      expect(src, f).not.toMatch(/\.write\(/);
    }
  });
});
