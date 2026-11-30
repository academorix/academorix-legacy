// `pnpm --filter @academorix/docs test`: the public build excludes the internal documents (src/internal).
//   - the search (scripts/public-build.mjs) finds an internal document in build output, as rendered HTML, as an RSC or
//     JSON string, or as a traced path, and finds nothing in clean output
//   - a sentence the public articles share with a document is not a fingerprint
//   - the app is wired so the internal folder cannot reach the output: Fumadocs builds only content/docs, no server
//     bundle traces src/internal, Tailwind does not read it, and `pnpm build` ends with the check
//   - the internal collection has its index and holds documents of every kind the brief names
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { comparable, fingerprints, INTERNAL_DIR, publicText, scanOutput } from "./public-build.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(app, f), "utf8");

/** A throwaway app folder: files relative to it. */
function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), "public-build-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  return dir;
}

const RUNBOOK = [
  "# Breach procedure",
  "",
  "Call the **data protection lead** within one hour and record who was told, when and by which channel.",
  "See [the register](../policies/processor-register.md) for the processors to notify.",
  "",
].join("\n");

test("an internal sentence rendered into HTML is found, with its document named", () => {
  const dir = fixture({
    "src/internal/runbooks/breach.md": RUNBOOK,
    ".next/server/app/en/page.html":
      "<main><p>Call the <strong>data protection lead</strong> within one hour and record who was told, when and by which channel.</p></main>",
  });
  try {
    const leaks = scanOutput([join(dir, ".next")], fingerprints(dir));
    assert.ok(leaks.length >= 1);
    assert.equal(leaks[0].file, "src/internal/runbooks/breach.md");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an internal sentence inside an RSC payload or a JSON string is found", () => {
  const dir = fixture({
    "src/internal/runbooks/breach.md": RUNBOOK,
    ".next/server/app/en.rsc":
      '1:["$","p",null,{"children":"Call the data protection lead within one hour and record who was told, when and by which channel."}]',
    ".next/server/app/en.json":
      '{"text":"See the register for the processors to notify\\u0026nbsp; and more words here"}',
  });
  try {
    const outputs = new Set(
      scanOutput([join(dir, ".next")], fingerprints(dir)).map((l) => l.output.slice(dir.length)),
    );
    assert.ok(outputs.has(join("/.next/server/app/en.rsc")));
    assert.ok(outputs.has(join("/.next/server/app/en.json")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a traced path of an internal document is found", () => {
  const dir = fixture({
    "src/internal/adr/0001-first.md": "# First\n",
    ".next/server/app/page.js.nft.json":
      '{"version":1,"files":["../../../src/internal/adr/0001-first.md"]}',
  });
  try {
    const leaks = scanOutput([join(dir, ".next")], fingerprints(dir));
    assert.deepEqual(
      leaks.map((l) => l.file),
      ["src/internal/adr/0001-first.md"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("clean output passes, and a sentence the public articles share is not a fingerprint", () => {
  const shared =
    "Every guardian can download the data the academy holds about their child at any time.";
  const dir = fixture({
    "src/internal/policies/retention.md": `# Retention\n\n${shared}\n`,
    "content/docs/privacy/your-data.mdx": `---\ntitle: Your data\n---\n\n${shared}\n`,
    ".next/server/app/en/privacy/your-data.html": `<p>${shared}</p>`,
  });
  try {
    const prints = fingerprints(dir, { shared: publicText(dir) });
    assert.ok(!prints.some((p) => p.needle === comparable(shared)));
    assert.deepEqual(scanOutput([join(dir, ".next")], prints), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("short lines are never fingerprints (a heading or a table rule says nothing about its document)", () => {
  const dir = fixture({ "src/internal/standards/x.md": "# Standards\n\n| a | b |\n|---|---|\n" });
  try {
    assert.deepEqual(
      fingerprints(dir).map((p) => p.file),
      ["src/internal/standards/x.md"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Fumadocs builds only the public collection", () => {
  const config = read("source.config.ts");
  const dirs = [...config.matchAll(/\bdir:\s*["']([^"']+)["']/g)].map((m) => m[1]);
  assert.deepEqual(dirs, ["content/docs"]);
  assert.doesNotMatch(config, /src\/internal/);
});

test("no server bundle traces the internal folder and Tailwind never reads it", () => {
  assert.match(
    read("next.config.mjs"),
    /outputFileTracingExcludes:\s*\{\s*"\*":\s*\["\.\/src\/internal\/\*\*"\]/,
  );
  assert.match(read("styles/globals.css"), /@source not "\.\.\/src\/internal";/);
});

test("`pnpm build` ends with the check, so every build proves the exclusion", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts.build, /^next build && node scripts\/check-public-build\.mjs$/);
});

test("the internal collection holds its index and the kinds of documents the public build excludes", () => {
  assert.ok(existsSync(join(app, INTERNAL_DIR, "README.md")));
  for (const kind of ["adr", "runbooks", "security", "policies", "specs", "standards"])
    assert.ok(existsSync(join(app, INTERNAL_DIR, kind)), `${INTERNAL_DIR}/${kind}`);
  const dpias = ["dpia-oversight.md", "dpia-video-analysis.md"];
  for (const d of dpias) assert.ok(existsSync(join(app, INTERNAL_DIR, "policies", d)), d);
});
