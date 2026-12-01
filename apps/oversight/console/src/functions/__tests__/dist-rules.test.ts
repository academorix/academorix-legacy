import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  DEMO_ONLY,
  FIXTURE_ONLY,
  isDemoPublicFile,
  mockFlags,
  productionFindings,
} from "../../../scripts/dist-rules.mjs";

const clean = {
  scripts: [{ name: "assets/index-1.js", text: "console.log('a real app')" }],
  publicFiles: ["index.html", "favicon.svg", "fonts/x.woff2", "assets/index-1.js"],
  html: "<!doctype html><title>Oversight</title>",
  build: { id: "3f9a1c2b7d4e", mode: "production" },
  flags: [],
};

describe("what a production build may hold", () => {
  it("passes a build with none of the demo", () => {
    assert.deepEqual(productionFindings(clean), []);
  });

  it("fails on a fixture string, a demo string, the mock server's handle", () => {
    for (const needle of [...FIXTURE_ONLY, ...DEMO_ONLY]) {
      const findings = productionFindings({
        ...clean,
        scripts: [{ name: "assets/x.js", text: `a;"${needle}";b` }],
      });
      assert.equal(findings.length, 1, needle);
      assert.match(findings[0]!, /assets\/x\.js holds/);
    }
  });

  it("fails on a sentence only the demo says, once, naming the first file that holds it", () => {
    const findings = productionFindings({
      ...clean,
      demoPhrases: ["Nothing is signed or sent in this demo", "Never in the build at all"],
      scripts: [
        { name: "assets/a.js", text: 'x="Nothing is signed or sent in this demo"' },
        { name: "assets/b.js", text: 'y="Nothing is signed or sent in this demo"' },
      ],
    });
    assert.equal(findings.length, 1);
    assert.match(findings[0]!, /^assets\/a\.js holds the demo's sentence/);
  });

  it("fails on the demo menu's keys and words and the beta's old names", () => {
    for (const text of [
      '"oversight.demo.menu"',
      '"oversight.academySide.title"',
      '"oversight.beta.strip"',
      "Reset demo data",
      "Beta preview · sample data",
    ])
      assert.ok(
        productionFindings({ ...clean, scripts: [{ name: "a.js", text }] }).length > 0,
        text,
      );
  });

  it("fails on a sample crest or portrait, a robots tag in the page, a missing or wrong build.json", () => {
    assert.equal(isDemoPublicFile("crests/nysa.svg"), true);
    assert.equal(isDemoPublicFile("people/img-12.webp"), true);
    assert.equal(isDemoPublicFile("people/README.md"), false);
    assert.equal(isDemoPublicFile("favicon.svg"), false);
    assert.equal(productionFindings({ ...clean, publicFiles: ["crests/nysa.svg"] }).length, 1);
    assert.equal(
      productionFindings({ ...clean, html: '<meta name="robots" content="noindex">' }).length,
      1,
    );
    assert.equal(productionFindings({ ...clean, build: null }).length, 1);
    assert.equal(productionFindings({ ...clean, build: { id: "x", mode: "demo" } }).length, 1);
  });

  it("reads the mock flags from the environment and the arguments", () => {
    assert.deepEqual(mockFlags({}), []);
    assert.deepEqual(mockFlags({ VITE_OVERSIGHT_MOCK: "1" }), ["VITE_OVERSIGHT_MOCK"]);
    assert.deepEqual(mockFlags({ VITE_OVERSIGHT_MOCK_SERVICES: "oversight" }), [
      "VITE_OVERSIGHT_MOCK_SERVICES",
    ]);
    assert.deepEqual(mockFlags({}, ["--dist", "--mock"]), ["--mock"]);
    assert.equal(
      productionFindings({ ...clean, flags: ["VITE_OVERSIGHT_MOCK"] })[0],
      "a production build was made with VITE_OVERSIGHT_MOCK",
    );
  });
});

describe("the demo-grade device proofs in a production build (lead fix O3)", () => {
  const demoProofs = readFileSync(
    new URL(
      "../../../../../../packages/oversight/api/src/core/fixture/demo-proofs.ts",
      import.meta.url,
    ),
    "utf8",
  );

  it("are listed by the strings only they hold, and the module still holds them", () => {
    for (const needle of ["demo-assertion:", "demo-proof:"]) {
      assert.ok(FIXTURE_ONLY.includes(needle), `${needle} is not in FIXTURE_ONLY`);
      assert.ok(demoProofs.includes(needle), `${needle} is no longer in demo-proofs.ts`);
    }
  });

  it("hold the marker inside what the handshake code is computed from, where no minifier can drop it", () => {
    // Rewording it changes every code and fails here, so the dist check cannot go blind unnoticed.
    assert.match(demoProofs, /export const DEMO_PROOF_MARK = "demo-proof:";/);
    assert.match(demoProofs, /mix\(`\$\{DEMO_PROOF_MARK\}/);
  });

  it("fail a production build that holds either one", () => {
    for (const text of ['x="demo-assertion:"+a', 'throw new Error("demo-proof: x")']) {
      const findings = productionFindings({ ...clean, scripts: [{ name: "assets/p.js", text }] });
      assert.equal(findings.length, 1, text);
      assert.match(findings[0]!, /assets\/p\.js holds/);
    }
  });
});
