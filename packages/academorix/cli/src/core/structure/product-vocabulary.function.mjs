// Product words inside the platform: a second signal next to the import graph. A platform file that names
// "venue", "video" or "payroll" holds knowledge of a product even when it imports none of its code (a setting
// key, a purpose, a flag, a switch). Counts files, not lines; tests and generated files are left out.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { makeLocator } from "./product-map.function.mjs";

export const VOCABULARY = {
  venue: /\b(venue|facilit(?:y|ies))\b/i,
  vision: /\b(video|camera|highlight|skill[_ -]?clip)\b/i,
  oversight: /\b(oversight|authorit(?:y|ies)|inspection)\b/i,
  care: /\b(safeguarding|medical|pickup|incident|consent centre)\b/i,
  competitions: /\b(fixture|competition|match[_ -]?event|ladder)\b/i,
  studio: /\b(studio|tactics board)\b/i,
  community: /\bcommunity\b/i,
  desk: /\b(front[- ]?desk|day[_ -]?pass|cashier|till)\b/i,
  workforce: /\b(payroll|rota|timesheet|workforce|pay[_ -]?run)\b/i,
  shop: /\b(storefront|shop|inventory)\b/i,
  sites: /\b(site[_ -]?builder|site[_ -]?document|sites renderer)\b/i,
  showcase: /\b(player[_ -]?card|showcase)\b/i,
  id: /\b(person[_ -]?registry|academorix id|global id)\b/i,
  pay: /\b(stripe|payment[_ -]?provider)\b/i,
};

const SKIP =
  /(\.|\/)(test|spec|int|contract|e2e)\.[a-z]+$|(^|\/)(__tests__|generated|encore\.gen)\//;

/** For each platform unit: product word -> number of non-test source files naming it, with up to 3 example files. */
export function vocabularyLeaks(root, files, units, placer) {
  const locate = makeLocator(units);
  const out = {};
  for (const f of files) {
    if (!/\.(ts|tsx|mjs)$/.test(f) || SKIP.test(f)) continue;
    const id = locate(f);
    if (!id || placer.ofFile(id, f).product !== "platform") continue;
    const text = readFileSync(resolve(root, f), "utf8");
    for (const [word, re] of Object.entries(VOCABULARY)) {
      if (!re.test(text)) continue;
      const cell = ((out[id] ??= {})[word] ??= { files: 0, examples: [] });
      cell.files += 1;
      if (cell.examples.length < 3) cell.examples.push(f.slice(id.length + 1));
    }
  }
  return out;
}
