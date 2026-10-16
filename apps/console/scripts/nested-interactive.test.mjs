#!/usr/bin/env node
/*
 * Backlog 3.9: the nested-interactive gate (scripts/nested-interactive.mjs) flags a control
 * inside a button / link and leaves valid compositions alone.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { nestedInteractive } from "./nested-interactive.mjs";

const scan = (jsx) => nestedInteractive(`export const X = () => (${jsx});`);

test("a Button inside a Link is flagged with its line", () => {
  const hits = scan(`<Link href="/x"><Button size="sm">Go</Button></Link>`);
  assert.deepEqual(hits, [{ line: 1, outer: "Link", inner: "Button" }]);
});

test("a checkbox, a menu button or a link inside a native button is flagged", () => {
  assert.equal(scan(`<button type="button"><Checkbox /></button>`).length, 1);
  assert.equal(scan(`<button type="button"><DisplayId publicId="x" /></button>`).length, 1);
  assert.equal(scan(`<button type="button"><span><a href="/x">x</a></span></button>`).length, 1);
  assert.equal(scan(`<a href="/x"><input /></a>`).length, 1);
});

test("a control reached through a render callback is still inside its parent", () => {
  assert.equal(
    scan(`<button type="button">{rows.map((r) => <Button key={r}>{r}</Button>)}</button>`).length,
    1,
  );
});

test("siblings, one control per element and menu triggers are fine", () => {
  assert.deepEqual(scan(`<div><Button>One</Button><Link href="/x">Two</Link></div>`), []);
  assert.deepEqual(scan(`<Dropdown><Button aria-label="More" /></Dropdown>`), []);
  assert.deepEqual(scan(`<a className="button button--secondary" href="/x">Contact</a>`), []);
  assert.deepEqual(scan(`<Checkbox><Checkbox.Control /></Checkbox>`), []);
  assert.deepEqual(scan(`<Tooltip><Button>Hint</Button></Tooltip>`), []);
});

test("the console sources have no nested interactive controls", () => {
  const root = join(fileURLToPath(new URL("..", import.meta.url)), "src");
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".tsx"))
        for (const h of nestedInteractive(readFileSync(path, "utf8"), path))
          offenders.push(
            `${path.slice(root.length + 1)}:${h.line} <${h.inner}> inside <${h.outer}>`,
          );
    }
  };
  walk(root);
  assert.deepEqual(offenders, []);
});
