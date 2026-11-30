import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  emptyReport,
  firstBlockedStep,
  followUps,
  occurredAtOf,
  stepErrors,
  toDraft,
  type ReportValues,
} from "../incident-report-model";

const NOW = new Date("2026-11-17T12:00:00Z");
const ok = (over: Partial<ReportValues> = {}): ReportValues => ({
  ...emptyReport(new Date("2026-11-17T10:00:00")),
  athleteId: "ath_1",
  kind: "injury",
  bodyPart: "Left ankle",
  description: "Rolled the ankle on a tackle and could not stand.",
  firstAidGiven: "Ice and rest",
  ...over,
});

describe("stepErrors", () => {
  it("asks for the athlete and the type on the first step", () => {
    const e = stepErrors("who", emptyReport(NOW), NOW);
    assert.equal(e.athleteId, "athlete");
    assert.equal(e.kind, "kind");
  });
  it("refuses a time in the future", () => {
    assert.equal(stepErrors("who", ok({ day: "2099-01-01" }), NOW).when, "future");
  });
  it("needs a body part for an injury only", () => {
    assert.equal(stepErrors("what", ok({ bodyPart: "" }), NOW).bodyPart, "bodyPart");
    assert.equal(
      stepErrors("what", ok({ kind: "illness", bodyPart: "" }), NOW).bodyPart,
      undefined,
    );
  });
  it("needs a sentence of description", () => {
    assert.equal(stepErrors("what", ok({ description: "hurt" }), NOW).description, "description");
  });
  it("a suspected concussion is an injury", () => {
    const e = stepErrors("what", ok({ kind: "illness", suspectedConcussion: true }), NOW);
    assert.equal(e.suspectedConcussion, "concussionKind");
  });
  it("first aid is required, even if it says none", () => {
    assert.equal(stepErrors("care", ok({ firstAidGiven: " " }), NOW).firstAidGiven, "firstAid");
  });
});

describe("sending", () => {
  it("names the first blocked step and sends nothing until none is", () => {
    assert.equal(firstBlockedStep(ok({ description: "" }), NOW), "what");
    assert.equal(toDraft(ok({ description: "" }), NOW), null);
    assert.equal(firstBlockedStep(ok(), NOW), null);
  });
  it("sends trimmed words and no event", () => {
    const d = toDraft(ok({ location: "  Pitch 2 " }), NOW);
    assert.equal(d?.location, "Pitch 2");
    assert.equal(d?.eventId, null);
  });
  it("rejects a day that is not a day", () => {
    assert.equal(occurredAtOf({ day: "17/11", time: "10:00" }), null);
  });
  it("rejects an impossible day instead of rolling it over", () => {
    assert.equal(occurredAtOf({ day: "2026-02-31", time: "10:00" }), null);
    assert.notEqual(occurredAtOf({ day: "2026-02-28", time: "10:00" }), null);
  });
});

describe("followUps", () => {
  it("always asks the guardian; concussion adds a return-to-play plan", () => {
    assert.deepEqual(followUps({ kind: "other", suspectedConcussion: false }), [
      "guardian_sign_off",
    ]);
    assert.deepEqual(followUps({ kind: "injury", suspectedConcussion: true }), [
      "guardian_sign_off",
      "return_to_play",
      "injury_record",
    ]);
  });
});
