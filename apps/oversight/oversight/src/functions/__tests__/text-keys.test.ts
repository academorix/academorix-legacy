import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { OVERSIGHT_TEXT_KEYS } from "../../../../../../packages/oversight/api/src/contracts/text-keys.ts";
import { APP_LOCALES, catalogueOverEnglish, type AppLocale } from "../locales.function.ts";

/*
 * The server sends keys, never wording (`OVERSIGHT_TEXT_KEYS`): every key it may send must have a
 * message in English and Arabic, under the prefix the screen that shows it reads. A key added to
 * the contract without its English and Arabic words fails here, not on a screen. The other thirteen
 * languages are translated later and may hold any part of the catalogue: this test walks every
 * catalogue file that exists, and for those it checks that every server-sent key resolves to words
 * once the catalogue is laid over English (a language with a gap shows English there, never a raw key).
 */

const path = (locale: string) =>
  new URL(
    `../../../../../../packages/figentra/i18n/assets/lang/${locale}/oversight.json`,
    import.meta.url,
  );
const load = (locale: string) =>
  JSON.parse(readFileSync(path(locale), "utf8")) as Record<string, string>;

const en = load("en");
const catalogues = { en, ar: load("ar") };
/** Every language whose catalogue file exists (the translation run adds them). */
const present = APP_LOCALES.filter((c) => c !== "en" && existsSync(path(c)));

/** The catalogue names a key of each group is read under (`{prefix}{key}{suffix}`). */
const NAMES: Record<keyof typeof OVERSIGHT_TEXT_KEYS, readonly string[]> = {
  standard: ["oversight.standard."],
  standardDetail: ["oversight.standardDetail."],
  requirementDetail: ["oversight.requirementDetail."],
  licenceCondition: ["oversight.licenceCondition."],
  renewalNote: ["oversight.renewalNote."],
  provisionalNote: ["oversight.provisionalNote."],
  pillarNote: ["oversight.pillarNote."],
  riskReason: ["oversight.risk."],
  inspectionConsequence: ["oversight.consequence."],
  closureReason: ["oversight.closure."],
  caseTitle: ["oversight.caseTitle."],
  caseText: ["oversight.caseText."],
  caseEntryNote: ["oversight.caseEntryNote."],
  callSay: ["oversight.callSay."],
  callIfAsked: ["oversight.callIfAsked."],
  callExisting: ["oversight.callExisting."],
  appealGrounds: ["oversight.appeal.groundsText."],
  appealNote: ["oversight.appealNote."],
  caseNote: ["oversight.caseNote."],
  report: ["oversight.report.{key}.title", "oversight.report.{key}.description"],
  reportFailure: ["oversight.reportFailure."],
  reportLabel: ["oversight.reportDoc.label."],
  reportWord: ["oversight.reportDoc.word."],
  packChange: ["oversight.packChange."],
  requestScope: ["oversight.requestScope."],
  requestReason: ["oversight.requestReason."],
  requestRefusal: ["oversight.requestRefusal."],
  sharedRecord: ["oversight.sharedRecord."],
  registerChange: ["oversight.registerChange."],
  portalDetail: ["oversight.portalDetail."],
  portalFinding: ["oversight.portalFinding."],
  portalDocument: ["oversight.portalDocument."],
  assistantQuestion: ["oversight.assistantQuestion."],
  assistantAction: ["oversight.assistantAction."],
  assistantText: ["oversight.assistantText."],
  assistantLabel: ["oversight.assistantLabel."],
  assistantColumn: ["oversight.assistantColumn."],
  assistantSource: ["oversight.assistantSource."],
  assistantDraft: ["oversight.assistantDraft."],
  assistantDraftSection: ["oversight.assistantDraftSection."],
  fieldItem: ["oversight.field.item."],
  fieldEvidence: ["oversight.field.evidence."],
  fieldAsk: ["oversight.field.ask."],
  correctiveTitle: ["oversight.corrective.title."],
  correctiveText: ["oversight.corrective.text."],
  standardsText: ["oversight.standards."],
  foreignStandard: ["oversight.standards.foreign."],
  ruleTitle: ["oversight.rulebook.title."],
  rulebookText: ["oversight.rulebook."],
  evidenceText: ["oversight.evidence."],
  evidenceField: ["oversight.evidence.field."],
  evidenceCheck: ["oversight.evidence.check."],
  auditText: ["oversight.audit.text."],
  settingsText: ["oversight.settings.text."],
  approvalText: ["oversight.approvalText."],
  alertRule: ["oversight.alertRule."],
  alertFigure: ["oversight.alertFigure."],
  alertStory: ["oversight.alertStory."],
  documentNote: ["oversight.documentNote."],
  facilityCheck: ["oversight.facilityCheck."],
  openingWhat: ["oversight.openingWhat."],
  openingReason: ["oversight.openingReason."],
  packModuleWhy: ["oversight.visit.moduleWhy."],
  visitException: ["oversight.visitException."],
};

/** A `band_*` label is the authority's band word (`oversight.band.<set>.<band>`), not a message of its own. */
const isBandWord = (group: string, key: string) =>
  group === "reportLabel" && key.startsWith("band_");

const nameOf = (template: string, key: string) =>
  template.includes("{key}") ? template.replace("{key}", key) : `${template}${key}`;

test("every group of server-sent keys says where its words are", () => {
  assert.deepEqual(Object.keys(NAMES).sort(), Object.keys(OVERSIGHT_TEXT_KEYS).sort());
});

/** The catalogue names every server-sent key is read under. */
function serverNames(): string[] {
  const names: string[] = [];
  for (const [group, keys] of Object.entries(OVERSIGHT_TEXT_KEYS)) {
    for (const key of keys as readonly string[]) {
      if (isBandWord(group, key)) continue;
      for (const template of NAMES[group as keyof typeof NAMES]) names.push(nameOf(template, key));
    }
  }
  return names;
}

for (const locale of ["en", "ar"] as const) {
  test(`every server-sent text key has its words in the ${locale} catalogue`, () => {
    const catalogue = catalogues[locale];
    const missing = serverNames().filter((name) => !(name in catalogue));
    assert.deepEqual(missing, [], `missing in ${locale}: ${missing.join(", ")}`);
  });
}

for (const locale of present) {
  test(`every server-sent text key resolves to words in the ${locale} catalogue laid over English, and the file holds no key English lacks`, () => {
    const own = load(locale);
    assert.deepEqual(
      Object.keys(own).filter((k) => !(k in en)),
      [],
      `${locale} has keys English does not`,
    );
    const merged = catalogueOverEnglish(en, own);
    const raw = serverNames().filter((name) => !merged[name]);
    assert.deepEqual(raw, [], `a raw key would show in ${locale}: ${raw.join(", ")}`);
  });
}

test("a partly translated language (a fixture) shows English for the server-sent keys it lacks", () => {
  const locale: AppLocale = "hi";
  // Half of the server-sent words are translated, the rest are missing; one stale key is left in.
  const names = serverNames();
  const fixture: Record<string, string> = { "oversight.stale.key": "x" };
  names.forEach((name, i) => {
    if (i % 2 === 0) fixture[name] = `[${locale}] ${en[name]}`;
  });
  const merged = catalogueOverEnglish(en, fixture);
  for (const [i, name] of names.entries())
    assert.equal(merged[name], i % 2 === 0 ? `[${locale}] ${en[name]}` : en[name], name);
  assert.equal("oversight.stale.key" in merged, false);
});
