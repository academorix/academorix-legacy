/**
 * Every code-owned UI string (`tx("…")` in components, the console-frame paths, the player-card
 * demo data and the sport registry's attribute words) has an Arabic and a Russian entry in
 * `lib/marketing/ui-copy/{ar,ru}.json`, and every `{token}` survives translation.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { uiCopyKeys } from "./ui-copy-keys.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const tokens = (s) => [...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort();

for (const locale of ["ar", "ru"]) {
  test(`${locale}: every UI string is translated, tokens intact`, async () => {
    const dict = JSON.parse(
      readFileSync(join(ROOT, `lib/marketing/ui-copy/${locale}.json`), "utf8"),
    );
    const keys = await uiCopyKeys();
    const missing = keys.filter((k) => !(k in dict));
    assert.deepEqual(missing, [], `${missing.length} untranslated:\n  ${missing.join("\n  ")}`);
    const broken = keys.filter(
      (k) =>
        tokens(k).join() !== [...new Set(tokens(dict[k]))].sort().join() && !/plural/.test(dict[k]),
    );
    assert.deepEqual(broken, [], "tokens changed");
  });
}
