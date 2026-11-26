import { buildRegistry, lessStrict } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import { DEFAULT_QUIET_HOURS, ONBOARDING_QUIET_HOURS } from "@academorix/domain";

import { DEFINITION_FILES } from "./definitions";

// Spec 057 V.23: notification preferences are 049 keys on the notifications page.
describe("spec 057 notification keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);
  const keys = [
    "notifications.quietHours",
    "notifications.preferences",
    "notifications.delivery",
    "notifications.digestAt",
  ];

  it("declares every key on the notifications custom page", () => {
    for (const k of keys) expect(reg[k]?.ui?.customPage, k).toBe("notifications");
  });

  it("has one quiet-hours default, shared with onboarding", () => {
    expect(ONBOARDING_QUIET_HOURS).toBe(DEFAULT_QUIET_HOURS);
    expect(reg["notifications.quietHours"]!.default).toEqual({
      enabled: true,
      start: "22:00",
      end: "07:00",
    });
  });

  it("checks quiet hours and refuses turning a mandatory cell off", () => {
    const qh = reg["notifications.quietHours"]!.validate!;
    expect(qh({ enabled: true, start: "21:30", end: "06:00" }, { parent: null })).toBeNull();
    expect(qh({ enabled: true, start: "25:00", end: "06:00" }, { parent: null })).not.toBeNull();
    const m = reg["notifications.preferences"]!.validate!;
    expect(m({ schedule: { push: false } }, { parent: null })).toBeNull();
    expect(m({ safeguarding: { in_app: false } }, { parent: null })).not.toBeNull();
    expect(m({ nope: { push: true } }, { parent: null })).not.toBeNull();
  });
});

// Spec 057 V.25 / V.26 / V.28: the persona keys build into one registry with their rules.
describe("spec 057 persona keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);

  it("declares the payments, privacy, minor and front-desk keys", () => {
    for (const k of [
      "payments.autopay.allowed",
      "payments.autopay.enabled",
      "payments.receipts.email",
      "privacy.profile.visibility",
      "privacy.leaderboards",
      "minor.messaging.guardianCopy",
      "minor.messaging.peers",
      "minor.ownLogin.minAge",
      "frontDesk.defaultBranch",
      "frontDesk.scanner.feedback",
      "frontDesk.kiosk.autoSignOutMinutes",
      "reception.checkin.requireCode",
    ])
      expect(reg[k], k).toBeDefined();
  });

  it("guardian copy on minor threads can never be turned off", () => {
    const def = reg["minor.messaging.guardianCopy"]!;
    expect(def.scopes).toEqual(["platform"]);
    expect(def.validate?.(false, { parent: null })).not.toBeNull();
    expect(def.validate?.(true, { parent: null })).toBeNull();
  });

  it("messages between athletes stay off until the feature exists", () => {
    const def = reg["minor.messaging.peers"]!;
    expect(def.validate?.(true, { parent: null })).not.toBeNull();
    expect(def.validate?.(false, { parent: null })).toBeNull();
  });

  it("a member may only make profile visibility stricter than the academy", () => {
    const def = reg["privacy.profile.visibility"]!;
    const rank = def.ui!.options!.map((o) => o.id);
    expect(lessStrict("rank", "academy", "team", rank)).toBe(true);
    expect(lessStrict("rank", "private", "team", rank)).toBe(false);
  });
});

// Settings audit 2026-10-18, v1.0 slice 1: the 24 sales & billing keys.
describe("sales & billing v1.0 keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);
  const keys = [
    "invoicing.numbering.invoicePrefix",
    "invoicing.numbering.creditNotePrefix",
    "invoicing.numbering.orderPrefix",
    "invoicing.numbering.receiptPrefix",
    "invoicing.numbering.sequence",
    "invoicing.dueDays",
    "invoicing.lateFee.mode",
    "invoicing.lateFee.amountMinor",
    "invoicing.lateFee.percentBps",
    "invoicing.lateFee.graceDays",
    "tax.priceEntry",
    "tax.display.prices",
    "tax.showTaxNumber",
    "tax.rounding",
    "currency.default",
    "payments.cash.roundingMinor",
    "payments.methods",
    "refunds.requestWindowDays",
    "memberships.cancel.noticeDays",
    "memberships.cancel.effective",
    "documents.pdf.footerText",
    "documents.policies.refund",
    "emails.finance.copyTo",
    "emails.finance.attachPdf",
  ];
  const ctx = { parent: null };

  it("declares all 24, the prefixes distinct per branch", () => {
    expect(new Set(keys).size).toBe(24);
    for (const k of keys) expect(reg[k], k).toBeDefined();
    for (const k of keys.slice(0, 4)) expect(reg[k]!.distinctAcrossNodes, k).toBe(true);
    expect(reg["tax.display.prices"]!.default).toBe("inclusive");
  });

  it("validates prefixes, currency, bilingual text, methods and copy-to addresses", () => {
    const prefix = reg["invoicing.numbering.invoicePrefix"]!.validate!;
    expect(prefix("INV2", ctx)).toBeNull();
    expect(prefix("I", ctx)).not.toBeNull();
    expect(prefix("inv", ctx)).not.toBeNull();
    expect(reg["currency.default"]!.validate!("SAR", ctx)).toBeNull();
    expect(reg["currency.default"]!.validate!("SARX", ctx)).not.toBeNull();
    const footer = reg["documents.pdf.footerText"]!.validate!;
    expect(footer({ en: "Thanks", ar: "شكرًا" }, ctx)).toBeNull();
    expect(footer({ fr: "Merci" }, ctx)).not.toBeNull();
    expect(footer({ en: "x".repeat(501) }, ctx)).not.toBeNull();
    const copy = reg["emails.finance.copyTo"]!.validate!;
    expect(copy(["accounts@academy.ae"], ctx)).toBeNull();
    expect(copy(["nope"], ctx)).not.toBeNull();
    expect(
      copy(
        Array.from({ length: 6 }, (_, i) => `a${i}@x.ae`),
        ctx,
      ),
    ).not.toBeNull();
    expect(reg["payments.methods"]!.validate!([], ctx)).not.toBeNull();
  });
});

// ACA-683 (SP-4; CTO decision 2026-11-26): the staff photo notice line.
describe("staff photo notice keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);

  it("asks for the acknowledgement by default, per academy", () => {
    const d = reg["staff.photo.requireAcknowledgement"];
    expect(d?.default).toBe(true);
    expect(d?.scopes).toEqual(["tenant"]);
    expect(d?.module).toBe("tenancy");
  });

  it("keeps each member's acknowledgement per academy, empty until given", () => {
    const d = reg["staff.photo.noticeAcknowledged"];
    expect(d?.default).toBe("");
    expect(d?.scopes).toEqual(["user"]);
    expect(d?.perTenantUser).toBe(true);
    expect(typeof d?.validate).toBe("function");
  });
});
