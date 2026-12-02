// Splits the shared assets/lang/<lang>.json into assets/lang/<lang>/<namespace>.json (namespace = first key
// segment). Keys stay fully dotted, so the merged catalog equals the old one.
// Usage: node scripts/split-catalogs.mjs [--write]   (dry run by default; prints counts)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "locales");
const write = process.argv.includes("--write");
for (const lang of ["en", "ar", "ru"]) {
  const all = JSON.parse(readFileSync(join(root, `${lang}.json`), "utf8"));
  const byNs = {};
  for (const [k, v] of Object.entries(all)) (byNs[k.split(".")[0]] ??= {})[k] = v;
  for (const [ns, msgs] of Object.entries(byNs)) {
    console.log(`${lang}/${ns}.json  ${Object.keys(msgs).length} keys`);
    if (!write) continue;
    mkdirSync(join(root, lang), { recursive: true });
    writeFileSync(join(root, lang, `${ns}.json`), `${JSON.stringify(msgs, null, 2)}\n`);
  }
}
