/**
 * The legal republish's mapping, offline (no network, no token): `jiti scripts/__tests__/legal-republish.test.ts`
 * (part of `pnpm --filter @academorix/cms test`). It builds the 18 documents from the repo as
 * the command does (`../republish-legal-from-repo.ts`) and checks what they hold, the per-field
 * diff and the transaction the write would commit.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { createSchema } from "sanity";

import { toDictionary } from "../../../landing/src/constants/marketing/content/dictionaries.constant";
import { LOCAL_DOCS } from "../../../landing/src/constants/marketing/content/local.constant";
import { LEGAL_V1 } from "../../../landing/src/constants/marketing/content/docs/legal-v1.generated";
import type { Dictionary } from "../../../landing/src/constants/marketing/content/translate.constant";
// The company-name rule (ACA-2113), shared with the web app's guard; typed by its `.d.mts`.
import {
  COMPANY_NAME,
  documentViolations,
  legalTextStrings,
} from "../../../landing/scripts/company-name-rule.mjs";
import { schemaTypes } from "../../src/constants/schema-types";
import {
  REPUBLISH_IDS,
  buildTargets,
  diffFields,
  formatPlan,
  mutationsFor,
  planAll,
  targetProblems,
  type LiveDoc,
  type Target,
} from "../legal-republish";

const I18N = resolve(import.meta.dirname, "..", "..", "..", "landing", "public", "i18n");
const dictionary = (l: string): Dictionary => {
  const dict = toDictionary(JSON.parse(readFileSync(resolve(I18N, `${l}.json`), "utf8")));
  assert.ok(dict, `${l}.json is a dictionary`);
  return dict;
};

const { targets, errors } = buildTargets({
  schema: createSchema({ name: "republish-legal-test", types: schemaTypes }),
  docs: LOCAL_DOCS,
  dictionaries: { ar: dictionary("ar"), ru: dictionary("ru") },
});
const byId = new Map(targets.map((t) => [t._id, t]));
const get = (id: string): Target => {
  const t = byId.get(id);
  assert.ok(t, `${id} is built`);
  return t;
};
const text = (t: Target) => JSON.stringify(t.fields);
/** A value with every array item's `_key` dropped (keys hash the document id). */
const withoutKeys = (v: unknown): unknown =>
  JSON.parse(JSON.stringify(v, (k, x: unknown) => (k === "_key" ? undefined : x)));
const legalText = legalTextStrings();
/** The former company form, built from the name so this file never spells it (ACA-2113). */
const FORMER_NAME = COMPANY_NAME.replace(/LLC$/, ["FZ", "LLC"].join("-"));
const companyRule = (doc: unknown) => documentViolations(doc, legalText);
/** A deep copy of a target as the dataset would return it (system fields added). */
const liveOf = (t: Target, rev = "rev-1"): LiveDoc => ({
  _id: t._id,
  _type: t._type,
  _rev: rev,
  _createdAt: "2026-09-28T00:00:36Z",
  _updatedAt: "2026-10-23T11:31:09Z",
  ...structuredClone(t.fields),
});

test("builds the 18 documents (five legal documents and the /legal index, en/ar/ru) cleanly", () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(targets.map((t) => t._id).sort(), [...REPUBLISH_IDS].sort());
  assert.equal(REPUBLISH_IDS.length, 18);
  for (const t of targets) {
    assert.equal(t.fields.language, t.language, `${t._id}: language field`);
    assert.ok(!Object.keys(t.fields).some((k) => k.startsWith("_")), `${t._id}: no system field`);
  }
  assert.equal(get("page-legal-ru")._type, "page");
  assert.equal(get("legal-dpa-ar")._type, "legal");
  assert.deepEqual(targetProblems(targets, companyRule), []);
});

test("English terms, privacy and DPA are the v1.0 text, under the company's name", () => {
  for (const slug of ["terms", "privacy", "dpa"] as const) {
    const t = get(`legal-${slug}`);
    const s = text(t);
    assert.ok(s.includes(LEGAL_V1[slug].version), `${t._id}: the version line`);
    assert.ok(s.includes(LEGAL_V1[slug].clauses[0].heading), `${t._id}: the first clause`);
    assert.deepEqual(t.fields.translationFinal, ["ar"], `${t._id}: final in Arabic`);
  }
  assert.ok(text(get("legal-terms")).includes(COMPANY_NAME));
});

test("Arabic v1.0 is final and indexed; Russian v1.0 is the English text, pending and noindex", () => {
  const ar = get("legal-terms-ar");
  assert.equal(ar.fields.translationPending, false);
  assert.notEqual((ar.fields.seo as { noIndex?: boolean }).noIndex, true);
  assert.match(text(ar), /[؀-ۿ]{4}/u);
  assert.ok(!text(ar).includes(LEGAL_V1.terms.clauses[0].heading), "no English clause heading");

  const ru = get("legal-terms-ru");
  assert.equal(ru.fields.translationPending, true);
  assert.equal((ru.fields.seo as { noIndex?: boolean }).noIndex, true);
  assert.ok(text(ru).includes(LEGAL_V1.terms.version), "the English v1.0 version line");
  assert.deepEqual(
    withoutKeys(ru.fields.sections),
    withoutKeys(get("legal-terms").fields.sections),
  );
});

test("keys are deterministic: a second build writes the same documents, keys included", () => {
  const again = buildTargets({
    schema: createSchema({ name: "republish-legal-test-again", types: schemaTypes }),
    docs: LOCAL_DOCS,
    dictionaries: { ar: dictionary("ar"), ru: dictionary("ru") },
  });
  assert.deepEqual(again.targets, targets);
});

test("diff: nothing for an identical copy; the changed string by keyed path otherwise", () => {
  const t = get("legal-terms");
  assert.deepEqual(diffFields(liveOf(t), t), []);

  const live = liveOf(t);
  const hero = (live.sections as { _key: string; body?: string }[]).find((s) => s.body)!;
  const repoBody = hero.body;
  hero.body = `The agreement between ${FORMER_NAME} and the academies that use it.`;
  delete live.summary;
  const changes = diffFields(live, t);
  assert.deepEqual(changes.map((c) => c.path).sort(), [`sections[${hero._key}].body`, "summary"]);
  const body = changes.find((c) => c.path.endsWith(".body"))!;
  assert.ok(String(body.before).includes(FORMER_NAME));
  assert.equal(body.after, repoBody);
  const summary = changes.find((c) => c.path === "summary")!;
  assert.equal(summary.before, undefined);
  assert.equal(summary.after, t.fields.summary);

  const missing = diffFields(null, t);
  assert.deepEqual(missing.map((c) => c.path).sort(), Object.keys(t.fields).sort());
});

test("diff: a removed field, a removed array item and a reorder", () => {
  const t = get("legal-privacy");
  const live = liveOf(t);
  live.oldField = "stale";
  const blocks = (live.sections as { blocks?: { _key: string }[] }[]).find(
    (s) => s.blocks,
  )!.blocks!;
  blocks.push({ _key: "gone", _type: "proseBlock", paragraphs: ["old"] } as never);
  [blocks[0], blocks[1]] = [blocks[1], blocks[0]];
  const paths = diffFields(live, t).map((c) => c.path);
  assert.ok(paths.includes("oldField"));
  assert.ok(paths.some((p) => p.endsWith(".blocks[gone]")));
  assert.ok(paths.some((p) => p.endsWith(".blocks (order)")));
});

test("write: patch in place under the read revision, unset stale fields, discard a draft", () => {
  const same = get("legal-dpa");
  const changed = get("legal-cookies");
  const created = get("page-legal-ru");
  const live = [
    liveOf(same, "rev-same"),
    { ...liveOf(changed, "rev-cookies"), title: "Old title", oldField: "x" },
    { _id: "drafts.legal-cookies", _type: "legal", _rev: "d1", title: "draft" },
  ];
  const plans = planAll([same, changed, created], live);
  const mutations = mutationsFor(plans);
  assert.deepEqual(mutations, [
    {
      patch: {
        id: "legal-cookies",
        ifRevisionID: "rev-cookies",
        set: changed.fields,
        unset: ["oldField"],
      },
    },
    { delete: { id: "drafts.legal-cookies" } },
    { createIfNotExists: { _id: "page-legal-ru", _type: "page", ...created.fields } },
    { patch: { id: "page-legal-ru", set: created.fields } },
  ]);
  const report = formatPlan(plans);
  assert.match(report, /^= legal-dpa \(en, rev rev-same\): matches the repo$/m);
  assert.match(report, /^~ legal-cookies .*; a draft will be discarded$/m);
  assert.match(report, /^~ page-legal-ru \(ru, missing, will be created\)/m);
  assert.deepEqual(mutationsFor(planAll([same], [liveOf(same)])), []);
});

test("refuses a target with a former company form or the former hosting", () => {
  const t = get("legal-privacy");
  const bad: Target = {
    ...t,
    fields: { ...t.fields, summary: `${FORMER_NAME} hosts data in Ireland.` },
  };
  const problems = targetProblems([bad], companyRule);
  assert.ok(problems.some((p) => p.includes("company-name rule")));
  assert.ok(problems.some((p) => p.includes("former hosting")));
  assert.ok(problems.some((p) => p.startsWith("legal-terms: not built")));
});
