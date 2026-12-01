import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextStepFor, timelineKindOf } from "../lead-record-model";

describe("nextStepFor", () => {
  it("walks the pipeline", () => {
    assert.equal(nextStepFor("new"), "firstContact");
    assert.equal(nextStepFor("contacted"), "bookTrial");
    assert.equal(nextStepFor("trial_booked"), "recordTrial");
    assert.equal(nextStepFor("trial_done"), "makeOffer");
    assert.equal(nextStepFor("offer"), "chaseOffer");
  });
  it("a closed lead has no next step", () => {
    assert.equal(nextStepFor("won"), null);
    assert.equal(nextStepFor("lost"), null);
  });
});

describe("timelineKindOf", () => {
  it("groups activities", () => {
    assert.equal(timelineKindOf("call"), "notes");
    assert.equal(timelineKindOf("note"), "notes");
    assert.equal(timelineKindOf("email"), "messages");
    assert.equal(timelineKindOf("whatsapp"), "messages");
    assert.equal(timelineKindOf("stage"), "changes");
    assert.equal(timelineKindOf("system"), "changes");
  });
});
