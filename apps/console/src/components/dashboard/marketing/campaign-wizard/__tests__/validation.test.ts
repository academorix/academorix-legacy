import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MarketingAudiencePreview } from "@academorix/api";
import type { MarketingContent } from "@academorix/domain";

import { campaignChecks, canSend } from "../validation";

const preview = (over: Partial<MarketingAudiencePreview> = {}): MarketingAudiencePreview => ({
  recipients: 40,
  reachable: { email: 30, sms: 10 },
  excludedNoConsent: { email: 10, sms: 30 },
  excludedBlocked: 0,
  byPersona: { guardian: 38, adult_athlete: 2 },
  description: "All guardians",
  bucket: "2_50",
  approvalRequired: false,
  ...over,
});

const allLanguages: MarketingContent = {
  default: {
    en: { subject: "Camp", body: "Hi {{first_name}}" },
    ar: { subject: "مخيم", body: "مرحبا" },
    ru: { subject: "Лагерь", body: "Привет" },
  },
};

describe("campaignChecks", () => {
  it("passes a reachable audience with every language written", () => {
    const checks = campaignChecks({
      preview: preview(),
      channels: ["email"],
      content: allLanguages,
    });
    assert.ok(canSend(checks));
    assert.deepEqual(
      checks.filter((c) => c.level !== "ok" && c.level !== "info"),
      [],
    );
    assert.ok(checks.some((c) => c.id === "channel.noConsent" && c.count === 10));
  });

  it("blocks an empty audience", () => {
    const checks = campaignChecks({
      preview: preview({ recipients: 0, reachable: {}, excludedNoConsent: {} }),
      channels: ["email"],
      content: allLanguages,
    });
    assert.equal(canSend(checks), false);
    assert.ok(checks.some((c) => c.id === "audience.recipients" && c.level === "block"));
  });

  it("blocks a channel nobody opted in to, using the server's counts", () => {
    const checks = campaignChecks({
      preview: preview({ reachable: { email: 30 } }),
      channels: ["email", "sms"],
      content: allLanguages,
    });
    assert.equal(canSend(checks), false);
    const sms = checks.find((c) => c.id === "channel.reachable" && c.channel === "sms");
    assert.equal(sms?.level, "block");
  });

  it("warns when a language falls back to English", () => {
    const checks = campaignChecks({
      preview: preview(),
      channels: ["email"],
      content: { default: { en: { subject: "Camp", body: "Hi" } } },
    });
    assert.ok(canSend(checks));
    const locales = checks.flatMap((c) => (c.id === "language.fallback" ? [c.locale] : []));
    assert.deepEqual(locales, ["ar", "ru"]);
  });

  it("warns (never blocks) when a language has nothing to send", () => {
    const checks = campaignChecks({
      preview: preview(),
      channels: ["sms"],
      content: { default: { ar: { body: "مرحبا" } } },
    });
    assert.ok(canSend(checks));
    const missing = checks.flatMap((c) => (c.id === "language.missing" ? [c.locale] : []));
    assert.deepEqual(missing, ["en", "ru"]);
  });

  it("flags an email without a subject", () => {
    const checks = campaignChecks({
      preview: preview(),
      channels: ["email"],
      content: { default: { en: { body: "Hi" }, ar: { body: "x" }, ru: { body: "y" } } },
    });
    assert.equal(checks.filter((c) => c.id === "email.noSubject").length, 3);
  });

  it("does not block while the audience is still counting", () => {
    const checks = campaignChecks({
      preview: undefined,
      channels: ["email"],
      content: allLanguages,
    });
    assert.deepEqual(checks[0], { id: "audience.loading", level: "info" });
    assert.ok(canSend(checks));
  });
});
