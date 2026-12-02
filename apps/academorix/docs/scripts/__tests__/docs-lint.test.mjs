// `pnpm --filter @academorix/docs test`: docs:lint, the Help Centre style check (ACA-2685;
// apps/academorix/docs/src/internal/standards/docs.md).
//   - each rule of the style guide a script can see is found, with its line, and clean prose passes
//   - bold is checked against the page language's catalogue, word for word, menu paths step by step
//   - a shot id missing from lib/shots.catalogue.json and a frontmatter v2 problem are findings
//   - the baseline holds the older articles' debt: a new finding fails, a fixed one can come down
//   - every article today is within the committed baseline (what `pnpm academorix check docs-lint` enforces)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  articleRef,
  castNames,
  compareBaseline,
  countByRule,
  isCatalogueLabel,
  lintArticle,
  loadCatalogue,
  proseUnits,
  registrySportNames,
  sentences,
  wordCount,
} from "../../src/functions/style-lint.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");
const words = JSON.parse(readFileSync(join(app, "src", "functions", "style-words.json"), "utf8"));
const shots = JSON.parse(
  readFileSync(join(app, "src", "constants", "shots.catalogue.json"), "utf8"),
);
const baseline = JSON.parse(
  readFileSync(join(app, "src", "functions", "style-lint.baseline.json"), "utf8"),
);

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const catalogues = new Map();
const ctxFor = (lang) => {
  if (!catalogues.has(lang)) catalogues.set(lang, new Set(loadCatalogue(root, lang).values()));
  return {
    words,
    sportNames: registrySportNames(root),
    castNames: castNames(root),
    labels: catalogues.get(lang),
    shotIds: new Set(Object.keys(shots)),
  };
};

// A real page's frontmatter, so the v2 check passes and only the body is under test.
const host = "academorix/people/athletes.mdx";
const hostSource = readFileSync(join(content, host), "utf8");
const frontmatter = hostSource.slice(0, hostSource.indexOf("\n---", 4) + 5);

/** Lint a body under the host page's frontmatter (English unless the file says otherwise). */
function lint(body, file = host) {
  const source = `${frontmatter}\n${body}\n`;
  const article = articleRef(content, file, source);
  return lintArticle(article, ctxFor(article.lang));
}
const rules = (findings) => findings.map((f) => f.rule);

test("clean prose under a valid frontmatter has no finding", () => {
  const findings = lint(
    [
      "Add an athlete from the register. Your academy may use other words.",
      "",
      "## Add an athlete",
      "",
      "1. Open **Athletes**.",
      "2. Fill in the form and save it.",
    ].join("\n"),
  );
  assert.deepEqual(findings, []);
});

test("the word lists come from the code: the sport registry and the cast", () => {
  const sports = registrySportNames(root);
  assert.ok(sports.includes("Football"), "sports.ts names Football");
  assert.ok(!sports.includes("Generic"), "the generic fallback is no sport");
  assert.ok(castNames(root).length > 0, "the cast pictures give first names");
});

test("a sentence over 25 words is found on its line, with a quote", () => {
  const long = `${Array.from({ length: 26 }, (_, i) => `word${i}`).join(" ")}.`;
  const findings = lint(`Short line.\n\n${long}`);
  const f = findings.find((x) => x.rule === "sentence-length");
  assert.ok(f, "found");
  assert.match(f.message, /26 words \(at most 25\)/);
  assert.equal(f.line, frontmatter.split("\n").length + 3);
});

test("a page whose sentences average over 18 words is found once", () => {
  const s = `${Array.from({ length: 20 }, (_, i) => `w${i}`).join(" ")}.`;
  const findings = lint(Array.from({ length: 5 }, () => s).join(" "));
  assert.deepEqual(
    rules(findings).filter((r) => r === "average-length"),
    ["average-length"],
  );
});

test("em dashes, exclamation marks and emoji are punctuation findings", () => {
  const findings = lint("Save it — then close.\n\nDone!\n\nAll set 🎉.");
  assert.deepEqual(rules(findings), ["punctuation", "punctuation", "punctuation"]);
});

test("banned words, internal names and sample or real names are found", () => {
  const found = rules(
    lint("Simply save it. Each tenant has a page. Oryx and Elite Sports Academy use it."),
  );
  assert.ok(found.includes("banned-word"));
  assert.ok(found.includes("internal-name"));
  assert.equal(found.filter((r) => r === "name").length, 2);
});

test("a sport word is found, except on a page about sports", () => {
  assert.ok(rules(lint("Book a pitch for Football.")).includes("sport-word"));
  const sportPage = "academorix/set-up/sports-and-terminology.mdx";
  const article = articleRef(content, sportPage, `${frontmatter}\nBook a pitch for Football.\n`);
  assert.ok(!rules(lintArticle(article, ctxFor("en"))).includes("sport-word"));
});

test("Arabic sport words match inside a joined word; Russian ones by their stem", () => {
  assert.ok(
    rules(lint("يمكنك حجز ملعب لكرة القدم.", "academorix/people/athletes.ar.mdx")).includes(
      "sport-word",
    ),
  );
  assert.ok(
    rules(
      lint("Запишитесь на футбольную тренировку.", "academorix/people/athletes.ru.mdx"),
    ).includes("sport-word"),
  );
});

test("a page using the default terms needs the terminology line", () => {
  const found = lint("Each team has a coach.");
  assert.deepEqual(rules(found), ["terminology-line"]);
  assert.match(found[0].message, /"team"/);
  assert.deepEqual(lint("Each team has a coach. Your academy may use other words."), []);
});

test("bold is an interface label of the page's language, word for word", () => {
  const labels = new Set(["Settings", "Security", "Save…"]);
  assert.ok(isCatalogueLabel("Settings", labels));
  assert.ok(isCatalogueLabel("Settings → Security", labels), "a menu path, step by step");
  assert.ok(isCatalogueLabel("Save", labels), "a trailing ellipsis aside");
  assert.ok(!isCatalogueLabel("Settings → Billing", labels));
  assert.ok(!isCatalogueLabel("settings", labels), "word for word, case too");
  const latin = new Set(["Academorix Pay", "فتح Academorix Pay"]);
  assert.ok(isCatalogueLabel("أكاديموريكس Pay", latin), "the Arabic product name is the Latin one");
  assert.ok(isCatalogueLabel("فتح أكاديموريكس Pay", latin));
  assert.ok(!isCatalogueLabel("أكاديموريكس Billing", latin));
  const found = lint("Choose **this is not a label anywhere** to go on.");
  assert.deepEqual(rules(found), ["bold-label"]);
  assert.match(found[0].message, /en catalogue/);
});

test("bold in a heading is not a label check, and code or links read as prose", () => {
  const units = proseUnits(
    `${frontmatter}\n## **Heading**\n\nOpen \`/x\` and [the page](/a/b/c).\n`,
  );
  assert.deepEqual(
    units.map((u) => [u.text, u.heading]),
    [
      ["**Heading**", true],
      ["Open x and the page.", false],
    ],
  );
});

test("a shot id missing from the screenshot catalogue is found", () => {
  const found = lint('<Screenshot id="no-such-shot" />\n\nYour academy may use other words.');
  assert.ok(rules(found).includes("shot"));
  assert.ok(!rules(lint('<Screenshot id="console-structure" />')).includes("shot"));
});

test("frontmatter v2 problems are findings, naming the field", () => {
  const source = hostSource.replace(/^permission: .*$/m, "");
  const found = lintArticle(articleRef(content, host, source), ctxFor("en"));
  const f = found.filter((x) => x.rule === "frontmatter");
  assert.ok(f.length > 0);
  assert.ok(f.some((x) => /permission/.test(x.message)));
  const none = lintArticle(articleRef(content, host, "No frontmatter."), ctxFor("en"));
  assert.ok(none.some((x) => x.rule === "frontmatter" && /no frontmatter/.test(x.message)));
});

test("sentences and words are counted as a reader counts them", () => {
  assert.deepEqual(sentences("One. Two? Three! أربعة؟ Five"), [
    "One.",
    "Two?",
    "Three!",
    "أربعة؟",
    "Five",
  ]);
  assert.equal(wordCount("Pay AED 1,250.00 now, can't wait"), 6);
});

test("the baseline: a new finding fails, a fixed one can come down", () => {
  const counts = {
    "a.mdx": { "bold-label": 3, "sentence-length": 1 },
    "b.mdx": { punctuation: 1 },
  };
  const base = { "a.mdx": { "bold-label": 3, "sentence-length": 2 } };
  const { over, under } = compareBaseline(counts, base);
  assert.deepEqual(over, [{ file: "b.mdx", rule: "punctuation", count: 1, allowed: 0 }]);
  assert.deepEqual(under, [{ file: "a.mdx", rule: "sentence-length", count: 1, allowed: 2 }]);
  assert.deepEqual(countByRule([{ rule: "shot", line: 1, message: "" }]), { shot: 1 });
});

test("every article today is within the committed baseline", () => {
  const counts = {};
  for (const file of files(content).filter((f) => f.endsWith(".mdx"))) {
    const article = articleRef(content, file, readFileSync(join(content, file), "utf8"));
    const found = lintArticle(article, ctxFor(article.lang));
    if (found.length) counts[file] = countByRule(found);
  }
  const { over } = compareBaseline(counts, baseline.files);
  assert.deepEqual(
    over,
    [],
    "fix the page (apps/academorix/docs/src/internal/standards/docs.md); the baseline only comes down",
  );
});

test("the script exits 0 on today's articles and 1 on a new finding", () => {
  const ok = spawnSync(process.execPath, [join(app, "scripts", "docs-lint.mjs")], {
    cwd: app,
    encoding: "utf8",
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /none new/);
  const refused = spawnSync(
    process.execPath,
    [join(app, "scripts", "docs-lint.mjs"), "--write-baseline", join(content, host)],
    { cwd: app, encoding: "utf8" },
  );
  assert.equal(refused.status, 1, "the baseline is never rewritten from a few files");
});
