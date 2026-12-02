#!/usr/bin/env node
/* TASKLIST U.10: the RTL check catches physical sides, unmirrored pointing icons and slides. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = new URL(
  "../../../../../packages/academorix/cli/src/core/scripts/check/check-rtl.script.mjs",
  import.meta.url,
).pathname;

function run(source) {
  const dir = mkdtempSync(join(tmpdir(), "check-rtl-"));
  writeFileSync(join(dir, "fixture.tsx"), source);
  const r = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  return { code: r.status, out: r.stderr + r.stdout };
}

test("logical, mirrored and marked code passes", () => {
  const r = run(`export const A = () => (
  <div className="ms-2 text-start group-hover:translate-x-1 rtl:group-hover:-translate-x-1">
    <ArrowRight aria-hidden className="rtl:-scale-x-100" />
    <Map.Controls position={dir === "rtl" ? "top-left" : "top-right"} />
    {/* rtl-physical: pitch coordinates */}
    <div className="left-2" />
  </div>
);
const ROW = { icon: ArrowRight }; // rtl-mirrored: Row flips it
`);
  assert.equal(r.code, 0, r.out);
});

test("physical sides, slides and unmirrored icons fail", () => {
  const r = run(`export const A = () => (
  <aside className="ml-2 -translate-x-full">
    <Sidebar side="left" />
    <Toast placement="bottom right" />
    <Column align="right" />
    <ChevronRight aria-hidden className="size-4" />
    <ArrowRotateLeft aria-hidden />
  </aside>
);
const ROW = { icon: ArrowLeft };
`);
  assert.equal(r.code, 1);
  for (const needle of [
    "ml-2",
    "-translate-x-full",
    'side="left',
    'placement="bottom right',
    'align="right',
    "<ChevronRight>",
    "<ArrowRotateLeft>",
    "icon ArrowLeft is passed by reference",
  ])
    assert.ok(r.out.includes(needle), `expected a finding for ${needle}\n${r.out}`);
});
