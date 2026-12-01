import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import ts from "typescript";

/*
 * Source rules for the Ops Website screens that no type can hold (ui.md 5e, operator AGENTS rule 10):
 * a link out of Ops goes through `ExternalLink` (new tab, `noopener noreferrer`, the mark and
 * "(opens in a new tab)"), and a hand-tinted notice (a div or section with a `-soft` background and
 * an alert or status role, or anything inside a failed-check block) is a `StatusNote` or `Alert`.
 * The files are parsed (any quoting of an attribute), not matched by a pattern.
 */

const dir = new URL("../../../screens/website/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");

const parse = (name: string, text: string) =>
  ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const walk = (node: ts.Node, visit: (n: ts.Node) => void) => {
  visit(node);
  ts.forEachChild(node, (c) => walk(c, visit));
};

/** The text of a string-like attribute value: "x", 'x', {"x"}, {'x'}, {`x`}; null for the rest. */
const literalOf = (attr: ts.JsxAttribute): string | null => {
  const init = attr.initializer;
  if (!init) return null;
  if (ts.isStringLiteral(init)) return init.text;
  if (ts.isJsxExpression(init) && init.expression) {
    const e = init.expression;
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
  }
  return null;
};

const attrsOf = (el: ts.JsxOpeningLikeElement) =>
  el.attributes.properties.filter(ts.isJsxAttribute);
const attrNamed = (el: ts.JsxOpeningLikeElement, name: string) =>
  attrsOf(el).find((a) => a.name.getText() === name);
const tagOf = (el: ts.JsxOpeningLikeElement) => el.tagName.getText();

/** What a screen's source does that the rules care about. */
function scan(name: string, text: string) {
  const sf = parse(name, text);
  const found = { newTabTargets: 0, windowOpens: 0, rawAnchors: 0, softNotices: [] as string[] };
  walk(sf, (n) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const target = attrNamed(n, "target");
      if (target && literalOf(target) === "_blank") found.newTabTargets++;
      if (tagOf(n) === "a") found.rawAnchors++;
      const role = attrNamed(n, "role");
      const klass = attrNamed(n, "className");
      const isBox = ["div", "section", "p", "aside"].includes(tagOf(n));
      if (
        isBox &&
        role &&
        ["alert", "status"].includes(literalOf(role) ?? "") &&
        klass &&
        /bg-(danger|warning|success|accent)-soft/.test(klass.getText())
      ) {
        found.softNotices.push(tagOf(n));
      }
    }
    // A target set in an object (`{ target: "_blank" }`) or a window.open call also opens a tab.
    if (ts.isPropertyAssignment(n) && n.name.getText() === "target") {
      const v = n.initializer;
      if (ts.isStringLiteral(v) && v.text === "_blank") found.newTabTargets++;
    }
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.getText() === "window.open"
    ) {
      found.windowOpens++;
    }
  });
  // A failed-check block (named Failed..., or Check + Block, Strip, Notice, Banner) never carries a hand-made soft tint.
  walk(sf, (n) => {
    if (
      ts.isFunctionDeclaration(n) &&
      n.name &&
      /Failed|Check(Block|Strip|Notice|Banner)/.test(n.name.text) &&
      /bg-(danger|warning|success|accent)-soft/.test(n.getText())
    ) {
      found.softNotices.push(n.name.text);
    }
  });
  return found;
}

test("the Website screens are found", () => {
  assert.ok(files.includes("content-parts.tsx"));
  assert.ok(files.length >= 15);
});

test("only ExternalLink opens a new tab, and no raw anchor is left outside it", () => {
  for (const f of files) {
    const s = scan(f, read(f));
    if (f === "content-parts.tsx") {
      // ExternalLink: one `common` object holding target and rel, shared by its two anchors.
      assert.equal(s.newTabTargets, 1, `${f}: exactly one target _blank (in ExternalLink)`);
      assert.equal(s.rawAnchors, 2, `${f}: the two anchors of ExternalLink only`);
    } else {
      assert.equal(s.newTabTargets, 0, `${f} must use ExternalLink for a new tab`);
      assert.equal(s.rawAnchors, 0, `${f} must not hold a raw <a href>`);
    }
    // The only window.open is the Pages row menu, checked by the next test.
    assert.equal(s.windowOpens, f === "pages.tsx" ? 1 : 0, `${f}: window.open`);
  }
});

test("ExternalLink keeps noopener noreferrer, says the new tab and has the icon look", () => {
  const src = read("content-parts.tsx");
  assert.match(src, /rel: "noopener noreferrer"/);
  assert.match(src, /p\("newTab"\)/);
  assert.match(src, /look === "icon"/);
});

test("the editor item of the Pages row menu carries the new-tab words", () => {
  const src = read("pages.tsx");
  assert.match(src, /textValue=\{`\$\{w\("actEditor"\)\} \(\$\{c\("newTab"\)\}\)`\}/);
  assert.match(src, /sr-only">\(\{c\("newTab"\)\}\)/);
});

test("no hand-tinted notice strip and no failed-check block with a soft tint", () => {
  for (const f of files) {
    assert.deepEqual(scan(f, read(f)).softNotices, [], `${f} has a hand-made soft notice`);
  }
  const detail = read("page-detail.tsx");
  assert.ok(/function FailedCheckBlock[\s\S]*?<Alert/.test(detail), "FailedCheckBlock is an Alert");
});

test("the rules catch every way of writing the violations (negative fixtures)", () => {
  const single = scan("x.tsx", `const a = <a href="https://x.test" target='_blank'>x</a>;`);
  assert.equal(single.newTabTargets, 1);
  assert.equal(single.rawAnchors, 1);
  const braced = scan("x.tsx", `const a = <a href={u} target={"_blank"} rel="noopener">x</a>;`);
  assert.equal(braced.newTabTargets, 1);
  const tpl = scan("x.tsx", "const a = <a href={u} target={`_blank`}>x</a>;");
  assert.equal(tpl.newTabTargets, 1);
  const double = scan("x.tsx", `const a = <a href={u} target="_blank">x</a>;`);
  assert.equal(double.newTabTargets, 1);
  assert.equal(scan("x.tsx", `const f = () => window.open(u, "_blank");`).windowOpens, 1);
  const strip = scan(
    "x.tsx",
    `const a = <div role="alert" className="rounded p-3 bg-danger-soft">x</div>;`,
  );
  assert.deepEqual(strip.softNotices, ["div"]);
  const block = scan(
    "x.tsx",
    `function FailedCheckBox() { return <section className="bg-warning-soft">x</section>; }`,
  );
  assert.deepEqual(block.softNotices, ["FailedCheckBox"]);
  // Not violations: a chip with a soft tint and no role, a router link, a button.
  const fine = scan(
    "x.tsx",
    `const a = <span className="bg-danger-soft">x</span>; const b = <Link to="/x" />;`,
  );
  assert.deepEqual(fine, { newTabTargets: 0, windowOpens: 0, rawAnchors: 0, softNotices: [] });
});
