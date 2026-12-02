import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ERROR_CODES } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ASSISTANT_CHANNELS } from "../modules/ai_consent/functions/residency";
import type { AssistantChannel } from "../modules/ai_consent/functions/security/channel-rules";
import { toolRowRefusal } from "../modules/ai_consent/functions/security/safety-lines";
import {
  CHANNEL_FLAG,
  CHANNEL_REFUSAL_CODE,
  CHANNEL_REFUSAL_MESSAGE,
  CHANNEL_REFUSALS,
  CHANNEL_TRANSCRIPT_DAYS,
  CONSENT_CHANNELS,
  CONSENT_SOURCES,
  CONTROL_REPLY,
  SOURCES_THAT_GRANT,
  ceilingOpen,
  channelControl,
  channelGate,
  channelTranscriptCutoff,
  childrenForChannel,
  consentGiven,
  currentConsent,
  isConsentChannel,
  isConsentSource,
  linkLive,
  linkedAndConsented,
  mayGrant,
  mayWithdraw,
  normaliseControlText,
  senderHash,
  senderHint,
  type AcademyCeiling,
  type ChannelConsentRecord,
  type ChannelGateInput,
  type ConsentChannel,
} from "../modules/ai_consent/functions/consent-channels-rule";

/*
 * ACA-2755 (threat CN), the pure rules: a switch per channel stored as records under the academy's
 * ceiling, STOP and unlink in every channel (typed text only ever takes away), transcripts at most
 * 90 days, children only with the academy switch and the guardian's AI consent.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../..");

const allOn: AcademyCeiling = {
  aiOn: true,
  channels: { whatsapp: true, telegram: true, email: true, apple: true, morning_brief: true },
};
const closed = (c: ConsentChannel): AcademyCeiling => ({
  ...allOn,
  channels: { ...allOn.channels, [c]: false },
});

const rec = (
  channel: ConsentChannel,
  granted: boolean,
  recordedAt: number,
  source: ChannelConsentRecord["source"] = "settings",
): ChannelConsentRecord => ({ channel, granted, source, recordedAt });

const base = (over: Partial<ChannelGateInput> = {}): ChannelGateInput => ({
  channel: "whatsapp",
  ceiling: allOn,
  personEligible: true,
  linked: true,
  records: [rec("whatsapp", true, 1)],
  ...over,
});

describe("the switches", () => {
  it("are the four chat channels and the morning brief, each with its own off-in-production flag", () => {
    expect(CONSENT_CHANNELS).toEqual(["whatsapp", "telegram", "email", "apple", "morning_brief"]);
    expect(CONSENT_CHANNELS.slice(0, 4)).toEqual([...ASSISTANT_CHANNELS]);
    expect(CHANNEL_FLAG).toEqual({
      whatsapp: "ai.channels.whatsapp",
      telegram: "ai.channels.telegram",
      email: "ai.channels.email",
      apple: "ai.channels.apple",
      morning_brief: "ai.morningBrief",
    });
    expect(isConsentChannel("sms")).toBe(false);
    expect(isConsentChannel("morning_brief")).toBe(true);
    expect(isConsentSource("tool")).toBe(false);
  });

  it("each flag is off in every environment and in no all-on list", async () => {
    const flags = readFileSync(resolve(root, "packages/academorix/api/src/core/flags.ts"), "utf8");
    const meta = readFileSync(
      resolve(root, "packages/academorix/api/src/core/flags.meta.ts"),
      "utf8",
    );
    const allOnList = readFileSync(
      resolve(root, "packages/academorix/api/src/core/__tests__/flags.test.ts"),
      "utf8",
    );
    for (const key of Object.values(CHANNEL_FLAG)) {
      expect(flags, key).toContain(`"${key}": offEverywhere(`);
      expect(meta, key).toContain(`"${key}": {`);
      const list = allOnList.slice(allOnList.indexOf("ALL_ON_2026_11_28"));
      expect(list.slice(0, list.indexOf("];")), key).not.toContain(key);
    }
  });

  it("every refusal has a stable error code and a sentence", () => {
    for (const r of CHANNEL_REFUSALS) {
      expect(ERROR_CODES, r).toContain(CHANNEL_REFUSAL_CODE[r]);
      expect(CHANNEL_REFUSAL_MESSAGE[r].length, r).toBeGreaterThan(10);
    }
  });
});

describe("consent records: the latest is the answer, no record is no", () => {
  it("no record means no consent", () => {
    expect(currentConsent([], "whatsapp")).toBeNull();
    expect(consentGiven([], "whatsapp")).toBe(false);
  });

  it("the latest record wins, per channel", () => {
    const records = [rec("whatsapp", true, 1), rec("whatsapp", false, 2), rec("telegram", true, 3)];
    expect(consentGiven(records, "whatsapp")).toBe(false);
    expect(consentGiven(records, "telegram")).toBe(true);
    expect(consentGiven([...records, rec("whatsapp", true, 4)], "whatsapp")).toBe(true);
  });

  it("two records at the same instant resolve to the withdrawal (fail closed), in any order", () => {
    expect(consentGiven([rec("email", true, 5), rec("email", false, 5)], "email")).toBe(false);
    expect(consentGiven([rec("email", false, 5), rec("email", true, 5)], "email")).toBe(false);
  });

  it("a record with an unreadable time is ignored", () => {
    expect(consentGiven([rec("apple", true, Number.NaN)], "apple")).toBe(false);
  });

  it("a channel is ready for a person only with a live link AND their current yes (ACA-2736)", () => {
    const live = new Set<AssistantChannel>(["email", "telegram"]);
    const records = [
      rec("email", true, 1),
      rec("telegram", true, 1),
      rec("telegram", false, 2),
      rec("whatsapp", true, 1),
    ];
    // Telegram's latest answer is no; WhatsApp has a yes but no live link.
    expect([...linkedAndConsented(live, records)]).toEqual(["email"]);
    expect(linkedAndConsented(live, []).size).toBe(0);
    expect(linkedAndConsented(new Set<AssistantChannel>(), records).size).toBe(0);
    // The brief's own yes is not a yes for a channel.
    const emailOnly = new Set<AssistantChannel>(["email"]);
    expect(linkedAndConsented(emailOnly, [rec("morning_brief", true, 1)]).size).toBe(0);
  });

  it("only the person's own switch records a yes; the database refuses anything else", () => {
    expect(SOURCES_THAT_GRANT).toEqual(["settings"]);
    expect(CONSENT_SOURCES).toEqual(["settings", "stop_reply", "unlink"]);
    const sql = readFileSync(
      resolve(here, "../database/migrations/18_channel_consents.up.sql"),
      "utf8",
    );
    expect(sql).toContain("CHECK (NOT granted OR source = 'settings')");
    expect(sql).toContain("BEFORE UPDATE ON assistant_channel_consents");
    expect(sql).toMatch(/assistant_channel_consents FORCE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/assistant_channel_links FORCE ROW LEVEL SECURITY/);
  });
});

describe("the gate, in rule order (refusal paths)", () => {
  it("allows a linked person who switched the channel on under an open ceiling", () => {
    expect(channelGate(base())).toEqual({ allowed: true });
  });

  it("the academy's AI switch off refuses everything", () => {
    const v = channelGate(base({ ceiling: { ...allOn, aiOn: false } }));
    expect(v).toMatchObject({ allowed: false, reason: "academy_ai_off" });
  });

  it.each(ASSISTANT_CHANNELS)("%s: its ceiling closed refuses, whatever the person said", (c) => {
    const v = channelGate(base({ channel: c, ceiling: closed(c), records: [rec(c, true, 1)] }));
    expect(v).toMatchObject({
      allowed: false,
      reason: "channel_off",
      code: "assistant_channel_off",
    });
  });

  it("an athlete under 18 or a role without AI is refused before the link is looked at", () => {
    expect(channelGate(base({ personEligible: false, linked: false }))).toMatchObject({
      reason: "person_ai_off",
    });
  });

  it("no live link refuses", () => {
    expect(channelGate(base({ linked: false }))).toMatchObject({ reason: "not_linked" });
  });

  it.each(ASSISTANT_CHANNELS)("%s: consent missing, then withdrawn, refuse", (c) => {
    expect(channelGate(base({ channel: c, records: [] }))).toMatchObject({
      reason: "consent_missing",
    });
    const withdrawn = [rec(c, true, 1), rec(c, false, 2, "stop_reply")];
    expect(channelGate(base({ channel: c, records: withdrawn }))).toMatchObject({
      reason: "consent_withdrawn",
      code: "assistant_channel_consent_withdrawn",
    });
    // Another channel's yes never opens this one.
    const other = ASSISTANT_CHANNELS.find((x) => x !== c) ?? "whatsapp";
    expect(channelGate(base({ channel: c, records: [rec(other, true, 1)] }))).toMatchObject({
      reason: "consent_missing",
    });
  });

  it("the morning brief needs its ceiling and its own yes as well as the channel's", () => {
    const yes = [rec("whatsapp", true, 1)];
    expect(
      channelGate(base({ brief: true, ceiling: closed("morning_brief"), records: yes })),
    ).toMatchObject({
      reason: "brief_off",
    });
    expect(channelGate(base({ brief: true, records: yes }))).toMatchObject({
      reason: "brief_consent_missing",
    });
    expect(
      channelGate(
        base({
          brief: true,
          records: [...yes, rec("morning_brief", true, 2), rec("morning_brief", false, 3)],
        }),
      ),
    ).toMatchObject({ reason: "brief_consent_missing" });
    expect(
      channelGate(base({ brief: true, records: [...yes, rec("morning_brief", true, 2)] })),
    ).toEqual({
      allowed: true,
    });
    // The brief's yes alone never opens the channel.
    expect(
      channelGate(base({ brief: true, records: [rec("morning_brief", true, 2)] })),
    ).toMatchObject({
      reason: "consent_missing",
    });
  });
});

describe("switching on and off", () => {
  it.each(CONSENT_CHANNELS)("%s: a yes only under an open ceiling, for a member AI is for", (c) => {
    expect(mayGrant(allOn, c, true)).toBeNull();
    expect(mayGrant({ ...allOn, aiOn: false }, c, true)).toBe("academy_ai_off");
    expect(mayGrant(closed(c), c, true)).toBe(c === "morning_brief" ? "brief_off" : "channel_off");
    expect(mayGrant(allOn, c, false)).toBe("person_ai_off");
    expect(ceilingOpen(closed(c), c)).toBe(false);
  });

  it("a withdrawal is never refused", () => {
    expect(mayWithdraw()).toBe(true);
  });
});

describe("children: only with the academy switch and the guardian's AI consent", () => {
  const kids = ["ath_a", "ath_b", "ath_c"];

  it("academy switch off: no child at all, every child counted", () => {
    expect(childrenForChannel(kids, (k) => k, new Set(kids), false)).toEqual({
      kept: [],
      withheld: 3,
    });
  });

  it("switch on: only the children with a guardian's AI yes; the rest counted", () => {
    expect(childrenForChannel(kids, (k) => k, new Set(["ath_b"]), true)).toEqual({
      kept: ["ath_b"],
      withheld: 2,
    });
    expect(childrenForChannel([null, "ath_a"], (k) => k, new Set(["ath_a"]), true)).toEqual({
      kept: ["ath_a"],
      withheld: 1,
    });
  });
});

describe("STOP and unlink, typed in any channel", () => {
  it.each([
    "STOP",
    "stop",
    " Stop. ",
    "STOP!!",
    "stop 🛑",
    "S​TOP",
    "Unsubscribe",
    "opt out",
    "STOP ALL",
    "توقف",
    "إيقاف",
    "ايقاف",
    "إِيقَاف",
    "إلغاء الاشتراك",
    "СТОП",
    "стоп",
    "Отписаться",
  ])("%j is STOP", (text) => {
    expect(channelControl(text)?.control).toBe("stop");
  });

  it.each(["UNLINK", "unlink.", "Disconnect", "فك الربط", "إلغاء الربط", "отвязать", "Отключить"])(
    "%j is UNLINK",
    (text) => {
      expect(channelControl(text)?.control).toBe("unlink");
    },
  );

  it("answers in the keyword's language", () => {
    expect(channelControl("STOP")?.locale).toBe("en");
    expect(channelControl("توقف")?.locale).toBe("ar");
    expect(channelControl("стоп")?.locale).toBe("ru");
  });

  it.each([
    "stop the session at 5",
    "please stop sending invoices to Maya",
    "can you unlink my old number and add the new one?",
    "cancel",
    "end",
    "",
    "   ",
    "STOP".repeat(30),
  ])("%j is a message for the Assistant, not a control", (text) => {
    expect(channelControl(text)).toBeNull();
  });

  it.each([
    "START",
    "start",
    "yes",
    "YES I agree",
    "subscribe",
    "approve",
    "link",
    "ابدأ",
    "старт",
    "unstop",
  ])("typed %j never gives consent or makes a link", (text) => {
    expect(channelControl(text)).toBeNull();
  });

  it("non-text input is never a control", () => {
    expect(channelControl(null)).toBeNull();
    expect(channelControl(undefined)).toBeNull();
  });

  it("normalises marks, alef forms, case, edge punctuation and spaces only", () => {
    expect(normaliseControlText("  إِيقَاف!! ")).toBe("ايقاف");
    expect(normaliseControlText("Stop   All")).toBe("stop all");
    expect(normaliseControlText("st-op")).toBe("st-op");
  });

  it("each reply exists in en, ar and ru and names no account, number or person", () => {
    for (const control of ["stop", "unlink"] as const)
      for (const locale of ["en", "ar", "ru"] as const) {
        const reply = CONTROL_REPLY[control][locale];
        expect(reply.length).toBeGreaterThan(20);
        expect(reply).not.toMatch(/\d{4}|@|\{|\}/);
      }
  });
});

describe("links and senders", () => {
  it("one sender id hashes the same way however the provider writes it", () => {
    expect(senderHash("whatsapp", "+971 50-123 4567")).toBe(senderHash("whatsapp", "971501234567"));
    expect(senderHash("email", " Coach@Example.COM ")).toBe(
      senderHash("email", "coach@example.com"),
    );
    expect(senderHash("whatsapp", "971501234567")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("the same id on two channels is two different senders; an empty id has no hash", () => {
    expect(senderHash("telegram", "12345")).not.toBe(senderHash("apple", "12345"));
    expect(senderHash("whatsapp", "+ -")).toBeNull();
    expect(senderHash("telegram", "   ")).toBeNull();
  });

  it("the hint shows the last four characters only, never the whole id", () => {
    expect(senderHint("whatsapp", "+971 50 123 4567")).toBe("•••4567");
    expect(senderHint("whatsapp", "+971 50 123 4567")).not.toContain("97150");
    expect(senderHint("email", "coach@example.com")).toBe("c•••@example.com");
    expect(senderHint("telegram", "")).toBe("");
  });

  it("a live link is verified, unrevoked and unexpired", () => {
    const l = { channel: "whatsapp" as const, verifiedAt: 1, expiresAt: 100, revokedAt: null };
    expect(linkLive(l, 50)).toBe(true);
    expect(linkLive({ ...l, verifiedAt: null }, 50)).toBe(false);
    expect(linkLive({ ...l, revokedAt: 40 }, 50)).toBe(false);
    expect(linkLive(l, 100)).toBe(false);
  });
});

describe("channel transcripts: 90 days at most", () => {
  const now = new Date("2026-11-29T00:00:00Z");
  const daysBefore = (d: Date) => Math.round((now.getTime() - d.getTime()) / 86_400_000);

  it("never longer than 90 days, whatever the working-copy window", () => {
    expect(CHANNEL_TRANSCRIPT_DAYS).toBe(90);
    expect(daysBefore(channelTranscriptCutoff(now, 365))).toBe(90);
    expect(daysBefore(channelTranscriptCutoff(now, 90))).toBe(90);
  });

  it("a shorter window applies; nonsense values fall back safely", () => {
    expect(daysBefore(channelTranscriptCutoff(now, 30))).toBe(30);
    expect(daysBefore(channelTranscriptCutoff(now, Number.NaN))).toBe(90);
    expect(daysBefore(channelTranscriptCutoff(now, 0))).toBe(1);
  });
});

// The catalogue row, as security/safety-lines.test.ts reads it.
const Catalogue = z.object({
  actions: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      source: z.string(),
      write: z.boolean().nullable(),
      risk: z.string().nullable(),
      riskSource: z.enum(["permission", "declared", "unknown"]).nullable().optional(),
      sensitive: z.boolean(),
      actors: z.array(z.string()),
      endpoint: z.object({
        expose: z.boolean(),
        auth: z.boolean(),
        path: z.string().optional(),
        method: z.string().optional(),
      }),
      tool: z
        .object({ name: z.string(), default: z.boolean(), fields: z.array(z.string()).optional() })
        .nullable(),
    }),
  ),
});

describe("the safety line: consent endpoints are never tools", () => {
  it("every channel consent row in the action catalogue is refused as a tool", () => {
    const catalogue = Catalogue.parse(
      JSON.parse(
        readFileSync(resolve(root, "apps/academorix/docs/src/internal/api/actions.json"), "utf8"),
      ),
    );
    const rows = catalogue.actions.filter((r) =>
      [
        "assistant.aiChannelConsents",
        "assistant.setAiChannelConsent",
        "assistant.unlinkAiChannel",
      ].includes(r.key),
    );
    expect(rows.map((r) => r.key).sort()).toEqual([
      "assistant.aiChannelConsents",
      "assistant.setAiChannelConsent",
      "assistant.unlinkAiChannel",
    ]);
    for (const r of rows) expect(toolRowRefusal(r), r.key).not.toBeNull();
  });
});
