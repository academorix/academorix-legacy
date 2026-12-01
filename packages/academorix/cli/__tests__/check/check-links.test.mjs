#!/usr/bin/env node
/* Tests for check-links.mjs (ACA-2146, ui.md 5g.16): node:test, temp directories and the real tree. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { scanText } from "../../src/core/scripts/check/check-links.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-links.script.mjs");

const rules = (rel, text) => scanText(rel, text).map((f) => f.rule);

test("flags an outside shortener in any template or code", () => {
  assert.deepEqual(rules("apps/academorix/landing/lib/x.ts", `const u = "https://bit.ly/abc";`), [
    "outside-shortener",
  ]);
  assert.deepEqual(
    rules("packages/academorix/emails/src/core/emails/a.tsx", `href="//tinyurl.com/x"`),
    ["outside-shortener"],
  );
  assert.deepEqual(rules("services/academorix/comms/marketing/a.ts", `"Visit rb.gy/x"`), [
    "outside-shortener",
  ]);
  assert.deepEqual(rules("apps/academorix/mobile/i18n/en.json", `{"a": "see https://t.co/abc"}`), [
    "outside-shortener",
  ]);
});

test("does not flag our own hosts or look-alike code", () => {
  assert.deepEqual(
    rules("apps/academorix/landing/lib/x.ts", `const u = "https://go.academorix.com/abc";`),
    [],
  );
  assert.deepEqual(rules("apps/academorix/landing/lib/x.ts", `const r = (t.co/2);`), []);
  assert.deepEqual(
    rules("apps/academorix/landing/lib/x.ts", `const host = "rabbit.ly.example";`),
    [],
  );
  assert.deepEqual(rules("apps/academorix/landing/lib/x.ts", `import x from "./bit.lyrics";`), []);
});

test("flags tracking on transactional and auth surfaces", () => {
  assert.deepEqual(
    rules(
      "services/academorix/academy/people/src/modules/family_invites/actions/invites.action.ts",
      "`${base}/invite/${t}?utm_source=email`",
    ),
    ["tracked-transactional-link"],
  );
  assert.deepEqual(rules("services/academorix/money/commerce/pay.ts", "withUtm(payUrl, utm)"), [
    "tracked-transactional-link",
  ]);
  assert.deepEqual(
    rules("packages/academorix/emails/src/core/emails/a.tsx", `href={u + "&gclid=1"}`),
    ["tracked-transactional-link"],
  );
  assert.deepEqual(rules("services/platform/notifications/email.ts", `{ click_tracking: true }`), [
    "tracked-transactional-link",
  ]);
  assert.deepEqual(rules("services/platform/notifications/email.ts", `trackOpens = true`), [
    "tracked-transactional-link",
  ]);
  assert.deepEqual(rules("packages/figentra/identity/src/a.ts", `"&mc_eid=x"`), [
    "tracked-transactional-link",
  ]);
});

test("leaves public links, field names, tests and docs alone", () => {
  // Campaigns and Marketing → Short links carry UTM by design.
  assert.deepEqual(
    rules(
      "services/academorix/comms/marketing/src/modules/short_links/actions/short-links.action.ts",
      "withUtm(req.targetUrl, u)",
    ),
    [],
  );
  // The landing is a public surface, not transactional.
  assert.deepEqual(rules("apps/academorix/landing/lib/a.ts", "?utm_source=x"), []);
  // A field named gclid is not a link parameter.
  assert.deepEqual(
    rules(
      "services/platform/identity/tenancy/src/modules/tenancy/functions/signup-conversion.function.ts",
      "gclid?: string;",
    ),
    [],
  );
  // Off-by-default is fine.
  assert.deepEqual(rules("services/platform/notifications/e.ts", "click_tracking: false"), []);
  assert.deepEqual(rules("services/a/b.test.ts", `"https://bit.ly/x?utm_source=x"`), []);
  assert.deepEqual(
    rules("apps/academorix/help/src/internal/standards/ui.md", "never bit.ly/x"),
    [],
  );
  assert.deepEqual(
    rules(
      "services/platform/identity/tenancy/src/database/seeders/demo-world-platform.seeder.ts",
      "?utm_source=qr",
    ),
    [],
  );
});

test("CLI fails on a finding and passes on a clean tree", () => {
  const root = mkdtempSync(join(tmpdir(), "check-links-"));
  try {
    mkdirSync(join(root, "services", "academy", "people"), { recursive: true });
    writeFileSync(join(root, "services", "academy", "people", "ok.ts"), `export const u = "/x";\n`);
    let r = spawnSync(process.execPath, [script, "--root", root], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /check-links: ok \(1 files scanned\)/);
    writeFileSync(
      join(root, "services", "academy", "people", "bad.ts"),
      "export const u = `https://bit.ly/x?utm_source=a`;\n",
    );
    r = spawnSync(process.execPath, [script, "--root", root], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /bad\.ts:1: outside URL shortener/);
    assert.match(r.stderr, /bad\.ts:1: a UTM parameter/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the real tree is clean", () => {
  const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
