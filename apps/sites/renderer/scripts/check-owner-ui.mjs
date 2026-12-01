#!/usr/bin/env node
/**
 * The owner's UI rules of 15 Nov 2026 as a lint for the academy sites (BRIEF "Owner UI rules"):
 *
 *   1. A link that leaves the site is written in one place, `src/components/site/ext.tsx` (`ExtLink`: the
 *      mark after the words, a new tab, `rel` noopener, "opens in a new tab" for a screen reader). The
 *      lint fails on `target="_blank"` or the mark (`<Ic name="ext">`) anywhere else, and on a plain
 *      `<a>` whose address is a literal `https://…` or that carries a `noopener` rel by hand.
 *   2. A code field is `src/components/site/code-field.tsx` (digits 90 ms apart, a caret, a success wave,
 *      one shake, reduced motion settled). The lint fails on a plain code input anywhere else
 *      (`autoComplete="one-time-code"`, or `name="code"` / `name="otp"`).
 *   4. Buttons in a row share one size: sibling buttons (`Btn`, `st-btn` links and buttons, the
 *      primitives `SiteNavLink` and `SiteButton` included) are all small or none of them is (a quiet
 *      text button does not count).
 *   5. Soft navigation (16 Nov 2026): an internal link is `SiteNavLink` (src/components/site/nav-link.tsx,
 *      next/link), never a plain `<a href>`: a click between two pages of one site must not load a
 *      document. A plain `<a>` is for a `#fragment`, `mailto:`, `tel:`, a download (`download`
 *      attribute or `siteDownloadHref`), the widget frames (src/components/site/widgets: documents of
 *      their own, counted by their parent) and the classic site. Anything else carries a comment
 *      `spa: <reason>` on the line or the line above (a consent choice that reloads on purpose, a
 *      `:target` lightbox, the booking hand-off). A `SiteNavLink plain` draws a plain `<a>`, so it is
 *      read the same way (the sites write their links through the primitives, check-pressables); a
 *      `plain={expr}` is a widget frame's choice and is not.
 *
 * A deliberate exception: a comment `owner-ui: <reason>` on the line or the line above.
 *
 *   node scripts/check-owner-ui.mjs            (app, components)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDERS = ["src/app", "src/components"];
/** Where the one link that leaves and the one code field are written. */
const EXT_FILES = new Set(["src/components/site/ext.tsx", "src/components/site/icons.tsx"]);
const CODE_FILES = new Set(["src/components/site/code-field.tsx"]);
/**
 * Where a plain internal `<a>` is the rule: the one link component, the widget frames, and the route
 * file whose classic branch (schema 1 documents) must not change at all.
 */
const SPA_FREE = (rel) =>
  rel === "src/components/site/nav-link.tsx" ||
  rel === "src/components/site/ext.tsx" ||
  rel.startsWith("src/components/site/widgets/") ||
  rel === "src/app/[locale]/[[...path]]/page.tsx";
/** An address that is not a page of the site: a hand-off the browser opens itself. */
const NOT_A_PAGE = /^(#|mailto:|tel:)/;
const NOT_A_PAGE_EXPR = /(callHref|telHref|siteDownloadHref|\bmail\b|\bics\b)/;
/** The classic site (schema 1 documents) must not change at all; it keeps its own links. */
const CLASSIC = new Set([
  "src/components/sections/sections.tsx",
  "src/components/not-found/not-found.tsx",
]);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (name.endsWith(".tsx")) yield p;
  }
}

const attr = (node, name) =>
  node.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === name);

/** The text of a string-ish attribute value (literal, `{"x"}`, or a template's head), else null. */
function text(a) {
  const init = a?.initializer;
  if (!init) return null;
  if (ts.isStringLiteral(init)) return init.text;
  const e = ts.isJsxExpression(init) ? init.expression : null;
  if (!e) return null;
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
  if (ts.isTemplateExpression(e)) return e.head.text;
  return null;
}

/** The JSX elements a child expression can draw (`cond ? <A/> : null`, `x && <A/>`). */
function drawn(node) {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return [node];
  if (ts.isJsxExpression(node) && node.expression) return drawn(node.expression);
  if (ts.isParenthesizedExpression(node)) return drawn(node.expression);
  if (ts.isConditionalExpression(node)) return [...drawn(node.whenTrue), ...drawn(node.whenFalse)];
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  )
    return drawn(node.right);
  return [];
}

/**
 * A plain `<a>`: written by hand, or the link primitive asked for one always (`SiteNavLink plain`, or
 * `plain={true}`). A `plain={expr}` is the widget frame's switch (the parent page decides), as before.
 */
const plainAnchor = (open) => {
  const tag = open.tagName.getText();
  if (tag === "a") return true;
  if (tag !== "SiteNavLink") return false;
  const plain = attr(open, "plain");
  if (!plain) return false;
  const init = plain.initializer;
  return !init || (ts.isJsxExpression(init) && init.expression?.kind === ts.SyntaxKind.TrueKeyword);
};

/** `{ small: boolean }` for a sibling that is a button, else null. */
function buttonSize(el) {
  const open = ts.isJsxElement(el) ? el.openingElement : el;
  const tag = open.tagName.getText();
  if (tag === "Btn") {
    const look = text(attr(open, "look"));
    if (look === "quiet") return null;
    return { small: !!attr(open, "small") };
  }
  if (tag === "a" || tag === "button" || tag === "SiteNavLink" || tag === "SiteButton") {
    const cls = (text(attr(open, "className")) ?? "").split(/\s+/);
    if (!cls.includes("st-btn") || cls.includes("st-btn-quiet")) return null;
    return { small: cls.includes("st-btn-sm") };
  }
  return null;
}

/** The violations of one source text: `{ line, kind, text }`. `rel` is the file's path under apps/sites/renderer. */
export function violations(rel, source) {
  if (CLASSIC.has(rel)) return [];
  const sf = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const out = [];
  const report = (node, kind, what) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    const note = kind === "spa" ? /(owner-ui|spa):/ : /owner-ui:/;
    if (note.test(lines[line] ?? "") || note.test(lines[line - 1] ?? "")) return;
    out.push({ line: line + 1, kind, text: what });
  };
  const walk = (node) => {
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText();
      const v = text(node);
      if (!EXT_FILES.has(rel)) {
        if (name === "target" && v === "_blank")
          report(node, "external", 'target="_blank" outside ExtLink (src/components/site/ext.tsx)');
        if (name === "name" && v === "ext" && node.parent.parent.tagName?.getText() === "Ic")
          report(node, "external", "the external mark outside ExtLink / ExtMark");
      }
      if (!CODE_FILES.has(rel)) {
        const tag = node.parent.parent.tagName?.getText();
        if (
          tag === "input" &&
          ((name === "autoComplete" && v === "one-time-code") ||
            (name === "name" && (v === "code" || v === "otp")))
        )
          report(
            node,
            "code-field",
            "a plain code input: use CodeField (src/components/site/code-field.tsx)",
          );
      }
    }
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && !EXT_FILES.has(rel)) {
      if (plainAnchor(node)) {
        const href = text(attr(node, "href"));
        if (href !== null && /^(https?:)?\/\//i.test(href))
          report(node, "external", "an address that leaves the site on a plain <a>: use ExtLink");
        if (/noopener/.test(text(attr(node, "rel")) ?? ""))
          report(node, "external", "a hand-written noopener rel on a plain <a>: use ExtLink");
      }
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      plainAnchor(node) &&
      !SPA_FREE(rel)
    ) {
      const a = attr(node, "href");
      const href = text(a);
      const expr =
        a?.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : null;
      const handOff =
        !!attr(node, "download") ||
        (href !== null ? NOT_A_PAGE.test(href) : !!expr && NOT_A_PAGE_EXPR.test(expr.getText()));
      if (a && !handOff && !/^(https?:)?\/\//i.test(href ?? ""))
        report(
          node,
          "spa",
          "an internal link on a plain <a>: use SiteNavLink (soft navigation), or say why with `spa: <reason>`",
        );
    }
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const sizes = node.children.flatMap(drawn).flatMap((el) => {
        const s = buttonSize(el);
        return s ? [{ el, ...s }] : [];
      });
      if (new Set(sizes.map((s) => s.small)).size > 1)
        report(
          sizes[0].el,
          "one-size",
          "buttons in one row must share one size (all small or none)",
        );
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let bad = 0;
  for (const folder of FOLDERS)
    for (const file of files(join(root, folder))) {
      const rel = relative(root, file).split(sep).join("/");
      for (const v of violations(rel, readFileSync(file, "utf8"))) {
        bad++;
        console.error(`${rel}:${v.line}  ${v.kind}: ${v.text}`);
      }
    }
  if (bad) {
    console.error(
      `\ncheck-owner-ui: ${bad} breach(es) of the owner's UI rules of 15 Nov (BRIEF "Owner UI rules").`,
    );
    process.exit(1);
  }
  console.log(
    "check-owner-ui: external links, code fields, button rows and soft navigation follow the owner rules",
  );
}
