/*
 * Print the semantic theme's key contrast ratios and field-fill separation (light + dark).
 * Run: node --no-warnings --import ../../tools/scripts/ts-resolve.mjs scripts/contrast-report.ts
 */
import { BASELINE_DECLARED } from "../src/core/baseline";
import { contrastRatio, toOklch } from "../src/core/color";
import { completeDerived } from "../src/core/derive";
import type { ColorMode, TokenName } from "../src/core/tokens";

const pairs: [TokenName, TokenName][] = [
  ["foreground", "background"],
  ["muted", "background"],
  ["muted", "surface"],
  ["field-foreground", "field-background"],
  ["field-placeholder", "field-background"],
  ["focus", "field-background"],
  ["focus", "background"],
  ["accent-foreground", "accent"],
  ["link", "surface"],
];

for (const mode of ["light", "dark"] as ColorMode[]) {
  const t = completeDerived(BASELINE_DECLARED[mode], mode);
  const ground = toOklch(t.background);
  console.log(`\n${mode}`);
  for (const [fg, bg] of pairs)
    console.log(
      `  ${fg} on ${bg}: ${contrastRatio(toOklch(t[fg]), toOklch(t[bg]), ground).toFixed(2)}:1`,
    );
  const f = toOklch(t["field-background"]).l;
  console.log(
    `  field ΔL vs background ${Math.abs(f - toOklch(t.background).l).toFixed(3)}, vs surface ${Math.abs(f - toOklch(t.surface).l).toFixed(3)}, vs overlay ${Math.abs(f - toOklch(t.overlay).l).toFixed(3)}`,
  );
  console.log(
    `  field fill vs background ${contrastRatio(toOklch(t["field-background"]), toOklch(t.background), ground).toFixed(2)}:1, vs surface ${contrastRatio(toOklch(t["field-background"]), toOklch(t.surface), ground).toFixed(2)}:1`,
  );
}
