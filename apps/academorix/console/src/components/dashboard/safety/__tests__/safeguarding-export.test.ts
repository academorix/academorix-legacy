/*
 * ACA-3192 (CTO 3 Dec): the safeguarding case queue has no CSV export. The queue's table turns the
 * export off, and the shared list honours that everywhere it would offer one: the page's Export
 * button (and its shortcut) and the selection's export in the bulk bar.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const queue = read("../safeguarding-view.tsx");
const table = read("../../crud/resource-table.tsx");
const bar = read("../../crud/bulk-action-bar.tsx");

describe("the safeguarding case queue has no export", () => {
  it("its table turns the export off", () => {
    const at = queue.indexOf('csvFilename="safeguarding-cases"');
    assert.ok(at > 0);
    const tag = queue.slice(queue.lastIndexOf("<ResourceTable", at), queue.indexOf("/>", at));
    assert.match(tag, /exportable=\{false\}/);
  });

  it("the list offers no Export button and no selection export when it is off", () => {
    assert.match(table, /const exportButton = exportable \?/);
    assert.match(table, /onExport=\{exportable \? .* : undefined\}/);
    assert.doesNotMatch(table, /^\s*<PageAction>\{exportButton\}<\/PageAction>/m);
  });

  it("the bulk bar shows the export item only when the list gives it one", () => {
    assert.match(bar, /onExport\?: \(\) => void;/);
    const items = bar.split('id="__export"').length - 1;
    const guarded = bar.match(/\{onExport \? \(\s*<Dropdown\.Item id="__export"/g)?.length ?? 0;
    assert.equal(guarded, items);
  });
});
