import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/* MOB-dark-1: dark mode is dark everywhere — screens take theme tokens, never a fixed white. */

const ROOT = join(__dirname, "..", "..", "..");

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });

// QR codes need a white quiet zone in both modes to stay scannable: the tile under a QR is fixed white.
const ALLOWED = new Set([
  "src/app/security/two-factor.tsx",
  "src/app/safety/code.tsx",
  // The mobile revamp's QR tiles: the staff pay link, the staff ID gate display, the Wallet pass
  // (in-app code) and the ticket back.
  "src/components/front-desk/desk-pay-link.tsx",
  "src/components/staff/me-id-gate.tsx",
  "src/components/wallet/pass-face.tsx",
  "src/components/wallet/ticket-back.tsx",
]);

const WHITE_BG = [
  /\bbg-white\b/,
  /backgroundColor:\s*["'](#fff|#ffffff|white)["']/i,
  /backgroundColor=["'](#fff|#ffffff|white)["']/i,
];

describe("dark mode", () => {
  it("no screen or component paints a hard-coded white background", () => {
    const offenders = [join(ROOT, "src", "app"), join(ROOT, "src", "components")]
      .flatMap(files)
      .map((f) => relative(ROOT, f))
      .filter((f) => !ALLOWED.has(f))
      .filter((f) => {
        const src = readFileSync(join(ROOT, f), "utf8");
        return WHITE_BG.some((re) => re.test(src));
      });
    expect(offenders).toEqual([]);
  });

  it("the root layout gives React Navigation a theme built from the app's tokens", () => {
    const src = readFileSync(join(ROOT, "src", "src", "app", "_layout.tsx"), "utf8");
    // Without it every native stack / NativeTabs container is the light DefaultTheme.
    expect(src).toMatch(/<ThemeProvider value=\{navTheme\}>/);
    expect(src).toMatch(/dark \? DarkTheme : DefaultTheme/);
    expect(src).toMatch(/background,\s*card: background,\s*text: foreground/);
  });
});
