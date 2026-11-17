// Tests for the domain split codemod (F25). The fixture is a small in-memory repository; nothing here
// touches git, the disk or the real packages/academorix/domain.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  README_BEGIN,
  blockers,
  exportedNames,
  format,
  plan,
  resolveIn,
  workspaceOf,
} from "./move-domain.mjs";

const DOMAIN = "packages/academorix/domain";
const S = `${DOMAIN}/src`;

function fixture() {
  return new Map([
    [
      `${DOMAIN}/package.json`,
      JSON.stringify(
        {
          name: "@academorix/domain",
          exports: {
            ".": {
              "academorix-source": "./src/index.ts",
              types: "./dist/index.d.mts",
              default: "./dist/index.mjs",
            },
            "./extra": {
              "academorix-source": "./src/extra.ts",
              types: "./dist/extra.d.mts",
              default: "./dist/extra.mjs",
            },
          },
        },
        null,
        2,
      ),
    ],
    [
      `${DOMAIN}/tsdown.config.ts`,
      `export default { entry: ["src/index.ts", "src/extra.ts"], unbundle: true };\n`,
    ],
    [`${DOMAIN}/AGENTS.md`, "Rules live in `ids.ts` and `things.ts`.\n"],
    [`${DOMAIN}/README.md`, "# Domain\n\nPure rules.\n"],
    [
      `${S}/index.ts`,
      [
        'export * from "./ids";',
        'export * from "./extra";',
        'export * from "./folder";',
        'export type { Thing } from "./things";',
        "",
      ].join("\n"),
    ],
    [`${S}/ids.ts`, "export const ID = 1;\nexport type Id = string;\nexport function mk() {}\n"],
    [
      `${S}/ids.test.ts`,
      'import { ID } from "./ids";\nimport { X } from "./folder/inner";\nimport { Thing } from "./things.ts";\nconsole.log(ID, X);\n',
    ],
    [
      `${S}/things.ts`,
      'import { ID } from "./ids";\nexport interface Thing { id: typeof ID }\nexport { ID as THING_ID };\n',
    ],
    [`${S}/extra.ts`, "export const EXTRA = 2;\n"],
    [`${S}/domain.test.ts`, 'import * as d from "./index";\nconsole.log(d);\n'],
    [`${S}/folder/index.ts`, 'export * from "./inner";\n'],
    [`${S}/folder/inner.ts`, 'import { ID } from "../ids";\nexport const X = ID;\n'],
    [`${S}/folder/README.md`, "# Folder\n\nSee [ids](../ids.ts) and `../things.ts`.\n"],
    [
      "apps/console/a.ts",
      [
        'import { ID } from "../../packages/academorix/domain/src/ids";',
        'import { EXTRA } from "@academorix/domain/extra";',
        'import { THING_ID } from "@academorix/domain";',
        'import deep from "@academorix/domain/src/things";',
        "",
      ].join("\n"),
    ],
    [
      "tools/x.mjs",
      [
        'const P = "packages/academorix/domain/src/ids.ts";',
        'const D = "../packages/academorix/domain/src";',
        "await import(`${D}/things.ts`);",
        'const keep = "packages/academorix/domain/src/folder/inner.ts";',
        "",
      ].join("\n"),
    ],
    [
      "docs/adr/0001-history.md",
      "Written when it lived in `packages/academorix/domain/src/ids.ts`.\n",
    ],
    ["docs/guide.md", "See [ids](../packages/academorix/domain/src/ids.ts).\n"],
    ["services/svc/api.ts", 'import { ID } from "@academorix/domain";\nconsole.log(ID);\n'],
  ]);
}

const MAP = {
  domain: DOMAIN,
  stay: ["domain.test.ts"],
  folders: {
    core: { title: "Core", note: "Ids and things every folder needs. More words here." },
    connectors: { title: "Connectors", note: "The extra entry point." },
  },
  moves: {
    "ids.ts": "core/ids.ts",
    "ids.test.ts": "core/ids.test.ts",
    "things.ts": "core/things.ts",
    "extra.ts": "connectors/extra.ts",
  },
};

const run = (map = MAP, files = fixture()) => plan({ files, map, domain: DOMAIN });

test("the plan moves the mapped files and passes every proof", () => {
  const p = run();
  assert.deepEqual(p.problems, []);
  assert.deepEqual(blockers(p), []);
  assert.equal(p.moves.length, 4);
  assert.deepEqual(p.lostNames, []);
  assert.deepEqual(p.addedNames, []);
  assert.deepEqual(p.wrongSpecifiers, []);
  assert.deepEqual(p.brokenSpecifiers, []);
  assert.deepEqual(p.unmapped, []);
});

test("src/index.ts keeps one export per module and the same public names", () => {
  const p = run();
  assert.equal(
    p.writes.get(`${S}/index.ts`),
    [
      'export * from "./core/ids";',
      'export * from "./connectors/extra";',
      'export * from "./folder";',
      'export type { Thing } from "./core/things";',
      "",
    ].join("\n"),
  );
  const entry = p.entries.find((e) => e.entry === `${S}/index.ts`);
  assert.equal(entry.before, entry.after);
  assert.ok(entry.before >= 6);
});

test("relative imports are rebuilt from the new place of both files", () => {
  const p = run();
  assert.equal(
    p.writes.get(`${S}/core/ids.test.ts`),
    'import { ID } from "./ids";\nimport { X } from "../folder/inner";\nimport { Thing } from "./things.ts";\nconsole.log(ID, X);\n',
  );
  assert.equal(
    p.writes.get(`${S}/folder/inner.ts`),
    'import { ID } from "../core/ids";\nexport const X = ID;\n',
  );
  assert.equal(p.writes.get(`${S}/domain.test.ts`), undefined);
  assert.equal(
    p.writes.get(`${S}/folder/README.md`),
    "# Folder\n\nSee [ids](../core/ids.ts) and `../core/things.ts`.\n",
  );
});

test("importers outside the package keep the public name and follow deep and relative paths", () => {
  const p = run();
  assert.equal(
    p.writes.get("apps/console/a.ts"),
    [
      'import { ID } from "../../packages/academorix/domain/src/core/ids";',
      'import { EXTRA } from "@academorix/domain/extra";',
      'import { THING_ID } from "@academorix/domain";',
      'import deep from "@academorix/domain/src/core/things";',
      "",
    ].join("\n"),
  );
  assert.equal(p.writes.get("services/svc/api.ts"), undefined);
});

test("repository paths and dir templates in scripts and docs are rewritten; history is left alone", () => {
  const p = run();
  const x = p.writes.get("tools/x.mjs");
  assert.match(x, /domain\/src\/core\/ids\.ts"/);
  assert.match(x, /\$\{D\}\/core\/things\.ts/);
  assert.match(x, /domain\/src\/folder\/inner\.ts"/);
  assert.equal(
    p.writes.get("docs/guide.md"),
    "See [ids](../packages/academorix/domain/src/core/ids.ts).\n",
  );
  assert.equal(p.writes.has("docs/adr/0001-history.md"), false);
  assert.deepEqual(p.leftAlone, ["docs/adr/0001-history.md"]);
  assert.deepEqual(p.needsReview, []);
});

test("package exports, tsdown entries and the package notes follow the moved entry point", () => {
  const p = run();
  const pkg = JSON.parse(p.writes.get(`${DOMAIN}/package.json`));
  assert.equal(pkg.exports["./extra"]["academorix-source"], "./src/connectors/extra.ts");
  assert.equal(pkg.exports["./extra"].types, "./dist/connectors/extra.d.mts");
  assert.equal(pkg.exports["./extra"].default, "./dist/connectors/extra.mjs");
  assert.equal(pkg.exports["."]["academorix-source"], "./src/index.ts");
  assert.match(p.writes.get(`${DOMAIN}/tsdown.config.ts`), /"src\/connectors\/extra\.ts"/);
  assert.equal(
    p.writes.get(`${DOMAIN}/AGENTS.md`),
    "Rules live in `core/ids.ts` and `core/things.ts`.\n",
  );
  const readme = p.writes.get(`${DOMAIN}/README.md`);
  assert.match(readme, /\| `core\/` \| Ids and things every folder needs\. \|/);
});

test("a new folder gets a README with its note and a managed block; the block is idempotent", () => {
  const p = run();
  const core = p.writes.get(`${S}/core/README.md`);
  assert.match(core, /^# Core\n\nIds and things every folder needs\. More words here\.\n/);
  assert.ok(core.includes(README_BEGIN));
  assert.match(core, /- Rules: `ids\.ts`, `things\.ts`/);
  assert.match(core, /- Tests: `ids\.test\.ts`/);
  // Run the plan again on top of the result: the block is replaced, not duplicated.
  const again = fixture();
  again.set(`${S}/core/README.md`, core);
  const q = plan({ files: again, map: MAP, domain: DOMAIN });
  assert.equal(q.writes.get(`${S}/core/README.md`), undefined);
});

test("the plan is deterministic", () => {
  const a = run();
  const b = run();
  assert.equal(format(a), format(b));
  assert.deepEqual([...a.writes.keys()], [...b.writes.keys()]);
  assert.deepEqual([...a.writes.values()], [...b.writes.values()]);
});

test("a bad map is reported, not applied", () => {
  const bad = run({
    ...MAP,
    moves: {
      "ids.ts": "core/ids.ts",
      "things.ts": "core/ids.ts",
      "missing.ts": "core/missing.ts",
      "extra.ts": "newfolder/index.ts",
      "ids.test.ts": "domain.test.ts",
    },
  });
  const text = blockers(bad).join("\n");
  assert.match(text, /is the target of both/);
  assert.match(text, /missing\.ts is not in/);
  assert.match(text, /index files do not move/);
  assert.match(text, /target file already exists/);
  const noNote = run({ ...MAP, folders: {} });
  assert.match(blockers(noNote).join("\n"), /new folder core has no entry/);
  const ext = run({ ...MAP, moves: { "ids.ts": "core/ids.js" } });
  assert.match(blockers(ext).join("\n"), /extension must stay/);
});

test("a specifier that was already broken before the move is not blamed on the move", () => {
  const files = fixture();
  files.set(`${S}/old-broken.ts`, 'export * from "./never-existed";\n');
  files.set(`${S}/core-user.ts`, 'import { ID } from "./ids";\nimport "./never-existed";\n');
  const p = plan({
    files,
    map: { ...MAP, moves: { ...MAP.moves, "core-user.ts": "core/core-user.ts" } },
    domain: DOMAIN,
  });
  assert.deepEqual(p.brokenSpecifiers, []);
  assert.equal(
    p.writes.get(`${S}/core/core-user.ts`),
    'import { ID } from "./ids";\nimport "./never-existed";\n',
  );
});

test("blockers lists every failed proof in plain words", () => {
  const text = blockers({
    problems: ["map: x"],
    lostNames: ["src/index.ts: A"],
    exportUnresolved: ["src/index.ts: ./gone"],
    wrongSpecifiers: ["f.ts: ./a -> ./b"],
    brokenSpecifiers: ["g.ts: ./c"],
  }).join("\n");
  assert.match(text, /map: x/);
  assert.match(text, /name no longer exported: src\/index\.ts: A/);
  assert.match(text, /export specifier does not resolve: src\/index\.ts: \.\/gone/);
  assert.match(text, /rewritten to the wrong file: f\.ts/);
  assert.match(text, /broken by the move: g\.ts/);
  assert.deepEqual(
    blockers({
      problems: [],
      lostNames: [],
      exportUnresolved: [],
      wrongSpecifiers: [],
      brokenSpecifiers: [],
    }),
    [],
  );
});

test("exportedNames follows export star, named re-exports, declarations and renames", () => {
  const files = new Map([
    [
      "a/index.ts",
      'export * from "./b";\nexport { c as C, type D } from "./c";\nexport * as ns from "./d";\nexport * from "./e";\n',
    ],
    [
      "a/b.ts",
      "// export const hidden = 1;\nexport const B = 1;\nexport function f() {}\nexport default 1;\n",
    ],
    ["a/c.ts", "export const c = 1;\nexport type D = string;\nexport const { p, q: r } = obj;\n"],
    ["a/d.ts", "export const inner = 1;\n"],
    ["a/e.ts", "export const { p, q: r } = obj;\n"],
  ]);
  const { names, unresolved } = exportedNames("a/index.ts", files, new Set(files.keys()));
  assert.deepEqual([...names].sort(), ["B", "C", "D", "default", "f", "ns", "p", "r"]);
  assert.deepEqual(unresolved, []);
});

test("resolveIn and workspaceOf", () => {
  const set = new Set(["a/b.ts", "a/c/index.ts", "a/d.json"]);
  assert.deepEqual(resolveIn(set, "a/b"), { path: "a/b.ts", strip: ".ts", add: "" });
  assert.deepEqual(resolveIn(set, "a/b.js"), { path: "a/b.ts", strip: ".ts", add: ".js" });
  assert.deepEqual(resolveIn(set, "a/c"), { path: "a/c/index.ts", strip: "/index.ts", add: "" });
  assert.equal(resolveIn(set, "a/zzz"), null);
  assert.equal(workspaceOf("apps/console/src/a.ts"), "apps/console");
  assert.equal(workspaceOf("packages/academorix/domain/src/a.ts"), "packages/academorix/domain");
  assert.equal(workspaceOf("services/x/y.ts"), "services");
  assert.equal(workspaceOf("package.json"), "(repository root)");
});

test("the real move map is well formed", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const map = JSON.parse(readFileSync(join(here, "../data/domain-move-map.json"), "utf8"));
  const targets = new Set();
  const folders = new Set();
  for (const [from, to] of Object.entries(map.moves)) {
    assert.ok(!from.includes("/"), `${from}: only top-level files move`);
    assert.ok(to.split("/").length === 2, `${to}: one folder deep`);
    assert.ok(!targets.has(to), `${to}: duplicate target`);
    targets.add(to);
    assert.equal(to.split("/").pop(), from, `${from}: the file name stays`);
    assert.ok(from.endsWith(".ts") && from !== "index.ts");
    folders.add(to.split("/")[0]);
    // A test follows the module it tests whenever that module moves.
    const mod = from.replace(/\.test\.ts$/, ".ts");
    if (mod !== from && map.moves[mod])
      assert.equal(to.split("/")[0], map.moves[mod].split("/")[0]);
  }
  for (const f of folders) {
    const entry = map.folders[f];
    assert.ok(
      entry === undefined || (entry.title && entry.note),
      `${f}: folder entry is incomplete`,
    );
  }
  for (const f of Object.keys(map.folders))
    assert.ok(folders.has(f), `${f}: listed in folders but nothing moves there`);
  assert.ok(!("index.ts" in map.moves));
  for (const s of map.stay) assert.ok(!(s in map.moves), `${s}: both stays and moves`);
});
