/**
 * Guard for the What's new release history (`lib/marketing/content/library/changelog`, ACA-2348):
 *
 * - English, Arabic and Russian carry the same releases in the same order, with the same date,
 *   version, kind and number of points, and the Arabic and Russian text is written in their script;
 * - versions are calendar versions of the release's date (`YYYY.MM.DD`, `YYYY.MM.DD.n`), unique,
 *   newest first, and the library sort keeps a later release of the same day above an earlier one;
 * - nothing internal is published: no ticket numbers, team or branch names, internal tools or
 *   servers, the pilot customer, or "Coming" wording;
 * - every release has its area pill and picture on the `/resources` kit, the pill is translated,
 *   and the kit names no release that does not exist.
 *
 * Reads the local snapshot (what the seed imports into Sanity, and what the RSS feed lists).
 * Run: `node scripts/run-node-tests.mjs scripts/__tests__/changelog.test.mjs`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const { CHANGELOG } = await import(`${C}/library/changelog/index.ts`);
const { VERSION_FORMAT, newestFirst } = await import(`${C}/library/changelog/change.constant.ts`);
const { LOCAL_LIBRARY } = await import(`${C}/library/index.ts`);
const { sortLibrary } = await import(`${C}/collections.constant.ts`);
const { DOCS } = await import(`${C}/docs/land/library.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const LOCALES = ["en", "ar", "ru"];
const kit = DOCS.find((d) => d._id === "page.resources")?.sections.find(
  (s) => s._type === "libraryKit",
);

/** All the words of a release in one language: title, summary and every point. */
const textOf = (doc) =>
  [doc.title, doc.summary, ...doc.body.map((b) => b.children.map((c) => c.text).join(""))].join(
    "\n",
  );
const points = (doc) => doc.body.filter((b) => b.listItem === "bullet");

/**
 * Words a public release note never carries. Product words that look internal stay allowed
 * ("branch" is an academy's branch, "region" a billing region, "Beta" the website's label).
 */
const BANNED = [
  [/\b[A-Z]{2,6}-\d+\b/, "a ticket or issue number"],
  [/\b(?:row|spec|ADR|backlog|PR)\s*#?\d/i, "a plan, spec or pull request reference"],
  [/\blanes?\b|\brelease train\b|\bsquad\b|\bagents?\b|\bsubagent/i, "a team, lane or agent name"],
  [/\b(?:git|commits?|merged?|feature flags?|staging|pilot)\b/i, "internals"],
  [
    /\b(?:Encore|MikroORM|Postgres|RLS|Redis|Terraform|Kubernetes|AWS|Cloudflare|Cloud Run|Sanity|Fumadocs|Expo|Sentry|GlitchTip|Chatwoot|Twenty|Didit|Bedrock|Claude|Anthropic|OpenAI|GLM|Linear|Yjs)\b/,
    "an internal tool or unlisted vendor",
  ],
  [
    /\b(?:(?:micro)?services?|databases?|servers?|endpoints?|deploy(?:ed|ment)?)\b/i,
    "how it is built",
  ],
  [/\b(?:me|us|eu)-(?:central|east|west|south|north)-\d\b/, "a server region"],
  [/\bOryx\b/i, "the pilot customer"],
  [/\bcoming\b|\bsoon\b|قريبا|قريباً|скоро/i, "a promise instead of a release"],
  [/TODO|TBD|FIXME|lorem/i, "a placeholder"],
];

test("the snapshot is the changelog, newest first, in every language", () => {
  assert.ok(CHANGELOG.length >= 29, `only ${CHANGELOG.length} releases`);
  for (const l of LOCALES) {
    assert.deepEqual(
      LOCAL_LIBRARY.changelogEntry[l].map((d) => d._id),
      CHANGELOG.map((e) => e[l]._id),
      `${l}: the library snapshot is not the changelog`,
    );
  }
  const en = CHANGELOG.map((e) => e.en);
  assert.deepEqual(
    en.map((d) => d.slug),
    [...en].sort(newestFirst).map((d) => d.slug),
    "releases are not newest first",
  );
});

test("versions are calendar versions of the release's date, each used once", () => {
  const seen = new Set();
  for (const { en } of CHANGELOG) {
    const m = VERSION_FORMAT.exec(en.version);
    assert.ok(m, `${en.slug}: "${en.version}" is not YYYY.MM.DD or YYYY.MM.DD.n`);
    assert.equal(`${m[1]}-${m[2]}-${m[3]}`, en.date, `${en.slug}: version and date differ`);
    assert.ok(!Number.isNaN(Date.parse(`${en.date}T00:00:00Z`)), `${en.slug}: bad date`);
    // `YYYY.MM.DD` and `YYYY.MM.DD.0` would be the same release of the day.
    const key = `${en.date}#${Number(m[4] ?? 0)}`;
    assert.ok(!seen.has(key), `${en.slug}: a second release ${en.version} on ${en.date}`);
    seen.add(key);
    assert.ok(["new", "improved", "fixed"].includes(en.type), `${en.slug}: kind ${en.type}`);
  }
  const slugs = CHANGELOG.map((e) => e.en.slug);
  assert.equal(new Set(slugs).size, slugs.length, "a slug is used twice (the RSS guid repeats)");
});

test("the library sort keeps same-day releases in version order, whatever the dataset order", () => {
  const day = CHANGELOG.map((e) => e.en).filter((d) => d.date === "2026-09-29");
  assert.ok(day.length > 2, "the test needs a day with several releases");
  const shuffled = [...day].reverse();
  assert.deepEqual(
    sortLibrary(shuffled).map((d) => d.version),
    day.map((d) => d.version),
  );
  const ten = { ...day[0], version: "2026.09.29.10" };
  const nine = { ...day[0], version: "2026.09.29.9" };
  assert.deepEqual(
    sortLibrary([nine, ten]).map((d) => d.version),
    ["2026.09.29.10", "2026.09.29.9"],
  );
});

test("Arabic and Russian carry the same release, written in their own script", () => {
  for (const e of CHANGELOG) {
    const slug = e.en.slug;
    for (const l of ["ar", "ru"]) {
      const d = e[l];
      for (const k of ["slug", "date", "version", "type"]) {
        assert.equal(d[k], e.en[k], `${slug} (${l}): ${k} differs from English`);
      }
      assert.equal(
        points(d).length,
        points(e.en).length,
        `${slug} (${l}): ${points(d).length} points, English has ${points(e.en).length}`,
      );
      assert.equal(d.body.length, points(d).length, `${slug} (${l}): every line is a point`);
      const script = l === "ar" ? /[؀-ۿ]/ : /[Ѐ-ӿ]/;
      for (const [field, text] of [
        ["title", d.title],
        ["summary", d.summary],
        ...points(d).map((b, i) => [`point ${i + 1}`, b.children.map((c) => c.text).join("")]),
      ]) {
        // A title that is only a product name and a number ("Academorix 1.0") stays as it is.
        if (field === "title" && !/[a-z]{3}/.test(text.replace(/Academorix/g, ""))) continue;
        assert.match(text, script, `${slug} (${l}): ${field} is not translated: "${text}"`);
      }
    }
  }
});

test("no release note publishes anything internal", () => {
  for (const e of CHANGELOG) {
    for (const l of LOCALES) {
      const text = textOf(e[l]);
      for (const [re, what] of BANNED) {
        const hit = re.exec(text);
        assert.equal(hit, null, `${e.en.slug} (${l}) names ${what}: "${hit?.[0]}"`);
      }
    }
  }
});

test("every release has its area pill and picture, translated, and the kit has no stray rows", () => {
  assert.ok(kit, "the /resources page has no libraryKit");
  const slugs = new Set(CHANGELOG.map((e) => e.en.slug));
  const rows = new Map(kit.releases.map((r) => [r.slug, r]));
  assert.equal(rows.size, kit.releases.length, "a release has two kit rows");
  const stray = [...rows.keys()].filter((s) => !slugs.has(s));
  assert.deepEqual(stray, [], `kit rows for releases that do not exist: ${stray.join(", ")}`);
  for (const slug of slugs) {
    const row = rows.get(slug);
    assert.ok(row?.area, `${slug}: no area pill`);
    assert.ok(row.shot || row.art, `${slug}: no picture (a shot or an illustration)`);
    assert.ok(AR.strings[row.area], `${slug}: the area "${row.area}" has no Arabic`);
    assert.ok(RU.strings[row.area], `${slug}: the area "${row.area}" has no Russian`);
  }
});

test("the RSS feed reads the same changelog collection as the page", () => {
  const rss = readFileSync(
    new URL("../../src/components/land/sections/library/rss.ts", import.meta.url),
    "utf8",
  );
  assert.match(rss, /loadCollection\("changelog", locale\)/);
  assert.match(rss, /<guid isPermaLink="false">\$\{esc\(`\$\{d\.slug\}@\$\{d\.version\}`\)\}/);
});
