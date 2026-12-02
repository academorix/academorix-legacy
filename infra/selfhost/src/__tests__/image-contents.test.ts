// Academorix file contract:
// Purpose: proves no test code or test fixture ships in the production backend image (ACA-3137, CTO ruling on x4): the strip rules of scripts/strip-tests.mjs on known paths, on the real services tree (no kept file imports or reads a stripped one, runtime "fixture" files stay), and on the image's own file list from the last build-image.sh run (out/image-files.txt).
// Boundary: reads the repository's services tree and infra/selfhost/out only; removes nothing, runs no docker and no AWS call.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK.md ("Image")
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** The API of scripts/strip-tests.mjs (plain JS, loaded by URL so tsc does not need its types). */
interface StripTests {
  RUNTIME_IMPORTED: Record<string, string>;
  isTestPath: (p: string) => boolean;
  findTestPaths: (root: string) => string[];
  testPathsIn: (listing: string) => string[];
}
const strip = (await import(
  new URL("../../scripts/strip-tests.mjs", import.meta.url).href
)) as StripTests;

const SELFHOST = fileURLToPath(new URL("../../", import.meta.url));
const SERVICES = join(SELFHOST, "..", "..", "services");
const IMAGE_LIST = join(SELFHOST, "out", "image-files.txt");

describe("strip rules (scripts/strip-tests.mjs)", () => {
  it("strips tests, specs and test fixtures", () => {
    for (const p of [
      "platform/files/src/modules/files/__tests__/fmp4-join.test.ts",
      "platform/files/src/modules/files/__tests__/fixtures/a.json",
      "platform/service-kit/realtime/lifetime.test.ts",
      "x/src/thing.spec.mts",
      "platform/files/src/modules/images/assets/derive.fixture.heic",
      "platform/ai/src/modules/ai/contract-fixtures/bedrock-mantle/refusal.json",
      "academorix/wearables/src/contracts/testing/test-world.ts",
      "platform/files/src/modules/files/actions/test-fixtures.ts",
      "x/__fixtures__/y.json",
      "x/__mocks__/y.ts",
      "workspace/services/a/__tests__/b.test.js",
      "platform/tenancy/src/__tests__/brand.test.ts",
    ])
      assert.ok(strip.isTestPath(p), `${p} should be stripped`);
  });

  it("keeps runtime files, sports fixtures and the fake adapters' data", () => {
    for (const p of [
      "competitions/competition/src/modules/competition/actions/reschedule-fixture.action.ts",
      "competitions/competition/src/modules/competition/actions/video-fixture.ts",
      "sites/website/src/modules/content/functions/content-fixture.function.ts",
      "platform/service-kit/ai/bedrock-mantle-fake.ts",
      "platform/files/migrations/1_init.up.sql",
      "academorix/wearables/src/contracts/drivers.ts",
      "x/testing/thing.ts",
      "node_modules/.pnpm/zod@4/node_modules/zod/__tests__/a.test.js",
      "services/node_modules/foo/test/a.spec.js",
      "platform/tenancy/src/__tests__/fake-brand.ts",
      "workspace/services/platform/tenancy/src/__tests__/fake-brand.ts",
    ])
      assert.ok(!strip.isTestPath(p), `${p} should stay`);
  });

  it("finds a fixture in a listing (the image check fails on it)", () => {
    const listing = [
      "workspace/services/encore.app",
      "workspace/platform/tenancy/src/__tests__/",
      "workspace/platform/tenancy/src/__tests__/fake-brand.ts",
      "workspace/services/platform/ai/src/modules/ai/contract-fixtures/bedrock-mantle/refusal.json",
      "workspace/services/node_modules/zod/package.json",
    ].join("\n");
    assert.deepEqual(strip.testPathsIn(listing), [
      "workspace/services/platform/ai/src/modules/ai/contract-fixtures/bedrock-mantle/refusal.json",
    ]);
  });
});

/** Every file of a tree, relative and `/`-separated, without node_modules, .encore and .git. */
function files(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!["node_modules", ".encore", ".git"].includes(e.name)) out.push(...files(root, r));
    } else if (e.isFile()) out.push(r);
  }
  return out;
}

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g;
const FILE_READ = /readFile|createReadStream|new URL\(|import\.meta\.dirname|__dirname/;

/** The file a relative import names, if it exists (TypeScript's extension rules). */
function resolveImport(from: string, spec: string): string | undefined {
  const base = join(dirname(from), spec);
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.js`,
    base.replace(/\.js$/, ".ts"),
    base.replace(/\.mjs$/, ".mts"),
    join(base, "index.ts"),
  ])
    if (existsSync(c) && statSync(c).isFile()) return c;
  return undefined;
}

describe("the services tree the image is built from", { skip: !existsSync(SERVICES) }, () => {
  const all = files(SERVICES);
  const stripped = all.filter((f) => strip.isTestPath(f));
  const kept = all.filter((f) => !strip.isTestPath(f));

  it("has test paths to strip, and keeps the runtime", () => {
    assert.ok(stripped.length > 100, `only ${stripped.length} test files found`);
    assert.ok(kept.includes("encore.app"));
    assert.ok(
      kept.some((f) => f.endsWith(".up.sql")),
      "no migration kept",
    );
    assert.equal(
      strip.findTestPaths(SERVICES).filter((p) => !p.endsWith("/") && !stripped.includes(p)).length,
      0,
    );
  });

  it("no kept file imports a stripped one, and every runtime-imported test file is still imported", () => {
    const bad: string[] = [];
    const used = new Set<string>();
    for (const f of kept.filter((x) => CODE.test(x))) {
      const abs = join(SERVICES, f);
      for (const m of readFileSync(abs, "utf8").matchAll(IMPORT)) {
        const target = resolveImport(abs, m[1]!);
        if (!target) continue;
        const rel = relative(SERVICES, target).split(sep).join("/");
        if (rel.startsWith("..")) continue;
        if (strip.isTestPath(rel)) bad.push(`${f} → ${rel}`);
        if (rel in strip.RUNTIME_IMPORTED && !(f in strip.RUNTIME_IMPORTED)) used.add(rel);
      }
    }
    assert.deepEqual(bad, []);
    assert.deepEqual(
      Object.keys(strip.RUNTIME_IMPORTED).filter((k) => !used.has(k)),
      [],
    );
  });

  it("no kept file reads a stripped data file", () => {
    const data = new Set(
      stripped
        .filter((f) => !CODE.test(f) && !f.endsWith(".md") && !f.endsWith(".snap"))
        .map((f) => f.split("/").at(-1)!),
    );
    const bad: string[] = [];
    for (const f of kept.filter((x) => CODE.test(x)))
      for (const line of readFileSync(join(SERVICES, f), "utf8").split("\n"))
        if (FILE_READ.test(line))
          for (const name of data) if (line.includes(name)) bad.push(`${f}: ${name}`);
    assert.deepEqual(bad, []);
  });
});

describe("the last built image (out/image-files.txt from build-image.sh)", () => {
  it("ships no test code and no test fixture", (t) => {
    if (!existsSync(IMAGE_LIST)) {
      t.skip("no out/image-files.txt: run build-image.sh <sha> first");
      return;
    }
    const listing = readFileSync(IMAGE_LIST, "utf8");
    assert.ok(listing.includes("encore.app"), "the listing is not of a backend image");
    assert.deepEqual(strip.testPathsIn(listing).slice(0, 20), []);
  });
});
