#!/usr/bin/env node
/* Backlog E3: settings section titles are sentence case and never missing. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  findTitleProblems,
  isLegalTarget,
  isSettingsTitleKey,
  withApprovedLegalTexts,
} from "../check-settings-titles.mjs";

describe("settings titles", () => {
  it("knows which catalogue keys are settings titles", () => {
    assert.ok(isSettingsTitleKey("settingGroup.units"));
    assert.ok(isSettingsTitleKey("settingPage.appearance"));
    assert.ok(isSettingsTitleKey("settings.item.sports"));
    assert.ok(isSettingsTitleKey("console.settings.specs.billing.title"));
    assert.ok(isSettingsTitleKey("console.settings.billing.usageTitle"));
    assert.ok(!isSettingsTitleKey("settings.item.sports.description"));
    assert.ok(!isSettingsTitleKey("settingPage.appearance.description"));
    assert.ok(!isSettingsTitleKey("console.settings.kit.save"));
  });

  it("fails a title that starts with a lowercase letter", () => {
    const p = findTitleProblems({
      "settingGroup.messaging": "messaging",
      "settingGroup.units": "Units",
    });
    assert.equal(p.length, 1);
    assert.equal(p[0].key, "settingGroup.messaging");
  });

  it("accepts capitals, digits, quotes and uncased scripts", () => {
    const p = findTitleProblems({
      "settingGroup.a": "RSVP",
      "settingGroup.b": "2FA sign-in",
      "settingGroup.c": "“Quoted”",
      "settingGroup.d": "الرسائل",
      "settingGroup.e": "Сообщения",
    });
    assert.deepEqual(p, []);
  });

  it("fails a framework group or page that has no title", () => {
    const p = findTitleProblems(
      { "settingGroup.units": "Units", "settingPage.tax": "Tax" },
      { groupIds: ["units", "rsvp"], pageIds: ["tax", "billing"] },
    );
    assert.deepEqual(
      p.map((x) => x.key),
      ["settingGroup.rsvp", "settingPage.billing"],
    );
  });
  it("reads a legal title a catalogue leaves to the approved language as the English one", () => {
    const en = { "settingGroup.legal": "Legal agreements", "settingGroup.units": "Units" };
    const ru = withApprovedLegalTexts({ "settingGroup.units": "Единицы" }, en, [
      "settingGroup.legal",
    ]);
    assert.equal(ru["settingGroup.legal"], "Legal agreements");
    assert.deepEqual(findTitleProblems(ru, { groupIds: ["legal", "units"] }), []);
    // A non-legal title is still required in the catalogue itself.
    const bare = withApprovedLegalTexts({}, en, ["settingGroup.legal"]);
    assert.deepEqual(
      findTitleProblems(bare, { groupIds: ["legal", "units"] }).map((x) => x.key),
      ["settingGroup.units"],
    );
  });

  it("matches a legal-text target by its assets/lang path in the i18n package (ACA-3989)", () => {
    const targets = ["assets/lang/de.json", "assets/lang/ru.json"];
    assert.ok(isLegalTarget(targets, "ru"));
    assert.ok(!isLegalTarget(targets, "en"));
    // The pre-move `locales/<lang>.json` spelling is not a target any more.
    assert.ok(!isLegalTarget(["locales/ru.json"], "ru"));
    assert.ok(!isLegalTarget(undefined, "ru"));
  });
});
