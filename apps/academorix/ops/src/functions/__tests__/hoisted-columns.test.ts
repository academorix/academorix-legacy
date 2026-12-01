import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * The table cells of the Words list, the Templates list and the module flags are built by functions
 * at module scope (a cell written inside a component's render is a component defined during render:
 * it remounts every render and loses its state). The component takes the same props and renders the
 * same columns, so the pin is the shape: the builder is at module scope, takes what it closes over
 * as arguments, and the component body holds no cell.
 */
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const cases = [
  { file: "components/website/words-list.tsx", builder: "wordColumns", component: "WordsList" },
  {
    file: "screens/website-templates.tsx",
    builder: "templateColumns",
    component: "TemplatesReady",
  },
  {
    file: "components/module-flags/module-flags.tsx",
    builder: "moduleColumns",
    component: "ModuleFlags",
  },
] as const;

for (const { file, builder, component } of cases) {
  test(`${file}: ${builder} is at module scope and ${component} holds no cell renderer`, () => {
    const src = read(file);
    const at = src.search(new RegExp(`^function ${builder}\\(`, "m"));
    assert.ok(at >= 0, `${builder} is declared at the start of a line, outside any component`);
    const start = src.search(new RegExp(`^(export )?function ${component}\\(`, "m"));
    assert.ok(start > at, `${component} comes after ${builder}`);
    assert.ok(src.slice(at, start).includes("cell:"), `${builder} holds the cells`);
    assert.equal(src.slice(start).includes("cell:"), false, `${component} writes no cell`);
    assert.ok(
      new RegExp(`${builder}\\(\\{`).test(src.slice(start)),
      `${component} calls ${builder} with what the cells need`,
    );
  });
}
