import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/refs: reading `s.isDragging` off the whole useSortable / useDraggable / useDroppable object
 * while rendering counts as reading a ref (the object also holds the node refs). The six drag lists
 * take the fields they use by name, so the render reads plain values. Same props, same behaviour.
 */
const read = (p) => readFileSync(new URL(`../../src/components/${p}`, import.meta.url), "utf8");

const FILES = [
  "platform/shell/arrange/sortable-list.tsx",
  "platform/shell/rail/workspace-rail.tsx",
  "platform/column-customizer-panel.tsx",
  "dashboard/studio/dashboard-studio.tsx",
  "website/section-list.tsx",
  "studio/lineup-builder.tsx",
  "dashboard/settings/forms/forms-page.tsx",
];

for (const f of FILES)
  test(`${f}: drag hooks are destructured, never read as a whole object`, () => {
    const src = read(f);
    assert.match(src, /const \{[^}]*\} = use(Sortable|Draggable|Droppable)\(/);
    assert.doesNotMatch(src, /const \w+ = use(Sortable|Draggable|Droppable)\(/);
  });
