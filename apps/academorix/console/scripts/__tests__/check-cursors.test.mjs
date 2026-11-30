#!/usr/bin/env node
/* apps/academorix/docs/src/internal/standards/ui.md §4 "Cursors": the hand is only on real controls, set globally. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { findCursorProblems } from "../check-cursors.mjs";

test("controls and roled elements pass", () => {
  const src = `
<button type="button" onClick={() => go()}>Open</button>
<Button onPress={go}>Open</Button>
<div role="button" tabIndex={0} onClick={go} className="cursor-pointer">Open</div>
<label className="cursor-pointer"><input type="radio" /></label>
<summary className="cursor-pointer">More</summary>`;
  assert.deepEqual(findCursorProblems(src), []);
});

test("onClick on a plain element is reported", () => {
  const src = `\n<div className={clsx("p-2", a && "b")} onClick={() => setOpen(!open)}>x</div>`;
  const problems = findCursorProblems(src);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].line, 2);
  assert.match(problems[0].why, /onClick on a <div> with no role/);
});

test("cursor-pointer on a plain element is reported", () => {
  const src = `<span className="inline-flex cursor-pointer gap-1">Hi</span>`;
  const problems = findCursorProblems(src);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /cursor-pointer on a <span>/);
});

test("keyboard / context-menu delegation and other cursor classes are not clicks", () => {
  const src = `
<div onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>x</div>
<span className="cursor-grab active:cursor-grabbing">⋮</span>
<div className="hover:cursor-pointer-ish">y</div>`;
  assert.deepEqual(findCursorProblems(src), []);
});

test("nested braces and arrows inside attributes do not end the tag early", () => {
  const src = `<li className={cn({ a: x > 1 })} data-x={\`\${y}\`} onClick={(e) => { if (e) go({ id }); }}>z</li>`;
  const problems = findCursorProblems(src);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /<li>/);
});
