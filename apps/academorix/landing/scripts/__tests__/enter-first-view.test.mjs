// The first-view rule of the enter runtimes (owner review 17 Nov, "never visible, hidden, visible"):
// what is on screen when the runtime starts is marked entered before a hidden start state exists.
// Static checks, no browser: the CSS, the order in motion-client, and reads before writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const ENTER_CSS = read("src/styles/land/enter.css");
const MOTION_CSS = read("src/styles/land/motion.css");
const ENTER_TS = read("src/components/land/kit/enter-client.ts");
const MOTION_TSX = read("src/components/land/kit/motion-client.tsx");

/** Selectors (text before each `{`) of a stylesheet, comments removed. */
function selectors(css) {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...bare.matchAll(/([^{}]+)\{/g)]
    .map((m) => m[1].trim())
    .filter((s) => !s.startsWith("@"));
}

const parse = (name, text) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);

/** Names of calls that read layout, and that write attributes or styles. */
const READS = new Set([
  "getBoundingClientRect",
  "getComputedStyle",
  "rectInFirstView",
  "offsetWidth",
]);
const WRITES = new Set(["setAttribute", "removeAttribute", "setProperty"]);

function callName(n) {
  if (!ts.isCallExpression(n)) return null;
  const e = n.expression;
  return ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : null;
}

/** Every loop body (for statements and forEach/map/filter callbacks) under `node`. */
function loopBodies(node) {
  const out = [];
  const visit = (n) => {
    if (
      ts.isForStatement(n) ||
      ts.isForOfStatement(n) ||
      ts.isForInStatement(n) ||
      ts.isWhileStatement(n)
    )
      out.push(n.statement);
    if (
      ts.isCallExpression(n) &&
      ["forEach", "map", "filter", "some"].includes(callName(n) ?? "")
    ) {
      for (const a of n.arguments)
        if (ts.isArrowFunction(a) || ts.isFunctionExpression(a)) out.push(a.body);
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return out;
}

function names(node) {
  const found = new Set();
  const visit = (n) => {
    const c = callName(n);
    if (c) found.add(c);
    if (ts.isPropertyAccessExpression(n) && n.name.text === "offsetWidth") found.add("offsetWidth");
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

function findFunction(sf, name) {
  let hit = null;
  const visit = (n) => {
    if (
      (ts.isVariableDeclaration(n) &&
        ts.isIdentifier(n.name) &&
        n.name.text === name &&
        n.initializer) ||
      (ts.isFunctionDeclaration(n) && n.name?.text === name)
    )
      hit = ts.isVariableDeclaration(n) ? n.initializer : n;
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hit;
}

describe("first view: no hidden start state outside data-motion-ready", () => {
  for (const [file, css, attr] of [
    ["enter.css", ENTER_CSS, "data-ld-in"],
    ["motion.css", MOTION_CSS, "data-in"],
  ]) {
    it(`${file}: every ':not([${attr}])' rule is under [data-motion-ready]`, () => {
      const hidden = selectors(css).filter((s) => s.includes(`:not([${attr}])`));
      assert.ok(
        hidden.length >= 5,
        `found ${hidden.length} hidden start rules (cannot pass vacuously)`,
      );
      const bad = hidden.filter((s) => !s.includes("data-motion-ready"));
      assert.deepEqual(
        bad,
        [],
        `hidden start state without [data-motion-ready]: ${bad.join(" | ")}`,
      );
    });
  }

  it("the hero's first-paint entrances mirror the data-in rules and sit in the no-preference block", () => {
    const bare = MOTION_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    const heroRules = [
      ...bare.matchAll(/(#hero \[data-motion~="(wipe|land|stagger|fan)"\][^{]*)\{([^}]*)\}/g),
    ];
    const animations = heroRules.filter((m) => /animation:\s*ld-mo-/.test(m[3]));
    assert.ok(animations.length >= 4, `hero animation rules: ${animations.length}`);
    for (const m of animations) {
      const decl = m[3].match(/animation:\s*([^;]+);/)[1].trim();
      assert.ok(
        bare.includes(`animation: ${decl};`) && bare.split(`animation: ${decl};`).length > 2,
        `${m[1].trim()}: same animation as the data-in rule`,
      );
    }
    const heroAt = bare.indexOf('#hero [data-motion~="wipe"]');
    const mediaAt = bare.lastIndexOf("@media (prefers-reduced-motion: no-preference)", heroAt);
    assert.ok(
      mediaAt > -1 && mediaAt < heroAt,
      "hero rules sit after a no-preference media block opens",
    );
    assert.ok(!bare.slice(mediaAt, heroAt).includes("@media (prefers-reduced-motion: reduce)"));
  });
});

describe("first view: order and reads before writes", () => {
  it("settleFirstView runs before data-motion-ready is set", () => {
    const call = MOTION_TSX.indexOf("settleFirstView();");
    const flag = MOTION_TSX.indexOf('html.setAttribute("data-motion-ready"');
    assert.ok(call > -1 && flag > -1, "both statements exist");
    assert.ok(call < flag, "settleFirstView() is called before the flag is set");
  });

  it("the enter runtime decides the first window after the scan, with settleWhile", () => {
    const sf = parse("enter-client.ts", ENTER_TS);
    const onReady = findFunction(sf, "onReady");
    assert.ok(onReady, "onReady exists");
    const used = names(onReady);
    assert.ok(
      used.has("rectInFirstView") && used.has("settleWhile"),
      "onReady reads rects then settles",
    );
    const observe = findFunction(sf, "observe");
    assert.ok(observe && names(observe).has("push"), "observe only queues while booting");
    assert.ok(!names(observe).has("rectInFirstView"), "observe does not read layout");
  });

  for (const [file, text, fn] of [
    ["motion-client.tsx", MOTION_TSX, "settleFirstView"],
    ["enter-client.ts", ENTER_TS, "onReady"],
    ["enter-client.ts", ENTER_TS, "settleWhile"],
  ]) {
    it(`${fn}: no loop body both reads layout and writes attributes`, () => {
      const f = findFunction(parse(file, text), fn);
      assert.ok(f, `${fn} exists`);
      const bodies = loopBodies(f);
      assert.ok(bodies.length > 0, `${fn} has loops to check (cannot pass vacuously)`);
      for (const body of bodies) {
        const n = names(body);
        const reads = [...n].filter((x) => READS.has(x));
        const writes = [...n].filter((x) => WRITES.has(x));
        assert.ok(
          !(reads.length && writes.length),
          `${fn}: a loop reads (${reads}) and writes (${writes})`,
        );
      }
    });
  }

  it("only animations created by the marking are finished", () => {
    assert.match(ENTER_TS, /const before = new Set\(document\.getAnimations\(\)\)/);
    assert.match(ENTER_TS, /if \(before\.has\(a\)\) continue;/);
    assert.match(ENTER_TS, /iterations === Infinity\) continue;/);
  });
});
