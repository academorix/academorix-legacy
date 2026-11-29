#!/usr/bin/env node
/* Row 20.1: a HeroUI Checkbox / Switch / Radio is clickable only through X.Content. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { findToggleProblems } from "../check-toggles.mjs";

const imp = `import { Checkbox, Label, Radio, Switch } from "@heroui/react";\n`;

test("Control inside Content passes", () => {
  const src = `${imp}
<Switch isSelected={on} onChange={(v) => setOn(v)}>
  <Switch.Content className="items-start">
    <Switch.Control><Switch.Thumb /></Switch.Control>
    <Label>Offline</Label>
  </Switch.Content>
</Switch>`;
  assert.deepEqual(findToggleProblems(src), []);
});

test("Control beside Content is a dead click target", () => {
  const src = `${imp}
<Checkbox isSelected={a > b} onChange={setA}>
  <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
  <Checkbox.Content><Label>Cash</Label></Checkbox.Content>
</Checkbox>`;
  const problems = findToggleProblems(src);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].line, 4); // `imp` ends in a newline: import, blank, root, Control
  assert.match(problems[0].why, /Checkbox\.Control outside/);
});

test("a root with no Content is reported", () => {
  const src = `${imp}
<Radio className={({ isSelected }) => (isSelected ? "a" : "b")} value="x">
  Monthly
</Radio>`;
  const problems = findToggleProblems(src);
  assert.equal(problems.length, 1);
  assert.match(problems[0].why, /no Radio\.Content/);
});

test("RadioGroup and files without @heroui/react are ignored", () => {
  assert.deepEqual(
    findToggleProblems(
      `${imp}<RadioGroup value={v}><Radio value="a"><Radio.Content>A</Radio.Content></Radio></RadioGroup>`,
    ),
    [],
  );
  assert.deepEqual(findToggleProblems(`<Switch><Switch.Control /></Switch>`), []);
});

test("react-aria-components' own Radio is not a HeroUI toggle", () => {
  const src = `import { Button } from "@heroui/react";
import { Radio, RadioGroup } from "react-aria-components";
<Radio className="pill" value="month">Monthly</Radio>`;
  assert.deepEqual(findToggleProblems(src), []);
});
