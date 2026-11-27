// node --test ci/scripts/check-site-words-seed.test.mjs  (also in pnpm ci:scripts:test)
import assert from "node:assert/strict";
import { test } from "node:test";

import { checkReader, checkSeed, checkSeedText, SEED_PATH } from "./check-site-words-seed.mjs";

const phrase = (key, extra = {}) => ({
  key,
  en: "Back",
  ar: "رجوع",
  ru: "Назад",
  where: ["x"],
  limit: 40,
  ...extra,
});
const STORE = "services/comms/marketing/site-words-store.ts";

test("a list of whole phrases passes and is counted", () => {
  const r = checkSeedText(JSON.stringify([phrase("a"), phrase("b")]));
  assert.deepEqual(r, { phrases: 2, problems: [] });
});

test("the { words } shape, plural groups and a later language joining a key pass", () => {
  const r = checkSeedText(
    JSON.stringify({
      words: [
        phrase("a", { en: { one: "1 day", other: "{n} days" } }),
        { key: "a.join", de: "Zurück" },
      ],
    }),
  );
  assert.deepEqual(r, { phrases: 1, problems: [] });
});

test("broken JSON, an empty seed, a repeated key and a missing language fail", () => {
  assert.match(checkSeedText("{").problems[0], /is not JSON/);
  assert.match(checkSeedText("[]").problems[0], /no phrase with English text/);
  assert.match(checkSeedText('{"x":1}').problems[0], /neither a list/);
  const r = checkSeedText(
    JSON.stringify([phrase("a"), phrase("a"), phrase("b", { ru: "" }), { en: "x" }]),
  );
  assert.deepEqual(r.problems, ['"a" appears twice', '"b" has no ru text', "entry 3 has no key"]);
});

test("a static import that resolves to the seed is carried; comments are ignored", () => {
  const src = [
    "// reads ./seed/site-words.json once",
    " * the seed file (site-words.json) lists",
    'import SEED from "./seed/site-words.json";',
    'import { default as S2 } from "./seed/site-words.json" with { type: "json" };',
    "import {",
    "  x,",
    '} from "./seed/site-words.json";',
  ].join("\n");
  assert.deepEqual(checkReader(STORE, src), { imports: 3, problems: [] });
});

test("a run-time read by path or a static import of another file fails", () => {
  const src = [
    'const raw = readFileSync(join(__dirname, "seed/site-words.json"), "utf8");',
    'import OTHER from "../seed/site-words.json";',
  ].join("\n");
  const r = checkReader(STORE, src);
  assert.equal(r.imports, 0);
  assert.match(r.problems[0], /:1 reads the seed at run time/);
  assert.match(r.problems[1], /:2 imports \.\.\/seed\/site-words\.json, which is not/);
});

test("the whole check: an untracked seed fails, a good one with a reader passes", () => {
  assert.deepEqual(checkSeed({ seedText: null, readers: [] }).problems, [
    `${SEED_PATH} is not tracked`,
  ]);
  const ok = checkSeed({
    seedText: JSON.stringify([phrase("a")]),
    readers: [{ file: STORE, text: 'import SEED from "./seed/site-words.json";' }],
  });
  assert.deepEqual(ok, { phrases: 1, imports: 1, readers: 1, problems: [] });
});
