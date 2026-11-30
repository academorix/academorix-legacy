import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = new URL("../..", import.meta.url).pathname;

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (name.endsWith(".tsx")) yield path;
  }
}

test("every Ops table is an OpsGrid: no screen draws a raw DataGrid", () => {
  const raw = [...files(src)]
    .filter((f) => !f.endsWith("components/ops-grid/ops-grid.tsx"))
    .filter((f) => /<DataGrid[\s<]/.test(readFileSync(f, "utf8")))
    .map((f) => f.slice(src.length));
  assert.deepEqual(raw, []);
});

test("OpsGrid is the secondary variant in a scrolling box, and nothing else is fixed", () => {
  const body = readFileSync(join(src, "components", "ops-grid", "ops-grid.tsx"), "utf8");
  assert.match(body, /scrollContainerClassName="overflow-auto"/);
  assert.match(body, /variant="secondary"/);
  assert.match(body, /Omit<DataGridProps<T>, "variant" \| "scrollContainerClassName">/);
});
