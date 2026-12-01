import { describe, expect, it } from "vitest";

import {
  assistantCredentialsFrom,
  assistantMissingFrom,
} from "../actions/whatsapp-assistant-readiness";

/*
 * ACA-2736 — the assistant's WhatsApp sender with its secrets reading the reserved "unset" (pure;
 * the settings are injected as whatsapp-interactive.ts would read them). The academies'
 * `ai.channels.whatsapp` is not an input: a flag that is on never stands in for a secret.
 */

const MESSAGING = "100000000000001";
const ready = {
  accessToken: "fake-assistant-access-token",
  appSecret: "fake-app-secret",
  phoneNumberId: "100000000000002",
};

describe("assistant WhatsApp readiness", () => {
  it('a token reading "unset" is missing, and the sender is not used', () => {
    const s = { ...ready, accessToken: "unset" };
    expect(assistantCredentialsFrom(s, MESSAGING)).toBeNull();
    expect(assistantMissingFrom(s, MESSAGING)).toEqual(["WhatsAppAssistantAccessToken"]);
  });

  it('an app secret reading "unset" is missing too', () => {
    const s = { ...ready, appSecret: "unset" };
    expect(assistantCredentialsFrom(s, MESSAGING)).toBeNull();
    expect(assistantMissingFrom(s, MESSAGING)).toEqual(["WhatsAppAppSecret"]);
  });

  it("an empty token is missing, as before", () => {
    expect(assistantMissingFrom({ ...ready, accessToken: "" }, MESSAGING)).toEqual([
      "WhatsAppAssistantAccessToken",
    ]);
  });

  it("only the exact value is the sentinel", () => {
    for (const accessToken of ["Unset", " unset", "UNSET"])
      expect(assistantCredentialsFrom({ ...ready, accessToken }, MESSAGING)).not.toBeNull();
  });

  it("really set: the credentials, and nothing missing", () => {
    expect(assistantCredentialsFrom(ready, MESSAGING)).toEqual(ready);
    expect(assistantMissingFrom(ready, MESSAGING)).toEqual([]);
  });

  it("keeps the number rules: no id, or the messaging number's id", () => {
    expect(assistantMissingFrom({ ...ready, phoneNumberId: "" }, MESSAGING)).toEqual([
      "WhatsApp assistant phone number id (env-config)",
    ]);
    expect(assistantCredentialsFrom({ ...ready, phoneNumberId: MESSAGING }, MESSAGING)).toBeNull();
    expect(
      assistantMissingFrom({ ...ready, phoneNumberId: MESSAGING, accessToken: "unset" }, MESSAGING),
    ).toEqual([
      "a WhatsApp assistant phone number id other than the messaging number's (env-config)",
      "WhatsAppAssistantAccessToken",
    ]);
  });

  it("names what to set, never a value", () => {
    const out = assistantMissingFrom(
      { accessToken: "unset", appSecret: "unset", phoneNumberId: "" },
      MESSAGING,
    ).join(" ");
    expect(out).not.toMatch(/\bunset\b/);
    expect(out).not.toContain(MESSAGING);
  });
});
