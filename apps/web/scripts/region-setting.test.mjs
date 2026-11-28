/**
 * Guardrail (ACA-2327, CTO decision 26 Nov): where a visitor's data is stored comes from one region
 * setting (`lib/marketing/regions/storage.ts`), so the flag and the words change in every place
 * together.
 *
 * What this test holds:
 *   1. Routing: an applicant's data goes to the live region of their country, else the first live
 *      region; a region coming soon or planned is never chosen, whatever the country.
 *   2. The words: `{{storedIn}}` reads the live region's hosting words without the cloud region code,
 *      in English, Arabic and Russian, and the English everywhere else; the flag is the hosting
 *      country's.
 *   3. The notes: the founding form, the founding benefit and the demo request form say where data is
 *      stored only through the token (never a typed place), and no note names a region that is not
 *      live (UAE, Saudi Arabia, the EU, Bahrain) as where data is stored.
 *   4. The legal text: the privacy notice and the DPA (owner-approved v1.0, not rewritten here) and
 *      the DPA's sub-processor list state the same provider and place as the setting; when the setting
 *      moves, this fails until a new legal version says the same.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const M = "../lib/marketing";
const { STORED_IN_TOKEN, storageFlag, storagePlace, storageRegion } = await import(
  `${M}/regions/storage.ts`
);
const { resolveRolloutText, rolloutTokensIn } = await import(`${M}/regions/rollout.ts`);
const { defaultDataRegion, liveDataRegions } = await import(`${M}/residency.ts`);
const { LOCAL_DOCS } = await import(`${M}/content/local.ts`);
const { AR } = await import(`${M}/content/ar/index.ts`);
const { RU } = await import(`${M}/content/ru/index.ts`);
const { LEGAL_V1 } = await import(`${M}/content/docs/legal-v1.generated.ts`);

/* ------------------------------------------------------------------------------- 1. routing */

/** A registry with a second live region, to show the routing the day one opens. */
const live = defaultDataRegion();
const FAKE = [
  live,
  {
    ...live,
    id: "ksa",
    country: "SA",
    status: "live",
    default: false,
    hosting: {
      country: "SA",
      name: { en: "AWS in Riyadh, Saudi Arabia (x-1)", ar: "AWS في الرياض", ru: "AWS в Эр-Рияде" },
      note: live.hosting.note,
    },
  },
  { ...live, id: "bhr", country: "BH", status: "planned", default: false, hosting: null },
];

test("today every applicant's data goes to the one live region, whatever their country", () => {
  assert.deepEqual(
    liveDataRegions().map((r) => r.id),
    [live.id],
  );
  for (const country of [undefined, null, "", "AE", "ae", "SA", "QA", "GB", "BH"])
    assert.equal(storageRegion(country).id, live.id, String(country));
});

test("with two live regions, the applicant's country picks one; no match falls back to the first", () => {
  assert.equal(storageRegion("SA", FAKE).id, "ksa");
  assert.equal(storageRegion(" sa ", FAKE).id, "ksa");
  assert.equal(storageRegion("AE", FAKE).id, live.id);
  assert.equal(storageRegion("GB", FAKE).id, live.id, "no match: the first live region");
  assert.equal(storageRegion(undefined, FAKE).id, live.id);
  assert.equal(storageRegion("BH", FAKE).id, live.id, "a planned region is never chosen");
  assert.equal(storagePlace("en", "SA", FAKE).place, "AWS in Riyadh, Saudi Arabia");
  assert.equal(storagePlace("en", "SA", FAKE).flag, "SA");
});

/* -------------------------------------------------------------------------------- 2. words */

test("the place reads the live region's hosting words without the cloud region code", () => {
  assert.equal(live.hosting.country, "QA");
  assert.equal(storageFlag(), "QA");
  assert.equal(storagePlace("en").place, "Google Cloud in Doha, Qatar");
  assert.equal(storagePlace("ar").place, "Google Cloud في الدوحة، قطر");
  assert.equal(storagePlace("ru").place, "Google Cloud в Дохе, Катар");
  assert.equal(
    storagePlace("fr").place,
    "Google Cloud in Doha, Qatar",
    "other languages read English",
  );
});

test("{{storedIn}} resolves in a sentence, beside the rollout's dates", () => {
  assert.equal(STORED_IN_TOKEN, "{{storedIn}}");
  assert.deepEqual(rolloutTokensIn("Kept on {{storedIn}}, moving {{opensOn:uae}}."), [
    "{{storedIn}}",
    "{{opensOn:uae}}",
  ]);
  assert.equal(
    resolveRolloutText("Kept on {{storedIn}}, moving {{opensOn:uae}}.", "en", null),
    "Kept on Google Cloud in Doha, Qatar, moving on a date to be announced.",
  );
  assert.equal(
    resolveRolloutText("على {{storedIn}}.", "ar", null),
    "على Google Cloud في الدوحة، قطر.",
  );
});

/* -------------------------------------------------------------------------------- 3. notes */

/** Every string of a document with its path. */
function strings(node, path = "", out = []) {
  if (typeof node === "string") out.push([path, node]);
  else if (Array.isArray(node)) node.forEach((n, i) => strings(n, `${path}[${i}]`, out));
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node)) strings(v, path ? `${path}.${k}` : k, out);
  return out;
}

const docsOf = (slug) =>
  Object.values(LOCAL_DOCS)
    .flat()
    .filter((d) => d && (d.slug === slug || d._id === `page.${slug}`));

/** The notes that say where a form's or an academy's data is stored, by page and field. */
const NOTES = [
  ["founding", /privacyNote$/],
  ["founding", /items\[\d+\]\.body$/, /records, files and backups/],
  ["demo", /booking\.privacy$/],
  ["demo", /\.a$/, /arrange your demo/],
];

test("the form and founding notes say where data is stored only through the setting's token", () => {
  let seen = 0;
  for (const [slug, field, words] of NOTES) {
    const docs = docsOf(slug);
    assert.ok(docs.length, `no ${slug} document`);
    const hits = docs
      .flatMap((d) => strings(d))
      .filter(([p, s]) => field.test(p) && (!words || words.test(s)));
    assert.ok(hits.length, `${slug}: no note at ${field}`);
    for (const [path, text] of hits) {
      seen++;
      assert.ok(text.includes(STORED_IN_TOKEN), `${slug} ${path} types its place: ${text}`);
      assert.doesNotMatch(text, /Google Cloud|Doha|Qatar|Amazon|AWS/, `${slug} ${path}`);
    }
  }
  assert.ok(seen >= 4, `only ${seen} notes checked`);
});

test("no form note names a region that is not live as where data is stored", () => {
  const notLive = /\b(UAE|United Arab Emirates|Saudi|KSA|Bahrain|EU|European Union)\b/;
  for (const [slug, field] of NOTES)
    for (const d of docsOf(slug))
      for (const [path, text] of strings(d))
        if (field.test(path) && /store|stored|hosted|kept/i.test(text))
          assert.doesNotMatch(text.replace(/\{\{[^}]+\}\}/g, ""), notLive, `${slug} ${path}`);
});

test("the Arabic and Russian notes keep the token and resolve to the setting's words", () => {
  for (const [dict, locale] of [
    [AR, "ar"],
    [RU, "ru"],
  ]) {
    const notes = Object.entries(dict.strings).filter(([k]) => k.includes(STORED_IN_TOKEN));
    assert.ok(notes.length >= 4, `${locale}: only ${notes.length} notes carry the token`);
    for (const [key, value] of notes) {
      assert.ok(value.includes(STORED_IN_TOKEN), `${locale}: ${key.slice(0, 60)} lost the token`);
      assert.doesNotMatch(value, /Google Cloud|Дох|الدوحة/, `${locale}: ${key.slice(0, 60)}`);
      assert.ok(resolveRolloutText(value, locale, null).includes(storagePlace(locale).place));
    }
  }
});

/* ----------------------------------------------------------------------------- 4. legal text */

const legalText = (doc) =>
  [
    doc.summary,
    ...doc.shortVersion.bullets,
    ...doc.clauses.flatMap((c) => c.blocks.flatMap((b) => [...b.paragraphs, ...(b.bullets ?? [])])),
  ].join("\n");

test("the privacy notice, the DPA and its sub-processor list say what the setting says", () => {
  const { place } = storagePlace("en");
  const code = live.hosting.name.en.match(/\(([^()]+)\)\s*$/)?.[1];
  assert.ok(code, "the hosting words carry a cloud region code");
  for (const key of ["privacy", "dpa"]) {
    const text = legalText(LEGAL_V1[key]);
    assert.ok(text.includes(`hosted on ${place}`), `${key} does not say "hosted on ${place}"`);
    assert.ok(text.includes(code), `${key} does not name ${code}`);
  }
  // The DPA's sub-processor list names the hosting provider in the setting's place.
  const [provider, where] = place.split(/ in (.+)/);
  const dpa = legalText(LEGAL_V1.dpa);
  assert.ok(
    dpa.split("\n").some((l) => l.startsWith(provider) && l.includes(where) && l.includes(code)),
    `the DPA's sub-processor list has no ${provider} line in ${where} (${code})`,
  );
});

test("every notes' source reads the flag from the setting, never a typed country", () => {
  for (const file of [
    "components/land/shell/footer.tsx",
    "components/land/sections/founding/benefits.tsx",
    "components/land/sections/founding/apply.tsx",
    "components/land/sections/demo/booking.tsx",
  ])
    assert.match(readFileSync(join(WEB, file), "utf8"), /storageFlag\(\)/, file);
});
