#!/usr/bin/env node
/*
 * apps/academorix/help/src/internal/standards/ui.md "Selected / current": the chosen item is rung in the accent tint, never --mark,
 * and the tint is never its only signal (the strong weight that wins, or its mark).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findSelectedRingProblems, findTintOnlyProblems } from "../check-selected-ring.mjs";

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
  const script = fileURLToPath(new URL("../check-selected-ring.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /check-selected-ring: ok/);
});

// --- the second signal: the tint is never the chosen item's only signal --------------------------

const tintOnly = (src, shared) => findTintOnlyProblems(src, shared).map((p) => p.line);

test("a chosen item with the tint and a winning weight or a mark passes", () => {
  const src = `
<Tabs.Tab className="h-8 px-3 type-small font-medium! data-[selected=true]:font-semibold!" id="a">A</Tabs.Tab>
<Segment.Item className="h-9 type-small data-[selected=true]:font-semibold" id="b">B</Segment.Item>
<Tabs.Tab className="h-8 px-3" id="c">C</Tabs.Tab>
<Link aria-current={active ? "page" : undefined} className={clsx("type-small border", active ? "border-(--lit-edge) bg-accent-soft font-semibold!" : "border-separator")} />
<Radio.Content className="border data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
  <Radio.Control><Radio.Indicator /></Radio.Control>
</Radio.Content>
<Button aria-pressed={on} className={clsx("relative", on && "bg-accent-soft shadow-[inset_0_0_0_1px_var(--lit-edge)]")}>
  <Eye aria-hidden />
  <SelectedMark placement="corner" shown={on} />
</Button>
<button aria-current={on || undefined} className={clsx("group flex", on && "bg-accent-soft")}>
  <span className="truncate font-medium group-aria-[current=true]:font-semibold">Name</span>
</button>
<li aria-current={on} className={\`border \${on ? "border-(--lit-edge) bg-accent-soft" : "border-border"}\`}>
  <CurrentMark />
</li>
<li className={clsx("rounded-xl", isOver && "bg-accent/10")} />`;
  const own = `${src}
function CurrentMark() {
  return <span data-selected-mark="" />;
}`;
  assert.deepEqual(tintOnly(own), []);
});

test("an important resting weight beats a plain chosen weight: the !important override fails", () => {
  // The verifier's case: font-medium! is 500 !important and beats data-[selected=true]:font-semibold.
  const out = findTintOnlyProblems(
    `<Tabs.Tab className="h-8 px-3 type-small font-medium! data-[selected=true]:font-semibold" id="a">A</Tabs.Tab>
<Segment.Item className="h-7! px-2.5! type-small font-medium! data-[selected=true]:font-semibold" id="b">B</Segment.Item>`,
  );
  assert.deepEqual(
    out.map((p) => p.line),
    [1, 2],
  );
  assert.match(out[0].why, /beats the shared chosen weight/);
  // The same override on a one-off chosen item.
  assert.deepEqual(
    tintOnly(
      `<Button aria-current={c} className="type-small font-normal! data-[current=true]:bg-accent-soft data-[current=true]:font-semibold" data-current={c} />`,
    ),
    [1],
  );
});

test("a type role beats a plain weight in the chosen branch, and a shared control's own weight needs a winner", () => {
  assert.deepEqual(
    tintOnly(
      `<Link aria-current={a ? "page" : undefined} className={clsx("type-small px-3", a ? "bg-accent-soft font-semibold" : "text-muted")} />`,
    ),
    [1],
  );
  assert.deepEqual(
    tintOnly(
      `<Segment.Item className={clsx("h-9 px-3 type-small", on && "font-semibold")} id="a">A</Segment.Item>`,
    ),
    [1],
  );
});

test("a one-off chosen state drawn with the tint alone fails, however its class is built", () => {
  const src = `
<Button aria-pressed={on} className={clsx("rounded-control", on && "bg-accent-soft text-accent-soft-foreground shadow-[inset_0_0_0_1px_var(--lit-edge)]")}>
  <Eye aria-hidden />
</Button>
<li aria-current={a} className={\`border \${a ? "border-(--lit-edge) bg-accent-soft" : "border-border"}\`}>x</li>
<Link aria-current={a ? "page" : undefined} className={clsx("type-small border px-3 font-medium", a ? "border-(--lit-edge) bg-accent-soft" : "border-separator")} />
<button aria-current={c || undefined} className="border font-semibold aria-[current=true]:border-(--lit-edge) aria-[current=true]:bg-accent-soft" />
<button aria-pressed={on} className={clsx("border font-semibold", on ? "border-(--lit-edge) bg-accent-soft" : "border-separator")}>
  <span className="font-semibold">{name}</span>
</button>
<div className={clsx("grid", sel && "bg-accent-soft")} aria-selected={sel} />
<button aria-current={c ? "true" : undefined} className={clsx(ROW, c && ROW_ON)} />
<button aria-pressed={on} className={clsx({ "bg-accent-soft": on })} />`;
  assert.deepEqual(
    tintOnly(src, new Map([["ROW_ON", '"bg-accent-soft hover:bg-accent-soft"']])),
    [2, 5, 6, 7, 8, 11, 12, 13],
  );
});

test("a chosen item written inside another tag's prop is read on its own", () => {
  // The verifier's case (attendance-correction.tsx): the status buttons sit in `extra={…}` of a dialog,
  // so one pass over the outer tag never read them.
  const nested = `
<ReasonDialog
  title="Correct"
  extra={
    <div className="flex gap-2" role="group">
      {LIST.map((s) => (
        <button
          key={s.id}
          aria-pressed={next === s.id}
          className={clsx(
            "min-h-11 rounded-control border px-3 type-small font-semibold",
            next === s.id ? "border-(--lit-edge) bg-accent-soft text-accent-soft-foreground" : "border-separator text-muted",
          )}
          type="button"
        >
          {s.label}
        </button>
      ))}
    </div>
  }
/>`;
  assert.deepEqual(tintOnly(nested), [7]);
  // The same in a self-closing prop, and the --mark ring there too.
  assert.deepEqual(
    tintOnly(
      `<Field icon={<button aria-pressed={on} className={clsx("border", on && "bg-accent-soft")} />} />`,
    ),
    [1],
  );
  assert.deepEqual(
    findSelectedRingProblems(
      `<Field icon={<button aria-pressed={on} className={clsx("border", on && "border-mark")} />} />`,
    ).map((p) => p.line),
    [1],
  );
  // With its mark it passes, nested or not.
  assert.deepEqual(
    tintOnly(`<ReasonDialog
  extra={
    <button aria-pressed={on} className={clsx("inline-flex border", on && "bg-accent-soft")} type="button">
      {label}
      <SelectedMark shown={on} />
    </button>
  }
/>`),
    [],
  );
});

test("a tile drawn chosen around an overlay pressable says so with data-active and is read", () => {
  // The verifier's case (kpi.tsx): aria-pressed sits on the overlay button, the tint on the tile, and
  // a comment in the className holds an apostrophe and backticks that are not strings.
  const tile = (mark) => `
<KPI
  className={clsx(
    // The board's \`.kg-t\`: label, figure, change, stacked from the top.
    "relative bg-surface p-4",
    /* the applied filter */ isActive && "bg-accent-soft hover:bg-accent-soft",
    className,
  )}
  data-active={isActive || undefined}
>
  <button aria-pressed={!!isActive} className="absolute inset-0" type="button" />
  <KPI.Header><span>{label}</span>${mark}</KPI.Header>
</KPI>`;
  assert.deepEqual(tintOnly(tile("")), [2]);
  assert.deepEqual(tintOnly(tile(`<SelectedMark className="ms-auto" shown={!!isActive} />`)), []);
});
