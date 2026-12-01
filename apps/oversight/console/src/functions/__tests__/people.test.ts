import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";

import {
  DRAWN_CHARACTER_COUNT,
  DRAWN_CHARACTER_KEYS,
  characterIndex,
  personSeed,
} from "../../../../../../packages/oversight/api/src/core/people.ts";
import { characterFile } from "../people.function.ts";

const folder = new URL("../../../public/people/", import.meta.url);

test("every drawn character the package names is a file of the app's people folder", () => {
  const files = readdirSync(folder);
  assert.equal(DRAWN_CHARACTER_COUNT, DRAWN_CHARACTER_KEYS.length);
  for (const key of DRAWN_CHARACTER_KEYS)
    assert.ok(files.includes(characterFile(key).slice("/people/".length)), key);
  // No drawn file is left out of the set: a face nobody can be given is not shipped.
  const drawnFiles = files.filter((f) => f.startsWith("drawn-"));
  assert.equal(drawnFiles.length, DRAWN_CHARACTER_KEYS.length);
});

test("a seed always gives the same character, and a name always gives the same seed", () => {
  assert.equal(characterIndex("per_mona_habib"), characterIndex("per_mona_habib"));
  assert.equal(personSeed("Mona Habib"), "per_mona_habib");
  assert.equal(personSeed("Mona Habib", 2), "per_mona_habib~2");
  for (const seed of ["a", "per_x", "per_y~7", "ofc_head"]) {
    const i = characterIndex(seed);
    assert.ok(Number.isInteger(i) && i >= 0 && i < DRAWN_CHARACTER_COUNT);
  }
});

test("the seeds of a list of people reach the whole set of characters", () => {
  const seen = new Set<number>();
  for (let n = 0; n < 400; n++) seen.add(characterIndex(personSeed(`Person ${n}`)));
  assert.equal(seen.size, DRAWN_CHARACTER_COUNT);
});
