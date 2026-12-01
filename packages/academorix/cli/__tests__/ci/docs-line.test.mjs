// The "Docs:" line (ACA-2687; apps/academorix/docs/src/internal/standards/docs.md, "Keeping pages true"; packages/academorix/cli/src/core/scripts/ci/docs-line.script.mjs).
//   - the line is read in both forms, with its pages or its reason; the template's hints are not read
//   - pages name a Help Centre product and three slugs; a reason is required
//   - only a console, app or catalogue change needs it (tests aside)
//   - REPORT ONLY (owner decision 11): a warning and exit 0; --strict alone fails
//   - ci.yml runs it on pull requests without --strict, the body through the environment; the template asks for it
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

import {
  docsLineVerdict,
  escapeData,
  parseDocsLine,
  productSlugs,
  userFacing,
} from "../../src/core/scripts/ci/docs-line.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../..");
const products = productSlugs();

test("the product tabs come from the Help Centre's products.ts", () => {
  for (const p of ["start", "academorix", "app", "pay", "care", "developers"])
    assert.ok(products.includes(p), p);
  assert.ok(!products.includes("live"), "the stages are not products");
});

test("Docs: needed reads one or more pages; Docs: none reads its reason", () => {
  assert.deepEqual(parseDocsLine("What.\n\nDocs: needed pay/refunds/refunds\n", products), {
    kind: "needed",
    pages: ["pay/refunds/refunds"],
  });
  assert.deepEqual(
    parseDocsLine("**Docs:** needed `/pay/refunds/refunds/`, academorix/people/athletes", products)
      .pages,
    ["pay/refunds/refunds", "academorix/people/athletes"],
  );
  assert.deepEqual(parseDocsLine("- Docs: none (internal refactor)", products), {
    kind: "none",
    reason: "internal refactor",
  });
});

test("a missing, empty, malformed or doubled line is named as such", () => {
  assert.equal(parseDocsLine("", products).kind, "missing");
  assert.equal(parseDocsLine(null, products).kind, "missing");
  assert.equal(parseDocsLine("<!-- Docs: none (hint) -->", products).kind, "missing", "a hint");
  const cases = [
    ["Docs: ", /neither/],
    ["Docs: none", /neither/],
    ["Docs: none ()", /needs a reason/],
    ["Docs: needed pay/refunds", /not <product>\/<section>\/<page>/],
    ["Docs: needed Pay/Refunds/Refunds", /lowercase/],
    ["Docs: needed nowhere/refunds/refunds", /not a Help Centre product/],
    ["Docs: none (a)\nDocs: none (b)", /more than one/],
  ];
  for (const [body, why] of cases) {
    const line = parseDocsLine(body, products);
    assert.equal(line.kind, "invalid", body);
    assert.match(line.why, why, body);
  }
});

test("only console, app and catalogue changes need the line, tests aside", () => {
  assert.deepEqual(
    userFacing([
      "apps/academorix/console/src/components/x.tsx",
      "apps/academorix/console/src/components/x.test.tsx",
      "apps/academorix/mobile/src/app/(tabs)/home.tsx",
      "apps/academorix/mobile/scripts/build.mjs",
      "packages/figentra/i18n/assets/lang/en.json",
      "services/money/finance/api.ts",
      "apps/academorix/docs/src/content/docs/pay/refunds/refunds.mdx",
    ]),
    [
      "apps/academorix/console/src/components/x.tsx",
      "apps/academorix/mobile/src/app/(tabs)/home.tsx",
      "packages/figentra/i18n/assets/lang/en.json",
    ],
  );
});

test("the verdict: a valid line is fine, a missing one warns only on a user-facing change", () => {
  const ui = ["apps/academorix/console/src/a.tsx"];
  assert.equal(docsLineVerdict({ body: "Docs: none (copy only)", changed: ui, products }).ok, true);
  assert.equal(docsLineVerdict({ body: "", changed: ["services/x.ts"], products }).ok, true);
  const bad = docsLineVerdict({ body: "", changed: ui, products });
  assert.equal(bad.ok, false);
  assert.match(
    bad.message,
    /no Docs: line\. This pull request changes apps\/academorix\/console\/src\/a\.tsx\./,
  );
  assert.equal(escapeData("50%\nnext"), "50%25%0Anext");
});

test("report only: a warning and exit 0; --strict fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "docs-line-"));
  const body = join(dir, "body.md");
  const changed = join(dir, "changed.txt");
  writeFileSync(body, "No line here.\n");
  writeFileSync(changed, "apps/academorix/console/src/a.tsx\n");
  const run = (...extra) =>
    spawnSync(
      process.execPath,
      [
        join(here, "../../src/core/scripts/ci/docs-line.script.mjs"),
        "--body-file",
        body,
        "--changed-file",
        changed,
        ...extra,
      ],
      { encoding: "utf8" },
    );
  const report = run();
  assert.equal(report.status, 0);
  assert.match(report.stdout, /^::warning title=Docs line \(report only\)::no Docs: line/m);
  const strict = run("--strict");
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /^::error title=Docs line::/m);
  writeFileSync(body, "Docs: needed pay/refunds/refunds\n");
  const ok = run("--strict");
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /^::notice title=Docs line::Docs: needed pay\/refunds\/refunds/m);
});

test("ci.yml runs it on pull requests, report only, the body through the environment", () => {
  const text = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const job = parse(text).jobs["docs-line"];
  assert.ok(job, "ci.yml has a docs-line job");
  assert.equal(job.if, "github.event_name == 'pull_request'");
  assert.equal(job["continue-on-error"], true);
  assert.deepEqual(job.permissions, { contents: "read" });
  const step = job.steps.find(
    (s) => typeof s.run === "string" && s.run.includes("docs-line.script.mjs"),
  );
  assert.ok(step, "a step runs packages/academorix/cli/src/core/scripts/ci/docs-line.script.mjs");
  assert.ok(!step.run.includes("--strict"), "report only until Phase 1 ends (owner decision 11)");
  assert.ok(!step.run.includes("${{"), "no expression in the shell text");
  assert.equal(step.env.PR_BODY, "${{ github.event.pull_request.body }}");
  assert.equal(job.steps[0].with["fetch-depth"], 2, "the merge commit and its base");
});

test("the pull request template asks for the line", () => {
  const template = readFileSync(join(root, ".github/pull_request_template.md"), "utf8");
  assert.match(template, /^Docs: $/m);
  assert.equal(
    parseDocsLine(template, products).kind,
    "invalid",
    "left empty, the line is flagged",
  );
});
