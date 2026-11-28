#!/usr/bin/env node
/* docs/standards/ui.md "Selected / current": the chosen item is rung in the accent tint, never --mark. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findSelectedRingProblems } from "./check-selected-ring.mjs";

const why = (src) => findSelectedRingProblems(src).map((p) => p.why);

test("the shared ring and the tint pass", () => {
  const src = `
<Segment className="max-sm:w-full border border-separator" selectedKey={k}>
  <Segment.Item className="data-[selected=true]:font-semibold [&_[data-slot=segment-indicator]]:rounded-control" id="a">A</Segment.Item>
</Segment>
<Tabs.Indicator />
<Radio.Content className="rounded-control data-[selected=true]:bg-accent-soft data-[selected=true]:shadow-[inset_0_0_0_1px_var(--lit-edge)]" />
<Radio.Content className="border data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft" />
<button aria-pressed={on} className={clsx("border focus-visible:outline-2 focus-visible:outline-focus", on && "aria-pressed:bg-accent-soft border-(--lit-edge)")} />`;
  assert.deepEqual(findSelectedRingProblems(src), []);
});

test("the mark elsewhere (glyphs, focus, a plain edge, a step state map) is not a selected ring", () => {
  const src = `
<Mark className="block h-3 w-1.5 -skew-x-12 bg-mark" />
<input className="border border-separator focus:border-mark focus:outline-none" />
<Card className="gap-1 border-s-2 border-mark p-3" />
const STATE = { current: "border-mark bg-transparent text-mark shadow-none" };
<li aria-current={a} className={clsx("rounded-control", dragging && "ring-2 ring-accent/40", "hover:ring-accent")} />`;
  assert.deepEqual(findSelectedRingProblems(src), []);
});

test("an override of the Segment thumb fails, in either spelling", () => {
  assert.equal(
    why(
      `<Segment className="border [&_.segment__indicator]:shadow-[inset_0_0_0_1px_var(--mark)]" />`,
    ).length,
    1,
  );
  const both = why(
    `<Segment.Item className="[&_[data-slot=segment-indicator]]:bg-accent-soft [&_[data-slot=segment-indicator]]:shadow-[inset_0_-2px_0_var(--mark)]" />`,
  );
  assert.equal(both.length, 2);
  assert.match(both[0], /paints the Segment thumb/);
});

test("a Tabs.Indicator drawn as a bar fails", () => {
  const out = why(
    `<Tabs.Tab id="a">A<Tabs.Indicator className="h-[3px] bg-[var(--mark)]" /></Tabs.Tab>`,
  );
  assert.equal(out.length, 1);
  assert.match(out[0], /Tabs\.Indicator/);
});

test("a chosen-state variant that rings in --mark or the raw accent fails", () => {
  for (const cls of [
    "data-[selected=true]:border-mark",
    "data-[selected=true]:shadow-[inset_0_0_0_2px_var(--mark)]",
    "data-[selected=true]:shadow-[0_0_0_1px_var(--mark)]",
    "data-[selected]:border-accent",
    "group-data-[selected=true]:border-accent",
    "aria-[current=true]:border-mark",
    "data-[selected=true]:ring-mark",
    "data-[selected=true]:inset-ring-(--mark)",
    "aria-pressed:border-[var(--mark)]/40",
  ]) {
    const out = why(`<Radio.Content className="rounded border ${cls}" />`);
    assert.equal(out.length, 1, cls);
    assert.match(out[0], /accent tint \(--lit-edge\)/, cls);
  }
});

test("an element that says it is chosen and rings in --mark fails, whatever builds the class", () => {
  const src = `
<button
  aria-current={current || undefined}
  className={clsx("rounded-control border border-separator", current && "border-(--mark)")}
  type="button"
/>
<Pressable isSelected={on} className={on ? "bg-accent-soft/50 inset-ring-2 inset-ring-mark" : ""} />
<Button aria-pressed={on} className={clsx("rounded-control", on && "bg-default shadow-[inset_0_0_0_1.5px_var(--mark)]")} />
<li aria-current={a} className={\`border \${a ? "border-accent" : "border-border"}\`} />`;
  const problems = findSelectedRingProblems(src);
  assert.deepEqual(
    problems.map((p) => p.line),
    [4, 7, 8, 9],
  );
  assert.match(problems[0].why, /chosen <button>/);
});

test("the console source passes (the guard is run over src as part of lint)", () => {
  const script = fileURLToPath(new URL("./check-selected-ring.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /check-selected-ring: ok/);
});
