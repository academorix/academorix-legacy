/**
 * The Legal Framework v2.2 approval record is a PRIVATE internal record (27 Nov 2026): it holds the
 * approved public texts and, beside them, the internal registers (decisions, technical and legal
 * items, provider reconciliation, retention, breach procedure, store checklist, version control),
 * which never go public. Its home in the repository is `docs/legal/v2.2/approval-record.html`
 * (byte-identical to the approved copy, sha256 below), under its CTO-approved company-name history
 * entry (27 Nov 2026; it quotes the former licence, its authority and address, as approved). The
 * public texts are built only from
 * `docs/legal/v2.2/<slug>.en.md` (`tools/scripts/legal-v22.mjs`).
 *
 * Held here, with git (tracked files only):
 *   1. no app, package, service or tool names the record (no import, route, rewrite, copy step),
 *      only the generator, its module and the tests name the v2.2 folder, and no glob copies it;
 *   2. no tracked file anywhere else is a copy of it (same bytes), so no `public/` folder serves it;
 *   3. the generator reads the nine `.en.md` and nothing else of the folder;
 *   4. wherever the record is tracked, it is the approved copy, byte for byte;
 *   5. the formatter (`.oxfmtrc.jsonc`) skips the record by its exact path and nothing else of
 *      `docs/legal`: its bytes are the evidence, so it is never reformatted (CTO, 28 Nov 2026).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, matchesGlob, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SELF = "apps/web/scripts/legal-record-private.test.mjs";

/** Where the record lives, and the approved copy's size and sha256. */
const RECORD = "docs/legal/v2.2/approval-record.html";
const RECORD_BYTES = 107586;
const RECORD_SHA256 = "11fcd0a3ff0627d1cc9063291f342df03f4bd1d197dfb4f2ca91c2d31d5f8e2b";

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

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
  // The company-name rule names it as its CTO-approved entry (27 Nov 2026), at one exact path in
  // EXEMPT (dated evidence) and the same path in ALLOWLIST (not read: it quotes the former licence),
  // and the rule's test checks that entry: neither reads, copies or serves it.
  const RULE = "apps/web/scripts/company-name-rule.mjs";
  const RULE_TEST = "apps/web/scripts/company-name.test.mjs";
  const code = ["apps", "packages", "services", "tools", "ci", ".github", `:!${SELF}`];
  for (const name of ["approval-record", "legal/v2.2/approval"])
    assert.deepEqual(
      grepFiles(name, [...code, `:!${RULE}`, `:!${RULE_TEST}`]),
      [],
      `"${name}" is named in code`,
    );
  const { ALLOWLIST, EXEMPT } = await import("./company-name-rule.mjs");
  for (const list of [ALLOWLIST, EXEMPT])
    assert.deepEqual(
      Object.keys(list).filter((k) => k.includes("approval-record")),
      [RECORD],
    );
  const named = readFileSync(resolve(ROOT, RULE), "utf8")
    .split("\n")
    .filter((l) => l.includes("approval-record"))
    .map((l) => l.trim());
  assert.deepEqual(
    named,
    [`"${RECORD}":`, `"${RECORD}":`],
    "the rule names the record as its EXEMPT and ALLOWLIST entry only",
  );
});

test("1: only the generator, the legal modules and the tests name the v2.2 folder; no glob copies it", () => {
  const code = ["apps", "packages", "services", "tools", "ci", ".github"];
  assert.deepEqual(grepFiles("docs/legal/v2.2", code).sort(), [
    "apps/web/lib/marketing/content/docs/legal-v22.generated.ts",
    "apps/web/lib/marketing/content/docs/legal.ts",
    "apps/web/lib/marketing/content/legal-pin.ts",
    // The company-name rule names the v2.2 files it exempts (CTO-approved entries) and its test
    // checks those entries; neither reads them.
    "apps/web/scripts/company-name-rule.mjs",
    "apps/web/scripts/company-name.test.mjs",
    "apps/web/scripts/legal-record-private.test.mjs",
    "apps/web/scripts/legal-v22.test.mjs",
    "tools/scripts/legal-v22.mjs",
  ]);
  // A whole-folder copy or serve of the legal folders (CI path filters on docs/** only trigger runs).
  const globs = ["docs/legal/**", "docs/legal/v2.2/**", "docs/legal/v2.2/*.html", "docs/legal/*"];
  for (const glob of globs)
    assert.deepEqual(grepFiles(glob, [...code, `:!${SELF}`]), [], `"${glob}" is copied or served`);
});

test("2: no tracked file outside docs/legal/v2.2 is a copy of the record", () => {
  const files = git("ls-files", "-z").split("\0").filter(Boolean);
  const copies = files.filter((f) => {
    if (f === RECORD) return false;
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
  const { SLUGS, SRC } = await import("../../../tools/scripts/legal-v22.mjs");
  assert.equal(SRC, resolve(ROOT, "docs/legal/v2.2"));
  const src = readFileSync(resolve(ROOT, "tools/scripts/legal-v22.mjs"), "utf8");
  assert.doesNotMatch(src, /readdirSync|\.html/, "the generator lists or reads other files");
  const sums = readFileSync(resolve(ROOT, "docs/legal/v2.2/SHA256SUMS"), "utf8");
  for (const line of sums.trim().split("\n")) {
    const name = line.split(/\s+/)[1];
    assert.ok(
      name === "CHANGES.md" || SLUGS.map((s) => `${s}.en.md`).includes(name),
      `SHA256SUMS lists ${name}`,
    );
  }
});

test("4: wherever the record is tracked, it is the approved copy, byte for byte", () => {
  // Tracked since its company-name history entry was approved (CTO, 27 Nov 2026): it quotes the
  // former licence, its authority and address, as it was approved.
  const tracked = git("ls-files", "--", RECORD).split("\n").filter(Boolean);
  assert.deepEqual(tracked, [RECORD], "the approved record is in the repository");
  for (const f of tracked) {
    const p = resolve(ROOT, f);
    assert.equal(statSync(p).size, RECORD_BYTES, f);
    assert.equal(sha256(p), RECORD_SHA256, f);
  }
});

test("5: the formatter ignores the record by its exact path, and no other legal path", () => {
  // CTO, 28 Nov 2026: the signed record's bytes are the evidence, so oxfmt never rewrites it. The
  // ignore entry names that one file; a folder or glob entry, or any other legal-specific entry,
  // fails here. Repo-wide extension rules (Markdown, YAML) are not legal entries.
  const config = readFileSync(resolve(ROOT, ".oxfmtrc.jsonc"), "utf8")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n")
    .replace(/,(\s*[\]}])/g, "$1");
  const { ignorePatterns } = JSON.parse(config);
  assert.deepEqual(
    ignorePatterns.filter((p) => /legal/i.test(p)),
    [RECORD],
    "the only legal entry is the record's exact path",
  );
  const REPO_WIDE = new Set(["**/*.md", "**/*.yaml", "**/*.yml"]);
  const legal = git("ls-files", "-z", "--", "docs/legal").split("\0").filter(Boolean);
  assert.ok(legal.includes(RECORD), "the record is tracked under docs/legal");
  for (const f of legal) {
    const hits = ignorePatterns.filter((p) => matchesGlob(f, p));
    if (f === RECORD) assert.deepEqual(hits, [RECORD], `${f} is ignored by its exact entry only`);
    else
      assert.deepEqual(
        hits.filter((p) => !REPO_WIDE.has(p)),
        [],
        `${f} is ignored by a legal-specific or wider entry`,
      );
  }
});
