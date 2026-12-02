// `pnpm --filter @academorix/docs test`: the facts the coming page parts show are read from the
// code, never typed on a page (ACA-2684; apps/academorix/docs/src/internal/standards/docs-frontmatter.md).
//   - the status badge comes from flags.ts and the product's stage, with words in en, ar and ru
//   - "Needs:" is the iam catalogue's label for the page's permission key
//   - lib/product-facts.generated.json is current with flags.ts and the iam catalogue
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { pageFacts, STATUS_WORDS } from "../../src/functions/page-facts.ts";
import { pageStatus, permissionFact } from "../../src/functions/products.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");
const facts = JSON.parse(
  readFileSync(join(app, "src", "functions", "product-facts.generated.json"), "utf8"),
);

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const articles = files(content).filter((f) => f.endsWith(".mdx"));

test("the status comes from flags.ts and the product's stage, in every language", () => {
  const pilotOn = Object.keys(facts.modules).find((k) => facts.modules[k].pilot);
  const pilotOff = Object.keys(facts.modules).find((k) => !facts.modules[k].pilot);
  assert.deepEqual(pageStatus("academorix", pilotOn), { kind: "live", noindex: false });
  assert.deepEqual(pageStatus("academorix", pilotOff), { kind: "academy", noindex: false });
  assert.deepEqual(pageStatus("start", "none"), { kind: "live", noindex: false });
  assert.deepEqual(pageStatus("studio", "studio"), { kind: "beta", noindex: false });
  assert.deepEqual(pageStatus("oversight", "none"), { kind: "invitation", noindex: true });
  assert.deepEqual(pageStatus("developers", "none"), { kind: "beta", noindex: false });
  assert.deepEqual(pageStatus("planner", "none"), { kind: "coming", noindex: false });
  assert.equal(pageStatus("academorix", "notAModule"), null);
  assert.equal(pageStatus("nowhere", "none"), null);
  for (const words of Object.values(STATUS_WORDS)) {
    for (const kind of ["live", "academy", "beta", "invitation"])
      assert.ok(words[kind]?.trim(), `${kind} has words`);
    assert.equal(Object.hasOwn(words, "coming"), false, "there is no Coming badge");
  }
  // An operator turns a module on per academy (flags.ts), so the chip never says the academy did.
  assert.equal(STATUS_WORDS.en.academy, "Off until your academy asks", "the states board's words");
  assert.equal(STATUS_WORDS.en.invitation, "Beta, by invitation");
  for (const words of Object.values(STATUS_WORDS))
    assert.doesNotMatch(Object.values(words).join(" "), /Turned on by|Coming/);
  // A Coming product shows no badge; the Developers tab is Beta (ACA-2680 item 4).
  assert.equal(
    pageFacts({ product: "planner", status: "none", permission: "none" }, "en")?.status,
    null,
  );
  assert.deepEqual(
    pageFacts({ product: "developers", status: "none", permission: "none" }, "en")?.status,
    { kind: "beta", words: "Beta" },
  );
  // Stays in step with the code: a module switched off by default in flags.ts shows the badge.
  const flags = readFileSync(join(root, "packages/academorix/api/src/core/flags.ts"), "utf8");
  assert.match(flags, new RegExp(`^  ${pilotOff}: \\{[^}]*pilot: false`, "m"));
});

test("Needs: is the iam catalogue's label, never typed on the page", () => {
  const perms = readFileSync(
    join(root, "packages/academorix/iam/src/core/permissions/permissions.ts"),
    "utf8",
  );
  const fact = permissionFact("athletes.status");
  assert.equal(fact?.label, "Suspend, reactivate and archive athletes");
  assert.ok(perms.includes(`label: "${fact.label}"`), "the label is the catalogue's own");
  assert.equal(fact.labelLang, "en");
  assert.equal(permissionFact("none"), null);
  assert.equal(permissionFact("athletes.fly"), null);
  const page = pageFacts({ product: "pay", status: "invoices", permission: "invoices.pay" }, "ar");
  assert.equal(page?.status.words, STATUS_WORDS.ar.live);
  assert.equal(page?.needs?.key, "invoices.pay");
  for (const f of articles) {
    const body = readFileSync(join(content, f), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
    assert.doesNotMatch(body, /^Needs:/m, `${f}: "Needs:" is a page part, not typed text`);
  }
});

test("the product facts are current with flags.ts and the iam catalogue", () => {
  const r = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-transform-types",
      "--import",
      "../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs",
      "scripts/product-facts-gen.mjs",
      "--check",
    ],
    { cwd: app, encoding: "utf8" },
  );
  assert.equal(r.status, 0, `${r.stderr}${r.stdout}`);
});
