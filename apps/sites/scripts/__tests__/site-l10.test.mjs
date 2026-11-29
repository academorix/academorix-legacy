/**
 * UI rule L10 on the public site (19 Nov 2026): one MAIN action per view. The main action is the
 * academy-coloured key (`.st-btn` with no `st-btn-ghost` / `st-btn-quiet`, `<Btn look="fill">`); the second
 * action in the same view is the flat secondary (ghost) or a link, never a second main. Pins what a
 * machine can read: inside one section, one view (`bf-main`, `st-state`) or one row of actions
 * (`st-actions`, `st-stepnav`, `st-card-foot`, `st-whandoff`), the buttons that can show together hold at
 * most one main. The two sides of a condition never show together (`a ? <main/> : <main/>` counts one);
 * a `<Btn look={x ? "ghost" : "fill"}>` is the secondary that steps back by itself, so it counts none.
 * Also pins that a section whose actions hold the main button tells the phone's sticky bar
 * (`data-st-primary`), and that the header's button steps back when the page's first section has its own.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const SOURCES = walk("src/components/site").filter((f) => f.endsWith(".tsx"));

/** The elements that are one view or one row of actions. */
const ROW = /\b(st-actions|st-stepnav|st-card-foot|st-whandoff|st-menu-foot|bf-main|st-state)\b/;
const BUTTON_TAGS = new Set(["a", "button", "SiteNavLink", "ExtLink", "WLink", "SiteLink"]);

const open = (el) => (ts.isJsxElement(el) ? el.openingElement : el);
const attrOf = (el, name) =>
  open(el).attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === name);

/** Every string literal of an attribute value (`"a"`, `{"a"}`, `{x ? "a" : "b"}`), else []. */
function strings(a) {
  const out = [];
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(n.text);
    else if (ts.isTemplateExpression(n)) out.push(n.head.text);
    ts.forEachChild(n, visit);
  };
  if (a?.initializer) visit(a.initializer);
  return out;
}

/** 1 when the element is a main button (a key), else 0. */
function main(el) {
  const o = open(el);
  const tag = o.tagName.getText();
  if (tag === "Btn") {
    const look = attrOf(el, "look");
    if (!look) return 1;
    const init = look.initializer;
    if (
      init &&
      ts.isJsxExpression(init) &&
      init.expression &&
      ts.isConditionalExpression(init.expression)
    )
      return 0;
    return strings(look).some((v) => v === "fill" || v === "ink") ? 1 : 0;
  }
  if (!BUTTON_TAGS.has(tag)) return 0;
  const classes = strings(attrOf(el, "className")).filter((c) => /\bst-btn\b/.test(c));
  return classes.some((c) => !/\bst-btn-(ghost|quiet)\b/.test(c)) ? 1 : 0;
}

/** The most main buttons one view can show at once under `node` (the sides of a condition are alternatives). */
function mains(node) {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    const own = main(node);
    if (own) return own;
    return ts.isJsxElement(node) ? node.children.reduce((n, c) => n + mains(c), 0) : 0;
  }
  if (ts.isJsxFragment(node)) return node.children.reduce((n, c) => n + mains(c), 0);
  if (ts.isJsxExpression(node)) return node.expression ? mains(node.expression) : 0;
  if (ts.isParenthesizedExpression(node)) return mains(node.expression);
  if (ts.isConditionalExpression(node))
    return Math.max(mains(node.whenTrue), mains(node.whenFalse));
  if (ts.isBinaryExpression(node)) return mains(node.right);
  if (ts.isCallExpression(node)) return node.arguments.reduce((n, a) => n + mains(a), 0);
  if (ts.isArrowFunction(node)) return mains(node.body);
  if (ts.isBlock(node)) return 0;
  return 0;
}

/** The views of one file that can show more than one main button. */
function breaches(rel) {
  const sf = ts.createSourceFile(rel, read(rel), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  const visit = (node) => {
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText();
      const cls = strings(attrOf(node, "className")).join(" ");
      const view = tag === "section" || tag === "aside" || ROW.test(cls);
      if (view && mains(node) > 1)
        out.push(`${rel}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} <${tag}>`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

test("L10: no section, view or row of actions on the public site shows two main buttons", () => {
  const found = SOURCES.flatMap(breaches);
  assert.deepEqual(found, [], `two main buttons in one view:\n${found.join("\n")}`);
});

test("L10: the checker sees a second main and lets a ghost, a quiet button, a link and a condition's two sides through", () => {
  const run = (jsx) => {
    const sf = ts.createSourceFile(
      "x.tsx",
      `const x = ${jsx};`,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    let root;
    const find = (n) => {
      if (!root && (ts.isJsxElement(n) || ts.isJsxFragment(n))) root = n;
      else ts.forEachChild(n, find);
    };
    find(sf);
    return mains(root);
  };
  assert.equal(run(`<div><Btn link={a} /><Btn link={b} /></div>`), 2);
  assert.equal(
    run(`<div><a className="st-btn" /><button className="st-btn st-btn-sm" /></div>`),
    2,
  );
  assert.equal(run(`<div><Btn link={a} /><Btn link={b} look="ghost" /></div>`), 1);
  assert.equal(run(`<div><Btn link={a} /><a className="st-btn st-btn-ghost" /></div>`), 1);
  assert.equal(run(`<div><Btn link={a} /><button className="st-btn st-btn-quiet" /></div>`), 1);
  assert.equal(run(`<div><Btn link={a} /><Btn link={b} look={a ? "ghost" : "fill"} /></div>`), 1);
  assert.equal(run(`<div>{a ? <Btn link={a} /> : <a className="st-btn" />}</div>`), 1);
  assert.equal(run(`<div><Btn link={a} /><a className="st-link" /></div>`), 1);
});

test("L10: a section that holds the main button in its actions tells the phone's sticky bar", () => {
  // The sticky bar steps aside while a `data-st-primary` is on screen: every main-bearing row of actions
  // in a section or generated page carries it, so the bar's button is never a second main beside it.
  for (const rel of [
    "src/components/site/sections/hero.tsx",
    "src/components/site/sections/cta.tsx",
    "src/components/site/sections/openday.tsx",
    "src/components/site/generated/programme.tsx",
    "src/components/site/generated/branch.tsx",
    "src/components/site/generated/news.tsx",
    "src/components/site/sections/news.tsx",
    "src/components/site/sections/form.tsx",
  ]) {
    const src = read(rel);
    assert.ok(/data-st-primary/.test(src), `${rel}: the main button's row carries data-st-primary`);
  }
});

test("L10: the header's button steps back to the flat secondary when the page opens with its own main", () => {
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(frame, /look=\{leadHasPrimary\(ctx\) \? "ghost" : "fill"\}/);
  const lead = frame.slice(
    frame.indexOf("function leadHasPrimary"),
    frame.indexOf("export function SiteHeader"),
  );
  for (const kind of ["hero", "cta", "openday"])
    assert.ok(lead.includes(`"${kind}"`), `leadHasPrimary knows the ${kind} section`);
  // a generated programme page and a booking form's page carry their own main too
  assert.match(lead, /generatedKey\(ctx\.page\.path, "programme"\)/);
  assert.match(lead, /bookingPage\(ctx\)/);
  // and the phone's sticky bar (the same button) is not drawn beside a booking form's own
  assert.match(frame, /isCurrent\(ctx, button\.href\) \|\| bookingPage\(ctx\)/);
});

test("L10: an action repeated on every card or row is never a main button (ACA-969)", () => {
  // The programme cards' register, the trials' book and the events' book show once per card or row,
  // so a list of them would show many main actions at once: each is the flat secondary or a link.
  const keys = (rel) => {
    const sf = ts.createSourceFile(rel, read(rel), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const out = [];
    const visit = (node) => {
      if ((ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) && main(node))
        out.push(`${rel}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`);
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
  };
  for (const rel of [
    "src/components/site/live/programme-card.tsx",
    "src/components/site/sections/trials.tsx",
    "src/components/site/sections/events.tsx",
  ]) {
    const src = read(rel);
    assert.ok(/st-btn-ghost|look="ghost"|st-link/.test(src), `${rel} draws its row's action`);
    assert.deepEqual(keys(rel), [], `${rel}: a main button on a card or row`);
  }
});

test("L10: the ghost and the key are the existing recipe, no new variant", () => {
  const kit = read("src", "styles", "v3", "20-kit.css");
  assert.match(kit, /\.ax \.st-btn:not\(\.st-btn-ghost, \.st-btn-quiet\)/);
  const variants = new Set(
    SOURCES.flatMap((f) => [...read(f).matchAll(/\bst-btn-([a-z]+)\b/g)].map((m) => m[1])),
  );
  for (const v of variants)
    assert.ok(["sm", "ghost", "quiet", "block"].includes(v), `st-btn-${v} is not a variant`);
});
