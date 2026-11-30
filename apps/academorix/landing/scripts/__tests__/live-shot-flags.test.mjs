/**
 * Guardrail (ACA-2321): a product screen's CSS stand-in flags (`<span class="flag ae">`) are drawn
 * as the real flags of the site's one flag set, and every stand-in the generated shots carry has
 * artwork. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { realFlags } from "../../src/components/land/kit/live-shot-flags.ts";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("a stand-in becomes the real flag, keeping its class and attributes", () => {
  const out = realFlags('<b><span class="flag eu" aria-hidden="true"></span>EU</b>');
  assert.match(
    out,
    /^<b><span class="flag eu" data-flag aria-hidden="true" style="position:relative;overflow:hidden;background:none;"><svg /,
  );
  assert.match(
    out,
    /<svg aria-hidden="true" focusable="false" style="display:block;width:100%;height:100%"/,
  );
  // the EU's twelve stars, not a plain blue box
  assert.match(out, /fill="#FC0"/i, "the EU flag has its gold stars");
  assert.match(out, /box-shadow:inset 0 0 0 1px var\(--border\)/);
  assert.match(out, /<\/span>EU<\/b>$/);
});

test("an inline style is kept after the flag's own", () => {
  const out = realFlags('<span class="flag ae" aria-hidden="true" style="margin-top: 2px"></span>');
  assert.match(out, /style="position:relative;overflow:hidden;background:none;margin-top: 2px"/);
  assert.equal((out.match(/style="position:relative/g) ?? []).length, 1);
});

test("markup without a stand-in, or with an unknown code, is returned as it is", () => {
  const plain = '<span class="flagged">x</span><span class="flag zz"></span>';
  assert.equal(realFlags(plain), plain);
  assert.equal(realFlags("<p>no flags</p>"), "<p>no flags</p>");
});

test("every stand-in in the generated shots has artwork", () => {
  const root = join(WEB, "src", "constants", "marketing", "live-shots", "generated");
  const codes = new Set();
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith(".ts"))
        for (const m of readFileSync(p, "utf8").matchAll(/class=\\?"flag ([a-z]{2})\\?"/g))
          codes.add(m[1]);
    }
  };
  walk(root);
  assert.ok(codes.size > 0, "no stand-in found: the test reads the wrong folder");
  for (const code of codes) {
    const out = realFlags(`<span class="flag ${code}"></span>`);
    assert.match(out, /<svg /, `no artwork for "${code}"`);
  }
});
