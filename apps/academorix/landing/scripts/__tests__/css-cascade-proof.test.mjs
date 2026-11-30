/**
 * Guardrail for the proof tool `scripts/css-cascade-proof.mjs`: a merge that keeps every winning
 * value passes, a merge that changes one fails, and a merge it cannot judge is "unproven".
 * Fixtures are written to a temporary folder; no network, no git.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after as afterAll, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  cascadeFiles,
  disjoint,
  familyOf,
  mergeCandidates,
  proveCascade,
  readSheets,
  resolveSource,
  specificity,
  subjectOf,
} from "../css-cascade-proof.mjs";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "..", "css-cascade-proof.mjs");
const work = mkdtempSync(join(tmpdir(), "css-proof-test-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

let n = 0;
/** Writes a stylesheet folder (globals.css imports the others in the order given). */
const sheetDir = (files) => {
  const dir = join(work, `s${n++}`);
  mkdirSync(dir);
  const names = Object.keys(files);
  writeFileSync(join(dir, "globals.css"), names.map((f) => `@import "./${f}";`).join("\n"));
  for (const f of names) writeFileSync(join(dir, f), files[f]);
  return dir;
};
const read = (dir) => readSheets(cascadeFiles(dir), dir);
const prove = (a, b) =>
  proveCascade(read(sheetDir({ "a.css": a })), read(sheetDir({ "a.css": b })));
const verdict = (r) =>
  r.altered.length || r.edited.length || r.notes.length
    ? "fail"
    : r.unproven.length
      ? "unproven"
      : "pass";
const GROUP = "color: red; margin: 0; padding: 0;";

describe("selector helpers", () => {
  it("computes specificity", () => {
    assert.deepEqual(specificity(".a"), [0, 1, 0]);
    assert.deepEqual(specificity("section .a:hover"), [0, 2, 1]);
    assert.deepEqual(specificity("#x .a::before"), [1, 1, 1]);
    assert.deepEqual(specificity(":where(.a, .b) p"), [0, 0, 1]);
    assert.deepEqual(specificity(":is(.a, #b) p"), [1, 0, 1]);
    assert.deepEqual(specificity('[lang="ar"] .a'), [0, 2, 0]);
  });

  it("knows what can never match the same element", () => {
    const s = (x) => subjectOf(x);
    assert.ok(!disjoint(s('[lang="ar"] .a'), s('[lang="en"] .a'))); // only the ancestors differ
    assert.ok(disjoint(s('.a[lang="ar"]'), s('.a[lang="en"]')));
    assert.ok(disjoint(s("li"), s("p")));
    assert.ok(disjoint(s(".a::before"), s(".a::after")));
    assert.ok(disjoint(s(".a::before"), s(".a")));
    assert.ok(disjoint(s(".a:not(.b)"), s(".b")));
    assert.ok(!disjoint(s(".a"), s(".b")));
    assert.ok(!disjoint(s(".a:hover"), s(".a:focus")));
  });

  it("puts a shorthand and its longhands in one family", () => {
    assert.equal(familyOf("margin"), familyOf("margin-inline-start"));
    assert.equal(familyOf("border-top-color"), familyOf("border"));
    assert.equal(familyOf("border-radius"), familyOf("border-top-left-radius"));
    assert.notEqual(familyOf("border-radius"), familyOf("border"));
    assert.notEqual(familyOf("color"), familyOf("margin"));
  });
});

describe("proof of a before and after set", () => {
  it("passes a merge when the rules in the way cannot touch the merged properties", () => {
    const before = `.a { ${GROUP} }\n.b { display: block; }\nsection .c { color: blue; }\n.d { ${GROUP} }`;
    const after = `.a, .d { ${GROUP} }\n.b { display: block; }\nsection .c { color: blue; }`;
    assert.equal(verdict(prove(before, after)), "pass");
  });

  it("passes a plain reorder of rules that never meet", () => {
    assert.equal(
      verdict(
        prove(".a { color: red; }\n.b { margin: 0; }", ".b { margin: 0; }\n.a { color: red; }"),
      ),
      "pass",
    );
  });

  it("passes when the rule in the way has a higher specificity or the pair is provably disjoint", () => {
    const before = `.a { ${GROUP} }\n.d.x { color: blue; }\n.a[lang="ar"] { color: green; }\n.d { ${GROUP} }`;
    const after = `.a, .d { ${GROUP} }\n.d.x { color: blue; }\n.a[lang="ar"] { color: green; }`;
    assert.equal(verdict(prove(before, after)), "pass");
    const dis = prove(
      `li { color: red; }\np { color: blue; }`,
      `p { color: blue; }\nli { color: red; }`,
    );
    assert.equal(verdict(dis), "pass");
  });

  it("fails a merge that changes the winning value (the same class set again in between)", () => {
    const before = `.a { ${GROUP} }\n.d { color: blue; }\n.d { ${GROUP} }`;
    const after = `.a, .d { ${GROUP} }\n.d { color: blue; }`;
    const r = prove(before, after);
    assert.equal(verdict(r), "fail");
    assert.ok(r.altered.length > 0);
    assert.match(r.altered[0].mover.b.sel + r.altered[0].passes[0].other.b.sel, /\.d/);
  });

  it("fails when a longhand now comes before the shorthand it used to follow", () => {
    const before = `.a { ${GROUP} }\n.d { margin-top: 4px; }\n.d { ${GROUP} }`;
    const after = `.a, .d { ${GROUP} }\n.d { margin-top: 4px; }`;
    assert.equal(verdict(prove(before, after)), "fail");
  });

  it("reports unproven when only different classes are in the way (markup decides)", () => {
    const before = `.a { ${GROUP} }\n.b { color: blue; }\n.d { ${GROUP} }`;
    const after = `.a, .d { ${GROUP} }\n.b { color: blue; }`;
    const r = prove(before, after);
    assert.equal(verdict(r), "unproven");
    assert.equal(r.altered.length, 0);
  });

  it("fails a changed value, a lost declaration, and a moved layer order", () => {
    assert.equal(verdict(prove(".a { color: red; }", ".a { color: blue; }")), "fail");
    assert.equal(verdict(prove(".a { color: red; margin: 0; }", ".a { color: red; }")), "fail");
    const l = (order) =>
      `@layer ${order};\n@layer a { .x { color: red; } }\n@layer b { .x { color: blue; } }`;
    assert.equal(verdict(prove(l("a, b"), l("b, a"))), "fail");
  });

  it("reads rules inside layers and media, and keeps media rules in the same cascade", () => {
    const before = `@layer components {\n .a { ${GROUP} }\n @media (min-width: 600px) { .d { color: blue; } }\n .d { ${GROUP} }\n}`;
    const after = `@layer components {\n .a, .d { ${GROUP} }\n @media (min-width: 600px) { .d { color: blue; } }\n}`;
    assert.equal(verdict(prove(before, after)), "fail");
  });

  it("does not compare rules of different layers (the layer decides, not the order)", () => {
    const before = `@layer a, b;\n@layer a { .x { color: red; } }\n@layer b { .x { color: blue; } }`;
    const after = `@layer a, b;\n@layer b { .x { color: blue; } }\n@layer a { .x { color: red; } }`;
    assert.equal(verdict(prove(before, after)), "pass");
  });

  it("reports a declaration that exists on one side only as an edit", () => {
    const r = prove(".a { color: red; }", ".a { color: red; }\n.b { margin: 0; }");
    assert.equal(r.edited.length, 1);
    assert.equal(verdict(r), "fail");
  });
});

describe("merge candidates", () => {
  const sheet = (css) => readSheets(cascadeFiles(sheetDir({ "a.css": css })), "");
  const two = `.a { ${GROUP} }\n.c { ${GROUP} }`;

  it("finds identical declaration blocks and rates each merge", () => {
    const css = [
      `.a { ${GROUP} }`,
      `.b { display: block; }`,
      `.c { ${GROUP} }`, // safe: nothing in the way sets color, margin or padding
      `.e { margin: 4px 0; padding: 1px; color: green; }`,
      `.p { margin: 4px 0; padding: 1px; color: green; }`,
      `.q { margin: 4px 0; padding: 1px; color: green; }`,
      `.p { color: teal; }`,
      `.p { margin: 4px 0; padding: 1px; color: green; }`, // clash: `.p { color: teal }` in the way
    ].join("\n");
    const groups = mergeCandidates(sheet(css));
    const byDecls = (frag) => groups.find((g) => g.members[0].decls.some((d) => d.value === frag));
    assert.equal(byDecls("red").status, "safe");
    assert.equal(byDecls("red").members.length, 2);
    assert.equal(byDecls("green").status, "clash");
  });

  it("ignores groups below the minimum number of declarations", () => {
    assert.equal(
      mergeCandidates(sheet(`.a { color: red; margin: 0; }\n.b { color: red; margin: 0; }`)).length,
      0,
    );
    assert.equal(mergeCandidates(sheet(two), { minDecls: 2 }).length, 1);
  });
});

describe("command line", () => {
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8" });

  it("exits 0 for a safe merge, 1 for a changed winner, 2 for unproven, 64 for bad usage", () => {
    const base = (css) => sheetDir({ "a.css": css });
    const pass = run(base(`.a { ${GROUP} }\n.d { ${GROUP} }`), base(`.a, .d { ${GROUP} }`));
    assert.equal(pass.status, 0, pass.stdout);
    assert.match(pass.stdout, /winning value of every property is unchanged/);

    const fail = run(
      base(`.a { ${GROUP} }\n.d { color: blue; }\n.d { ${GROUP} }`),
      base(`.a, .d { ${GROUP} }\n.d { color: blue; }`),
    );
    assert.equal(fail.status, 1, fail.stdout);
    assert.match(fail.stdout, /ALTERED/);

    const unproven = run(
      base(`.a { ${GROUP} }\n.b { color: blue; }\n.d { ${GROUP} }`),
      base(`.a, .d { ${GROUP} }\n.b { color: blue; }`),
    );
    assert.equal(unproven.status, 2, unproven.stdout);
    assert.match(unproven.stdout, /UNPROVEN/);

    assert.equal(run().status, 64);
  });

  it("--merge-candidates prints the summary for a folder", () => {
    const dir = sheetDir({ "a.css": `.a { ${GROUP} }\n.c { ${GROUP} }` });
    const r = run("--merge-candidates", dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /1 groups of identical rules/);
    assert.match(r.stdout, /safe\s+1 groups/);
  });

  it("resolves a git ref without a shell: an option-looking ref is refused, a command in a ref is only a bad ref", () => {
    const cleanup = [];
    try {
      assert.throws(() => resolveSource("--help", cleanup), /not a folder or a git ref/);
      assert.throws(() => resolveSource("HEAD; echo injected", cleanup), /Command failed: git/);
      assert.ok(resolveSource("HEAD", cleanup).endsWith("apps/academorix/landing/src/styles"));
    } finally {
      for (const d of cleanup) rmSync(d, { recursive: true, force: true });
    }
  });
});
