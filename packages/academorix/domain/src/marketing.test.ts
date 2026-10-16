import { describe, expect, it } from "vitest";

import {
  audienceBucket,
  canTransitionAutomation,
  canTransitionCampaign,
  copyFor,
  effectiveConsent,
  isAdult,
  isMarketingChannel,
  isStopKeyword,
  MARKETING_CHANNELS,
  MARKETING_DEFAULTS,
  needsApproval,
  nextAllowedSendAt,
  personalise,
  personaliseBlocks,
  placeholdersIn,
  sendTimes,
  smsSegments,
  underFrequencyCap,
  unknownFields,
  validateBlocks,
  validateContent,
  validatePolicy,
  validateSchedule,
  type ConsentRecordLike,
  type EmailBlock,
} from "./marketing";
import { defaultPreference, notificationIntent, shouldDeliver } from "./notifications";

const rec = (
  channel: string,
  value: ConsentRecordLike["value"],
  at: string,
  source: ConsentRecordLike["source"] = "console_staff",
): ConsentRecordLike => ({ channel, value, at, source });

describe("effectiveConsent (Property 1, 3)", () => {
  it("is none without a record and follows the latest record per channel", () => {
    expect(effectiveConsent([], "email")).toBe("none");
    const ledger = [
      rec("email", "opt_in", "2026-10-01T08:00:00Z"),
      rec("email", "opt_out", "2026-10-02T08:00:00Z"),
      rec("sms", "opt_in", "2026-10-02T08:00:00Z"),
    ];
    expect(effectiveConsent(ledger, "email")).toBe("opt_out");
    expect(effectiveConsent(ledger, "sms")).toBe("opt_in");
    expect(effectiveConsent(ledger, "push")).toBe("none");
  });

  it("lets an opt-out win a tie and never counts an import or a pending double opt-in", () => {
    const t = "2026-10-01T08:00:00Z";
    expect(effectiveConsent([rec("email", "opt_in", t), rec("email", "opt_out", t)], "email")).toBe(
      "opt_out",
    );
    expect(effectiveConsent([rec("email", "opt_out", t), rec("email", "opt_in", t)], "email")).toBe(
      "opt_out",
    );
    expect(effectiveConsent([rec("email", "opt_in", t, "import_declared")], "email")).toBe("none");
    expect(effectiveConsent([rec("email", "pending_double_opt_in", t)], "email")).toBe("none");
  });

  it("random ledgers: opt_in only when the latest record is a non-import opt-in", () => {
    const values = ["opt_in", "opt_out", "pending_double_opt_in"] as const;
    const sources = ["console_staff", "mobile_self", "import_declared", "link"] as const;
    for (let i = 0; i < 300; i++) {
      const ledger = Array.from({ length: 1 + (i % 6) }, (_, k) =>
        rec(
          "email",
          values[(i * 7 + k * 3) % 3]!,
          `2026-10-0${1 + ((i + k) % 9)}T08:00:00Z`,
          sources[(i + k) % 4]!,
        ),
      );
      const latestAt = ledger
        .map((r) => r.at)
        .sort()
        .at(-1)!;
      const latest = ledger.filter((r) => r.at === latestAt);
      const expected = latest.some((r) => r.value === "opt_out")
        ? "opt_out"
        : // the first record at the latest time is the one kept on a non-opt-out tie
          latest[0]!.value === "opt_in" && latest[0]!.source !== "import_declared"
          ? "opt_in"
          : "none";
      expect(effectiveConsent(ledger, "email")).toBe(expected);
    }
  });
});

describe("personalisation (Property 13)", () => {
  it("accepts allow-listed fields only", () => {
    expect(placeholdersIn("Hi {{ first_name }}, {{academy_name}} {{first_name}}")).toEqual([
      "first_name",
      "academy_name",
    ]);
    expect(unknownFields("Hi {{first_name}}")).toEqual([]);
    expect(unknownFields("{{child_name}} {{ dob }} {{team_name}}")).toEqual(["child_name", "dob"]);
  });

  it("resolves values, blanks missing ones and leaves unknown placeholders", () => {
    expect(
      personalise("Hi {{first_name}} from {{ academy_name }} {{team_name}} {{x}}", {
        first_name: "Huda",
        academy_name: "Elite",
      }),
    ).toBe("Hi Huda from Elite  {{x}}");
  });

  it("validateContent flags unknown fields and empty bodies", () => {
    expect(validateContent({ default: { en: { body: "Open day {{first_name}}" } } })).toEqual([]);
    expect(validateContent({ default: { en: { body: "{{child_first_name}}" } } })).toEqual([
      "default.en: {{child_first_name}} is not a personalisation field",
    ]);
    expect(validateContent({ default: { en: { body: " " } } })).toContain(
      "default.en: write the message",
    );
    // Russian is now available for marketing
    expect(validateContent({ default: { en: { body: "x" }, ru: { body: "y" } } })).toEqual([]);
    // Unknown language should still be flagged
    expect(
      validateContent({ default: { en: { body: "x" }, fr: { body: "y" } } } as never),
    ).toContain("default: language fr is not available yet");
  });

  it("copyFor falls back channel → default, then English", () => {
    const c = {
      default: { en: { body: "default en" }, ar: { body: "default ar" } },
      sms: { en: { body: "sms en" } },
    };
    expect(copyFor(c, "sms", "en")?.body).toBe("sms en");
    expect(copyFor(c, "sms", "ar")?.body).toBe("default ar");
    expect(copyFor(c, "email", "ar")?.body).toBe("default ar");
  });
});

describe("smsSegments", () => {
  it("counts GSM-7 and UCS-2 segments", () => {
    expect(smsSegments("")).toMatchObject({ segments: 0 });
    expect(smsSegments("a".repeat(160))).toMatchObject({ encoding: "gsm7", segments: 1 });
    expect(smsSegments("a".repeat(161))).toMatchObject({ encoding: "gsm7", segments: 2 });
    expect(smsSegments("€".repeat(80))).toMatchObject({ encoding: "gsm7", units: 160 });
    expect(smsSegments("مرحبا".repeat(14))).toMatchObject({ encoding: "ucs2", segments: 1 });
    expect(smsSegments("م".repeat(71))).toMatchObject({ encoding: "ucs2", segments: 2 });
  });
});

describe("policy (Property 4)", () => {
  it("defaults pass and the legal floor is enforced", () => {
    expect(validatePolicy(MARKETING_DEFAULTS)).toEqual([]);
    expect(
      validatePolicy({ ...MARKETING_DEFAULTS, quietHours: { start: "22:00", end: "08:00" } }),
    ).toEqual(["Quiet hours must start by 21:00"]);
    expect(
      validatePolicy({ ...MARKETING_DEFAULTS, quietHours: { start: "21:00", end: "06:30" } }),
    ).toEqual(["Quiet hours must end at 07:00 or later"]);
    expect(validatePolicy({ ...MARKETING_DEFAULTS, frequencyCap: 0 }).length).toBe(1);
    expect(validatePolicy({ ...MARKETING_DEFAULTS, approvalThreshold: 0 }).length).toBe(1);
  });

  it("moves a send out of quiet hours in the academy's timezone", () => {
    const p = MARKETING_DEFAULTS; // Asia/Dubai = UTC+4
    const day = new Date("2026-10-05T10:00:00Z"); // 14:00 Dubai
    expect(nextAllowedSendAt(day, p)).toEqual(day);
    const night = new Date("2026-10-05T18:30:00Z"); // 22:30 Dubai
    expect(nextAllowedSendAt(night, p).toISOString()).toBe("2026-10-06T04:00:00.000Z");
  });

  it("every resolved send time lies outside quiet hours (random times × zones)", () => {
    for (const timezone of ["Asia/Dubai", "Asia/Riyadh", "Europe/London", "America/New_York"]) {
      const p = { ...MARKETING_DEFAULTS, timezone };
      for (let h = 0; h < 48; h++) {
        const t = nextAllowedSendAt(new Date(Date.UTC(2026, 9, 5, 0, h * 30)), p);
        const local = Number(
          new Intl.DateTimeFormat("en-GB", {
            timeZone: timezone,
            hour: "2-digit",
            hourCycle: "h23",
          })
            .format(t)
            .slice(0, 2),
        );
        expect(local >= 8 && local < 21, `${timezone} ${t.toISOString()}`).toBe(true);
      }
    }
  });

  it("sendTimes: first three weekly occurrences, quiet-hours aware", () => {
    const p = MARKETING_DEFAULTS;
    const from = new Date("2026-10-04T06:00:00Z"); // Sunday 10:00 Dubai
    const times = sendTimes({ kind: "weekly", days: [1, 3], time: "22:00" }, p, from);
    // Mon / Wed at 22:00 are in quiet hours → 08:00 the next morning.
    expect(times.map((t) => t.toISOString())).toEqual([
      "2026-10-06T04:00:00.000Z",
      "2026-10-08T04:00:00.000Z",
      "2026-10-13T04:00:00.000Z",
    ]);
    expect(validateSchedule({ kind: "weekly", days: [], time: "9" }, from)).toHaveLength(2);
    expect(validateSchedule({ kind: "at", at: "2020-01-01T00:00:00Z" }, from)).toHaveLength(1);
  });

  it("frequency cap counts the rolling 7 days", () => {
    const now = new Date("2026-10-10T12:00:00Z");
    const d = (days: number) => new Date(now.getTime() - days * 86_400_000);
    expect(underFrequencyCap([d(1), d(2)], now, 3)).toBe(true);
    expect(underFrequencyCap([d(1), d(2), d(6)], now, 3)).toBe(false);
    expect(underFrequencyCap([d(1), d(2), d(8)], now, 3)).toBe(true);
  });

  it("approval is required strictly above the threshold (Property 6)", () => {
    expect(needsApproval(200, 200)).toBe(false);
    expect(needsApproval(201, 200)).toBe(true);
  });
});

describe("campaign state machine", () => {
  it("allows the forward path and refuses going back from sent / cancelled", () => {
    expect(canTransitionCampaign("draft", "awaiting_approval")).toBe(true);
    expect(canTransitionCampaign("awaiting_approval", "scheduled")).toBe(true);
    expect(canTransitionCampaign("scheduled", "sending")).toBe(true);
    expect(canTransitionCampaign("sending", "sent")).toBe(true);
    expect(canTransitionCampaign("sent", "draft")).toBe(false);
    expect(canTransitionCampaign("cancelled", "scheduled")).toBe(false);
    expect(canTransitionCampaign("sending", "cancelled")).toBe(false);
  });
});

describe("automation status machine", () => {
  it("activates, pauses and resumes; archived is final", () => {
    expect(canTransitionAutomation("draft", "active")).toBe(true);
    expect(canTransitionAutomation("active", "paused")).toBe(true);
    expect(canTransitionAutomation("paused", "active")).toBe(true);
    expect(canTransitionAutomation("draft", "paused")).toBe(false);
    expect(canTransitionAutomation("archived", "active")).toBe(false);
  });
});

describe("recipients and keywords (Property 2, 3)", () => {
  it("an athlete is a recipient from their 18th birthday", () => {
    const on = new Date("2026-10-04T12:00:00Z");
    expect(isAdult("2008-10-04", on)).toBe(true);
    expect(isAdult("2008-10-05", on)).toBe(false);
  });

  it("detects English and Arabic opt-out keywords as whole messages", () => {
    for (const k of ["STOP", " stop ", "Stop.", "إيقاف", "توقف", "الغاء", "unsubscribe"])
      expect(isStopKeyword(k), k).toBe(true);
    for (const k of ["please stop the noise", "go", "توقفوا عن"])
      expect(isStopKeyword(k), k).toBe(false);
  });

  it("WhatsApp is a campaign channel after SMS, and an unknown channel is not (2.7)", () => {
    expect(MARKETING_CHANNELS).toEqual(["email", "push", "in_app", "sms", "whatsapp"]);
    expect(isMarketingChannel("whatsapp")).toBe(true);
    expect(isMarketingChannel("telegram")).toBe(false);
  });

  it("buckets audience sizes for analytics", () => {
    expect([1, 2, 50, 51, 200, 201, 1000, 1001].map(audienceBucket)).toEqual([
      "1",
      "2_50",
      "2_50",
      "51_200",
      "51_200",
      "201_1000",
      "201_1000",
      "1000_plus",
    ]);
  });
});

describe("notifications: the second consent layer (Property 1)", () => {
  const now = new Date("2026-10-05T10:00:00Z");
  const intent = notificationIntent("marketing", "promotion", {
    dedupeKey: "mkt:1",
    recipientUserId: "usr_1",
    title: "Open day",
    body: "Saturday",
    createdAt: now.toISOString(),
    channels: ["email", "sms"],
    data: { campaignId: "mca_1" },
  });

  it("skips every marketing channel without consent and sends consented ones", () => {
    const prefs = defaultPreference("usr_1");
    const none = shouldDeliver(intent, prefs, now, {});
    expect(none.decisions.filter((d) => d.action !== "skip")).toEqual([]);
    expect(none.decisions.find((d) => d.channel === "email")?.reason).toBe("no_consent");
    const some = shouldDeliver(intent, prefs, now, {
      marketingConsent: { email: true, sms: true },
      channelAvailable: { sms: true },
    });
    expect(some.decisions.filter((d) => d.action === "send").map((d) => d.channel)).toEqual([
      "email",
      "sms",
    ]);
    const noSms = shouldDeliver(intent, prefs, now, {
      marketingConsent: { email: true, sms: true },
    });
    expect(noSms.decisions.find((d) => d.channel === "sms")?.reason).toBe("channel_unavailable");
  });
});

describe("email blocks", () => {
  it("valid blocks pass validation", () => {
    const blocks: EmailBlock[] = [
      { t: "heading", text: "Welcome {{first_name}}" },
      { t: "text", text: "Hello there" },
      { t: "button", label: "Click me", url: "https://example.com" },
      { t: "image", url: "https://example.com/img.png", alt: "An image" },
      { t: "divider" },
    ];
    expect(validateBlocks(blocks)).toEqual([]);
    const content = {
      default: { en: { body: "", blocks } },
    };
    expect(validateContent(content)).toEqual([]);
  });

  it("31 blocks fail (max 30)", () => {
    const blocks: EmailBlock[] = Array.from({ length: 31 }, () => ({ t: "divider" }) as const);
    expect(validateBlocks(blocks)).toContain("too many blocks (max 30)");
  });

  it("http: and javascript: URLs fail (https: only)", () => {
    const blocks1: EmailBlock[] = [{ t: "button", label: "x", url: "http://example.com" }];
    expect(validateBlocks(blocks1)).toContain("block 1: URL must be https");
    const blocks2: EmailBlock[] = [{ t: "button", label: "x", url: "javascript:alert(1)" }];
    const blocks3: EmailBlock[] = [
      { t: "image", url: "https://example.com/{{first_name}}.png", alt: "x" },
    ];
    const blocks4: EmailBlock[] = [{ t: "image", url: "http://example.com/a.png", alt: "x" }];
    expect(validateBlocks(blocks3).join()).toMatch(/can't contain personalisation/);
    expect(validateBlocks(blocks4).join()).toMatch(/https/);
    expect(validateBlocks(blocks2)).toContain("block 1: URL must be https");
  });

  it("image without alt fails (accessibility)", () => {
    const blocks: EmailBlock[] = [{ t: "image", url: "https://example.com/img.png", alt: "" }];
    const problems = validateBlocks(blocks);
    expect(problems.some((p) => p.includes("alt text is required"))).toBe(true);
  });

  it("unknown block type fails", () => {
    const blocks = [{ t: "video" }] as unknown as EmailBlock[];
    expect(validateBlocks(blocks)).toContain("block 1: unknown block type");
  });

  it("unknown {{child_name}} placeholder fails", () => {
    const blocks: EmailBlock[] = [{ t: "heading", text: "Dear {{child_name}}" }];
    expect(validateBlocks(blocks)).toContain(
      "block 1: {{child_name}} is not a personalisation field",
    );
  });

  it("personaliseBlocks fills {{first_name}}", () => {
    const blocks: EmailBlock[] = [
      { t: "heading", text: "Welcome {{first_name}}" },
      { t: "text", text: "From {{academy_name}}" },
      { t: "button", label: "Hi {{first_name}}", url: "https://example.com" },
      { t: "image", url: "https://example.com/img.png", alt: "{{first_name}}'s photo" },
    ];
    const result = personaliseBlocks(blocks, { first_name: "Huda", academy_name: "Elite" });
    expect(result[0]).toEqual({ t: "heading", text: "Welcome Huda" });
    expect(result[1]).toEqual({ t: "text", text: "From Elite" });
    expect(result[2]).toEqual({ t: "button", label: "Hi Huda", url: "https://example.com" });
    expect(result[3]).toEqual({
      t: "image",
      url: "https://example.com/img.png",
      alt: "Huda's photo",
    });
  });
});
