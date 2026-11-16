import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { OVERSIGHT_TEXT_KEYS } from "../../../../packages/academorix/oversight-api/src/contracts/text-keys.ts";

/*
 * The server sends keys, never wording (`OVERSIGHT_TEXT_KEYS`): every key it may send must have a
 * message in BOTH catalogues, under the prefix the screen that shows it reads. A key added to the
 * contract without its English and Arabic words fails here, not on a screen.
 */

const load = (locale: "en" | "ar") =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../packages/figentra/i18n/locales/${locale}/oversight.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  ) as Record<string, string>;

const catalogues = { en: load("en"), ar: load("ar") };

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
  alertRule: ["oversight.alertRule."],
  alertFigure: ["oversight.alertFigure."],
  alertStory: ["oversight.alertStory."],
  documentNote: ["oversight.documentNote."],
  facilityCheck: ["oversight.facilityCheck."],
  openingWhat: ["oversight.openingWhat."],
  openingReason: ["oversight.openingReason."],
};

/** A `band_*` label is the authority's band word (`oversight.band.<set>.<band>`), not a message of its own. */
const isBandWord = (group: string, key: string) =>
  group === "reportLabel" && key.startsWith("band_");

const nameOf = (template: string, key: string) =>
  template.includes("{key}") ? template.replace("{key}", key) : `${template}${key}`;

test("every group of server-sent keys says where its words are", () => {
  assert.deepEqual(Object.keys(NAMES).sort(), Object.keys(OVERSIGHT_TEXT_KEYS).sort());
});

for (const locale of ["en", "ar"] as const) {
  test(`every server-sent text key has its words in the ${locale} catalogue`, () => {
    const catalogue = catalogues[locale];
    const missing: string[] = [];
    for (const [group, keys] of Object.entries(OVERSIGHT_TEXT_KEYS)) {
      for (const key of keys as readonly string[]) {
        if (isBandWord(group, key)) continue;
        for (const template of NAMES[group as keyof typeof NAMES]) {
          const name = nameOf(template, key);
          if (!(name in catalogue)) missing.push(name);
        }
      }
    }
    assert.deepEqual(missing, [], `missing in ${locale}: ${missing.join(", ")}`);
  });
}
