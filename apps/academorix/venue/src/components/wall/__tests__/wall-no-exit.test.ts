import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * The wall runs unattended on a held device, signed in as a staff account. It must have no way into the console of
 * its own: no Back link, no Escape handler, no navigation call. Leaving is the browser's, by a person at the device.
 * (A source pin: the wall's view needs the whole app to render.)
 */
const source = readFileSync(new URL("../venue-wall-view.tsx", import.meta.url), "utf8");
const code = source
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .filter((line) => !line.trim().startsWith("//"))
  .join("\n");

test("the wall has no Escape handler and no navigation of its own", () => {
  assert.doesNotMatch(code, /Escape/);
  assert.doesNotMatch(code, /keydown/);
  assert.doesNotMatch(code, /useNavigate|navigate\(/);
});

test("the wall has no link out (no Back to Venue, no href)", () => {
  assert.doesNotMatch(code, /<Link\b|<a\s|href=/);
  assert.doesNotMatch(code, /venueWall\.back/);
});

test("the wall keeps what the browser test expects", () => {
  for (const id of ["venue-wall", "no-3d", "updated-at"])
    assert.match(code, new RegExp(`data-testid="${id}"`));
});
