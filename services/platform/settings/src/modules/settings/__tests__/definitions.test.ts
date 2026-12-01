import {
  buildRegistry,
  checkValue,
  lessStrict,
  resolveKey,
  type Layer,
} from "@academorix/settings";
import { describe, expect, it } from "vitest";

import { DEFAULT_QUIET_HOURS, ONBOARDING_QUIET_HOURS } from "@academorix/domain";

import {
  DEFAULT_EXPIRY_REMINDER_DAYS,
  expiryReminderDaysError,
  expiryReminderDaysOf,
} from "../../../../../../care/documents/src/modules/documents/functions/settings-definitions.function";
import { DEFINITION_FILES } from "../functions/definitions.function";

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

// ACA-2770: the trusted device's policy (identity/settings.ts, read by identity/trusted-device-policy.ts).
describe("trusted device policy keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);
  const defOf = (key: string) => {
    const d = reg[key];
    if (!d) throw new Error(`${key} is not declared`);
    return d;
  };

  it("days: off, 7, 14 or 30, 30 by default; an academy may only shorten them", () => {
    const def = defOf("security.trustedDevice.days");
    expect(def.default).toBe("30");
    expect(def.scopes).toEqual(["platform", "tenant"]);
    expect(def.stricterOnly).toEqual({ kind: "rank" });
    const rank = def.ui?.options?.map((o) => o.id) ?? [];
    expect(rank).toEqual(["off", "7", "14", "30"]);
    // Longer than the parent is looser; shorter or off is stricter.
    expect(lessStrict("rank", "30", "14", rank)).toBe(true);
    expect(lessStrict("rank", "14", "7", rank)).toBe(true);
    expect(lessStrict("rank", "7", "14", rank)).toBe(false);
    expect(lessStrict("rank", "off", "30", rank)).toBe(false);
    expect(lessStrict("rank", "7", "off", rank)).toBe(true);
    expect(checkValue(def, "90")).not.toBeNull();
    expect(checkValue(def, "14")).toBeNull();
  });

  it("always ask: roles may be added below, never dropped", () => {
    const def = defOf("security.trustedDevice.alwaysAsk");
    expect(def.default).toEqual([]);
    expect(def.stricterOnly).toEqual({ kind: "superset" });
    expect(lessStrict("superset", ["admin"], ["owner"])).toBe(true);
    expect(lessStrict("superset", ["owner", "admin"], ["owner"])).toBe(false);
  });

  it("an academy's value is clamped to the platform's when the platform is stricter", () => {
    const def = defOf("security.trustedDevice.days");
    const layer = (scope: "platform" | "tenant", value: string): Layer => ({
      scope,
      ref: null,
      values: { [def.key]: { value, enforced: false } },
    });
    expect(resolveKey(def, []).value).toBe("30");
    expect(resolveKey(def, [layer("platform", "7"), layer("tenant", "30")]).value).toBe("7");
    expect(resolveKey(def, [layer("platform", "30"), layer("tenant", "14")]).value).toBe("14");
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

// ACA-2039 (ui.md "Feedback"): the toast times Ops sets and the member's "keep messages longer".
describe("feedback keys", () => {
  const reg = buildRegistry(DEFINITION_FILES);
  const times = {
    success: [4000, 2000, 10000],
    info: [4000, 2000, 10000],
    warning: [6000, 3000, 15000],
    withAction: [8000, 4000, 20000],
  } as const;

  it("declares the four toast times with their defaults and bounds, set by Ops on the platform", () => {
    for (const [kind, [def, min, max]] of Object.entries(times)) {
      const d = reg[`ui.feedback.toastMs.${kind}`];
      expect(d, kind).toBeDefined();
      expect(d!.type, kind).toBe("integer");
      expect(d!.default, kind).toBe(def);
      expect(d!.ui, kind).toMatchObject({ min, max });
      expect(d!.scopes, kind).toEqual(["platform"]);
      expect(d!.operatorOnly, kind).toBe(true);
    }
  });

  it("declares the member's own switch, off by default", () => {
    const d = reg["accessibility.keepMessagesLonger"]!;
    expect(d).toBeDefined();
    expect(d.type).toBe("boolean");
    expect(d.default).toBe(false);
    expect(d.scopes).toEqual(["user"]);
    expect(d.surfaces).toEqual(["console", "mobile"]);
  });

  it("refuses an out-of-range time and reads a stored one at the nearest bound", () => {
    const d = reg["ui.feedback.toastMs.success"]!;
    expect(checkValue(d, 500)).not.toBeNull();
    expect(checkValue(d, 60000)).not.toBeNull();
    expect(checkValue(d, 4500.5)).not.toBeNull();
    expect(checkValue(d, 5000)).toBeNull();
    const platform = (value: number): Layer => ({
      scope: "platform",
      ref: null,
      values: { [d.key]: { value, enforced: false } },
    });
    expect(resolveKey(d, []).value).toBe(4000);
    expect(resolveKey(d, [platform(5000)]).value).toBe(5000);
    expect(resolveKey(d, [platform(500)]).value).toBe(2000);
    expect(resolveKey(d, [platform(60000)]).value).toBe(10000);
    const warning = reg["ui.feedback.toastMs.warning"]!;
    expect(
      resolveKey(warning, [
        {
          scope: "platform",
          ref: null,
          values: { [warning.key]: { value: 99999, enforced: false } },
        },
      ]).value,
    ).toBe(15000);
  });
});

// ACA-1867 (hardcoded-scan move 9a): document expiry reminder days are a platform setting.
describe("documentExpiry.reminderDays", () => {
  const reg = buildRegistry(DEFINITION_FILES);
  const def = reg["documentExpiry.reminderDays"]!;

  it("is a platform value an academy may override, defaulting to the code's days", () => {
    expect(def).toBeDefined();
    expect(def.scopes).toEqual(["platform", "tenant"]);
    expect(DEFAULT_EXPIRY_REMINDER_DAYS).toEqual([30, 14, 7, 0]);
    expect(def.default).toEqual(["30", "14", "7", "0"]);
    expect(def.validate!(def.default, { parent: null })).toBeNull();
    expect(def.validate!(["30", "30"], { parent: null })).not.toBeNull();
    expect(checkValue(def, def.default)).toBeNull();
  });

  it("checks a stored list of days", () => {
    expect(expiryReminderDaysError(["60", "3"])).toBeNull();
    expect(expiryReminderDaysError([])).toMatch(/at least one/);
    expect(expiryReminderDaysError("30")).not.toBeNull();
    expect(expiryReminderDaysError(["30", "30"])).toMatch(/only once/);
    expect(expiryReminderDaysError(["-1"])).toMatch(/whole number/);
    expect(expiryReminderDaysError(["366"])).toMatch(/whole number/);
    expect(expiryReminderDaysError(["1.5"])).toMatch(/whole number/);
    expect(expiryReminderDaysError([14])).not.toBeNull();
    expect(expiryReminderDaysError(["1", "2", "3", "4", "5", "6", "7"])).toMatch(/at most/);
  });

  it("reads the days widest first and falls back to the code's days, never throwing", () => {
    expect(expiryReminderDaysOf(["7", "30", "0"])).toEqual([30, 7, 0]);
    for (const bad of [undefined, null, "x", [], ["a"], ["30", "30"], { days: ["7"] }])
      expect(expiryReminderDaysOf(bad)).toEqual([30, 14, 7, 0]);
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
