/**
 * The English keys of the code-owned UI copy (`lib/marketing/ui-copy`): `tx("…")` literals in
 * components, console-frame paths, `word:`/`label:` data the mockups pass through `tx`, the
 * player-card demo data and the sport registry's attribute words. Used by `ui-copy.test.mjs`.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import "../../../tools/scripts/ts-resolve.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

const unq = (s) => JSON.parse(s.startsWith("'") ? `"${s.slice(1, -1).replace(/"/g, '\\"')}"` : s);
const STR = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;

export async function uiCopyKeys() {
  const keys = new Set();
  for (const f of files(join(ROOT, "components"))) {
    const src = readFileSync(f, "utf8");
    if (!/useTx|uiT\(/.test(src)) continue;
    for (const m of src.matchAll(new RegExp(String.raw`\btx\(\s*${STR}`, "g"))) keys.add(unq(m[1]));
    for (const m of src.matchAll(new RegExp(String.raw`\bpath=${STR}`, "g"))) keys.add(unq(m[1]));
    for (const m of src.matchAll(new RegExp(String.raw`\b(?:word|label): ${STR}`, "g")))
      keys.add(unq(m[1]));
  }
  const { SPORT_CARDS, TIER_LABEL } = await import("../lib/marketing/sport-cards.ts");
  const { SPORTS } = await import("@academorix/domain");
  const add = (v) => typeof v === "string" && /[A-Za-z]/.test(v) && keys.add(v);
  for (const t of Object.values(TIER_LABEL)) add(t);
  for (const c of SPORT_CARDS) {
    for (const k of ["name", "season", "position", "belt", "nextGrading", "best"]) add(c[k]);
    add(c.athlete.firstName);
    add(c.athlete.group);
    add(c.headline?.event);
    for (const list of [c.stats, c.line, c.skills, c.techniques, c.apparatus])
      for (const s of list ?? []) add(s.label);
    for (const p of c.pbs ?? []) add(p.event);
    for (const e of c.events ?? []) add(e.event);
  }
  for (const s of Object.values(SPORTS))
    for (const a of s.attributeSet.attributes) {
      add(a.label);
      add(a.group);
      for (const o of a.options ?? []) add(o);
      if (a.unit && a.unit !== "s") add(a.unit);
    }
  return [...keys].sort();
}
