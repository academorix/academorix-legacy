/**
 * The Legal Framework v2.2 approval record is a PRIVATE internal record (27 Nov 2026): it holds the
 * approved public texts and, beside them, the internal registers (decisions, technical and legal
 * items, provider reconciliation, retention, breach procedure, store checklist, version control),
 * which never go public. The signed record is kept in the private legal store, not in the
 * repository (CTO ruling of 28 Nov 2026 on FIG-88, option b): it quotes the former licence, its
 * authority and address, as approved, and the company-name rule keeps exactly three whole-file
 * exemptions, none of them the record. The public texts are built only from
 * `apps/academorix/docs/src/internal/policies/legal/v2.2/<slug>.en.md` (`packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs`).
 *
 * Held here, with git (tracked files only):
 *   1. no app, package, service or tool names the record (no import, route, rewrite, copy step),
 *      the company-name rule has no entry for it, only the generator, its module and the tests
 *      name the v2.2 folder, and no glob copies it;
 *   2. no tracked file is a copy of it (same bytes), so no `public/` folder serves it;
 *   3. the generator reads the nine `.en.md` and nothing else of the folder;
 *   4. the record is not in the repository: no tracked file (and nothing at its former path) is an
 *      approval record, by name, anywhere;
 *   5. the formatter (`.oxfmtrc.jsonc`) has no legal-specific ignore entry: every file of
 *      `apps/academorix/docs/src/internal/policies/legal` is formatted under the repository-wide rules only.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, matchesGlob, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const SELF = "apps/academorix/landing/scripts/__tests__/legal-record-private.test.mjs";

/** Where the record was tracked until it left the repository, and the approved copy's size and sha256. */
const RECORD = "apps/academorix/docs/src/internal/policies/legal/v2.2/approval-record.html";
const RECORD_BYTES = 107586;
const RECORD_SHA256 = "11fcd0a3ff0627d1cc9063291f342df03f4bd1d197dfb4f2ca91c2d31d5f8e2b";

const git = (...args) =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

/**
 * The paths of a file list that are an approval record by name (any folder, any case, any
 * separator or extension): what test 4 refuses.
 */
const approvalRecords = (files) => files.filter((f) => /approval[-_ .]?record/i.test(f));

/** `git grep -l` of a fixed string in the given paths; [] when nothing matches. */
function grepFiles(text, paths) {
  try {
    return git("grep", "-l", "-I", "-F", "-e", text, "--", ...paths)
      .trim()
      .split("\n")
      .filter(Boolean);
  } catch (e) {
    if (e.status === 1) return [];
    throw e;
  }
}

test("1: no app, package, service or tool names the approval record", async () => {
  // The rule's test plants the record's former path to prove the rule refuses it there; nothing
  // else names it, the rule itself included (it has no entry for the record).
  const RULE_TEST = "apps/academorix/landing/scripts/__tests__/company-name.test.mjs";
  const code = ["apps", "packages", "services", "tools", "ci", ".github", `:!${SELF}`];
  for (const name of ["approval-record", "legal/v2.2/approval"])
    assert.deepEqual(
      grepFiles(name, [...code, `:!${RULE_TEST}`]),
      [],
      `"${name}" is named in code`,
    );
  const { ALLOWLIST, EXEMPT } = await import("../company-name-rule.mjs");
  for (const list of [ALLOWLIST, EXEMPT])
    assert.deepEqual(
      Object.keys(list).filter((k) => /approval/i.test(k)),
      [],
      "the company-name rule has no entry for the record",
    );
});

test("1: only the generator, the legal modules and the tests name the v2.2 folder; no glob copies it", () => {
  const code = [
    "apps",
    "packages",
    "services",
    "tools",
    "ci",
    ".github",
    // the internal documents (docs/ on development) are not code: Window B keeps them in the docs app
    ":!apps/academorix/docs/src/internal",
  ];
  assert.deepEqual(
    grepFiles("apps/academorix/docs/src/internal/policies/legal/v2.2", code).sort(),
    [
      // The company-name rule names the v2.2 files it exempts (CTO-approved entries) and its test
      // checks those entries; neither reads them.
      "apps/academorix/landing/scripts/__tests__/company-name.test.mjs",
      "apps/academorix/landing/scripts/__tests__/legal-record-private.test.mjs",
      "apps/academorix/landing/scripts/__tests__/legal-v22.test.mjs",
      "apps/academorix/landing/scripts/company-name-rule.mjs",
      "apps/academorix/landing/src/constants/marketing/content/docs/legal-v22.generated.ts",
      "apps/academorix/landing/src/constants/marketing/content/docs/legal.constant.ts",
      "apps/academorix/landing/src/constants/marketing/content/legal-pin.constant.ts",
      "packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs",
      // Two later tests name the folder only to skip or quote it, never to read or copy it: the
      // no-VAT-claims check leaves published legal versions alone, and the DPIA surface test checks
      // the addendum cites the folder.
      "packages/figentra/i18n/src/core/check/__tests__/no-vat-claims.test.ts",
      "services/academorix/assistant/src/__tests__/security/dpia-surface.test.ts",
    ],
  );
  // A whole-folder copy or serve of the legal folders (CI path filters on apps/academorix/docs/src/internal/** only trigger runs).
  const globs = [
    "apps/academorix/docs/src/internal/policies/legal/**",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/**",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/*.html",
    "apps/academorix/docs/src/internal/policies/legal/*",
  ];
  for (const glob of globs)
    assert.deepEqual(grepFiles(glob, [...code, `:!${SELF}`]), [], `"${glob}" is copied or served`);
});

test("2: no tracked file is a copy of the record", () => {
  const files = git("ls-files", "-z").split("\0").filter(Boolean);
  const copies = files.filter((f) => {
    const p = resolve(ROOT, f);
    if (!existsSync(p)) return false;
    const st = statSync(p);
    return st.isFile() && st.size === RECORD_BYTES && sha256(p) === RECORD_SHA256;
  });
  assert.deepEqual(copies, []);
  // No public folder holds a file named after the record or the v2.2 folder.
  const pub = files.filter(
    (f) => /(^|\/)public\//.test(f) && /approval-record|legal[-_/]?v2[._-]?2/i.test(f),
  );
  assert.deepEqual(pub, []);
});

test("3: the generator reads the nine public texts and nothing else", async () => {
  const { SLUGS, SRC } =
    await import("../../../../../packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs");
  // v2.2 as corrected by v2.2.1 (ACA-3058); the v2.2 folder stays a frozen record.
  assert.equal(SRC, resolve(ROOT, "apps/academorix/docs/src/internal/policies/legal/v2.2.1"));
  const src = readFileSync(
    resolve(ROOT, "packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs"),
    "utf8",
  );
  assert.doesNotMatch(src, /readdirSync|\.html/, "the generator lists or reads other files");
  const sums = readFileSync(
    resolve(ROOT, "apps/academorix/docs/src/internal/policies/legal/v2.2.1/SHA256SUMS"),
    "utf8",
  );
  for (const line of sums.trim().split("\n")) {
    const name = line.split(/\s+/)[1];
    assert.ok(
      name === "CHANGES.md" || SLUGS.map((s) => `${s}.en.md`).includes(name),
      `SHA256SUMS lists ${name}`,
    );
  }
});

test("4: the record is not in the repository: no tracked approval record, nothing at its former path", () => {
  // CTO ruling, 28 Nov 2026 (FIG-88, option b): the signed record is kept in the private legal
  // store. It never comes back: not at its former path, not under another name or folder.
  const files = git("ls-files", "-z").split("\0").filter(Boolean);
  assert.deepEqual(approvalRecords(files), [], "an approval record is tracked");
  assert.equal(existsSync(resolve(ROOT, RECORD)), false, `${RECORD} is back in the checkout`);
});

test("4: must fail: an approval record put back, under any name or folder, is caught", () => {
  const planted = [
    RECORD,
    "apps/academorix/docs/src/internal/policies/legal/v2.2/approval-record.html.bak",
    "apps/academorix/docs/src/internal/policies/legal/v2.3/Approval-Record.htm",
    "apps/academorix/docs/src/internal/policies/legal/approval_record.pdf",
    "apps/academorix/landing/public/legal/approval record.html",
  ];
  const clean = [
    "apps/academorix/docs/src/internal/policies/legal/v2.2/CHANGES.md",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/README.md",
    SELF,
  ];
  assert.deepEqual(approvalRecords([...clean, ...planted]), planted);
  assert.deepEqual(approvalRecords(clean), []);
  // The real list with the record put back fails the check of the test above.
  const files = git("ls-files", "-z").split("\0").filter(Boolean);
  assert.notDeepEqual(approvalRecords([...files, RECORD]), []);
});

test("5: the formatter has no legal-specific ignore entry", () => {
  // The record left the repository (CTO, 28 Nov 2026), and with it its exact-path ignore: no entry
  // names a legal path, and every file of apps/academorix/docs/src/internal/policies/legal is formatted under the repository-wide rules.
  const config = readFileSync(resolve(ROOT, ".oxfmtrc.jsonc"), "utf8")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n")
    .replace(/,(\s*[\]}])/g, "$1");
  const { ignorePatterns } = JSON.parse(config);
  assert.deepEqual(
    ignorePatterns.filter((p) => /legal|approval/i.test(p)),
    [],
    "a legal-specific ignore entry",
  );
  const REPO_WIDE = new Set(["**/*.md", "**/*.yaml", "**/*.yml"]);
  const legal = git("ls-files", "-z", "--", "apps/academorix/docs/src/internal/policies/legal")
    .split("\0")
    .filter(Boolean);
  for (const f of [...legal, RECORD])
    assert.deepEqual(
      ignorePatterns.filter((p) => matchesGlob(f, p) && !REPO_WIDE.has(p)),
      [],
      `${f} is ignored by a legal-specific or wider entry`,
    );
});
