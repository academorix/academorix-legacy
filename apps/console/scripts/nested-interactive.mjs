/*
 * Nested interactive controls (WCAG 4.1.2 / axe `nested-interactive`): a button, link, checkbox
 * or input inside another button or link. Screen readers announce only the outer control and
 * the inner one can't be reached by keyboard. Reads a .tsx source with the TypeScript parser and
 * lists every JSX control that sits inside another one, so a `<Link><Button/></Link>` or a
 * `<button><Checkbox/></button>` fails `pnpm lint` (scripts/check-platform.mjs, rule `nested`).
 *
 * What it can't see: a control reached through a variable (`<button>{content}</button>`).
 * ResourceTable's card rows handle that by never wrapping a cell in a button.
 */
import ts from "typescript";

/** Controls that may not contain another control. */
const OUTER = new Set(["button", "a", "Button", "Link", "RouterLink", "NavLink", "ToggleButton"]);
/** Controls that may not sit inside one of the above. */
const INNER = new Set([
  ...OUTER,
  "input",
  "select",
  "textarea",
  "Input",
  "Checkbox",
  "Switch",
  "Radio",
  "DisplayId",
  "CloseButton",
]);

const tagOf = (node) => {
  const opening = ts.isJsxElement(node) ? node.openingElement : node;
  return opening.tagName.getText();
};

/**
 * @param {string} source
 * @param {string} [fileName]
 * @returns {{ line: number; outer: string; inner: string }[]}
 */
export function nestedInteractive(source, fileName = "file.tsx") {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found = [];
  /** @param {ts.Node} node @param {string[]} outer */
  const visit = (node, outer) => {
    let next = outer;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = tagOf(node);
      if (INNER.has(tag) && outer.length) {
        const at = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        found.push({ line: at, outer: outer[outer.length - 1], inner: tag });
      }
      if (OUTER.has(tag)) next = [...outer, tag];
    }
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(file, []);
  return found;
}
