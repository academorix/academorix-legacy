import assert from "node:assert/strict";
import { test } from "node:test";

import {
  emailSenderSummary,
  smsSenderSummary,
  templateRows,
  templateState,
  whatsappSummary,
} from "../senders-model.ts";

test("template statuses fold onto the sender states", () => {
  assert.equal(templateState("APPROVED"), "verified");
  assert.equal(templateState("PENDING"), "pending");
  assert.equal(templateState("PAUSED"), "paused");
  assert.equal(templateState("REJECTED"), "rejected");
  assert.equal(templateState("MISSING"), "not_set_up");
});

test("template rows put what needs action first", () => {
  const rows = templateRows([
    { language: "en", status: "APPROVED" },
    { language: "ar", status: "REJECTED" },
    { language: "ru", status: "PENDING" },
  ]);
  assert.deepEqual(
    rows.map((r) => r.language),
    ["ar", "ru", "en"],
  );
});

test("whatsapp: a rejected language wins; ready and approved is verified", () => {
  assert.equal(
    whatsappSummary(true, [
      { language: "en", status: "APPROVED" },
      { language: "ar", status: "REJECTED" },
    ]).state,
    "rejected",
  );
  assert.equal(whatsappSummary(true, [{ language: "en", status: "APPROVED" }]).state, "verified");
  assert.equal(whatsappSummary(false, [{ language: "en", status: "MISSING" }]).state, "not_set_up");
  assert.equal(whatsappSummary(true, [{ language: "en", status: "PENDING" }]).state, "pending");
});

test("sms: paused carries the provider's reason; saved but unverified is pending", () => {
  const paused = smsSenderSummary({
    provider: "unifonic",
    sender: "ACME",
    status: "paused",
    pausedReason: "Sender ID rejected",
  });
  assert.equal(paused.state, "paused");
  assert.equal(paused.reason, "Sender ID rejected");
  assert.equal(
    smsSenderSummary({
      provider: "twilio",
      sender: "MG1",
      status: "unverified",
      pausedReason: null,
    }).state,
    "pending",
  );
  assert.equal(
    smsSenderSummary({ provider: null, sender: null, status: "unconfigured", pausedReason: null })
      .state,
    "not_set_up",
  );
});

test("email is honestly not set up until the server answers", () => {
  assert.equal(emailSenderSummary().state, "not_set_up");
});
