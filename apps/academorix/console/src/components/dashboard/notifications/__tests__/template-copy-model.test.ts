import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { editableChannels, fillSample, insertVariable } from "../template-copy-model";

describe("notification wording editor (2.47)", () => {
  it("offers only the channels a template uses, never in-app", () => {
    assert.deepEqual(editableChannels(["in_app", "sms", "email"]), ["email", "sms"]);
    assert.deepEqual(editableChannels(["in_app"]), []);
  });

  it("appends a variable slot with one separating space", () => {
    assert.equal(insertVariable("", "title"), "{{title}}");
    assert.equal(insertVariable("Moved:", "title"), "Moved: {{title}}");
    assert.equal(insertVariable("Moved: ", "title"), "Moved: {{title}}");
  });

  it("fills known slots with samples and leaves unknown ones as typed", () => {
    const samples = { title: "U12 Training" };
    assert.equal(fillSample("Moved: {{ title }}", samples), "Moved: U12 Training");
    assert.equal(fillSample("{{nope}} {{constructor}}", samples), "{{nope}} {{constructor}}");
  });
});
