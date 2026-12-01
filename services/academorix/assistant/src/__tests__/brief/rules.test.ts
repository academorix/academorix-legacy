import { describe, expect, it } from "vitest";

import {
  BRIEF_CHANNELS,
  BRIEF_SENDABLE_CHANNELS,
  BRIEF_CHILDREN_MAX,
  BRIEF_COUNT_MAX,
  BRIEF_READ_REPLY,
  BRIEF_STOP_REPLY,
  BRIEF_TEXT_MAX,
  BRIEF_WORDS,
  LINKED_CHANNELS,
  briefChildren,
  briefDeliveryChannels,
  briefDue,
  briefFacts,
  briefGate,
  briefHasContent,
  briefIntents,
  briefPrompt,
  briefReply,
  briefSections,
  briefStopHash,
  briefStopUrl,
  briefTextProblems,
  briefWhatsAppPlan,
  channelAvailability,
  daySessionsOf,
  formatBriefTime,
  invoiceCountsOf,
  isBriefStopToken,
  localClock,
  localDayBounds,
  newBriefStopToken,
  parseBriefSchedule,
  parseBriefTime,
  validTimeZone,
  type BriefExtraChannel,
  type BriefFacts,
  type BriefLocale,
  type BriefProfile,
} from "../../modules/ai_consent/functions/brief/rules";

/*
 * The morning brief's pure rules (ACA-2736, HIGH): opt-in time and zone, the due window, each
 * role's sections, the gates (switch off, minors, permissions, AI off), consent (a child without an
 * AI yes is a count, never a name), the facts allow-list, the text check, the opt-out link, the
 * notifications (the push never names anyone) and WhatsApp (the template carries the date only).
 */

const EN: BriefLocale = "en";
const LOCALES: readonly BriefLocale[] = ["en", "ar", "ru"];

const NOBODY: BriefProfile = {
  staff: false,
  family: false,
  athlete: false,
  coach: false,
  owner: false,
  finance: false,
};

describe("the time a person chooses", () => {
  it("takes quarter hours between 05:00 and 21:45 only", () => {
    expect(parseBriefTime("07:30")).toBe(450);
    expect(parseBriefTime("05:00")).toBe(300);
    expect(parseBriefTime("21:45")).toBe(1305);
    for (const bad of ["07:10", "04:45", "22:00", "24:00", "7:30", "07:30:00", "", null, 450])
      expect(parseBriefTime(bad)).toBeNull();
    expect(formatBriefTime(450)).toBe("07:30");
  });

  it("takes only IANA zones this runtime knows", () => {
    expect(validTimeZone("Asia/Dubai")).toBe(true);
    expect(validTimeZone("America/Argentina/Buenos_Aires")).toBe(true);
    expect(validTimeZone("UTC")).toBe(true);
    for (const bad of ["Mars/Olympus", "../etc/passwd", "Asia/Dubai\n", "x".repeat(65), 4, null])
      expect(validTimeZone(bad)).toBe(false);
  });

  it("reads the wall clock and the local day in the person's zone, DST days included", () => {
    expect(localClock(new Date("2026-11-30T03:30:00Z"), "Asia/Dubai")).toEqual({
      date: "2026-11-30",
      minutes: 7 * 60 + 30,
    });
    expect(localClock(new Date("2026-11-30T03:30:00Z"), "America/New_York")).toEqual({
      date: "2026-11-29",
      minutes: 22 * 60 + 30,
    });
    const dubai = localDayBounds("2026-11-30", "Asia/Dubai");
    expect(dubai.from.toISOString()).toBe("2026-11-29T20:00:00.000Z");
    expect(dubai.to.toISOString()).toBe("2026-11-30T20:00:00.000Z");
    // London springs forward on 29 March 2026: a 23-hour day.
    const spring = localDayBounds("2026-03-29", "Europe/London");
    expect(spring.from.toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(spring.to.toISOString()).toBe("2026-03-29T23:00:00.000Z");
  });

  it("is due from its time for three hours, never before", () => {
    expect(briefDue(450, { minutes: 449 })).toBe(false);
    expect(briefDue(450, { minutes: 450 })).toBe(true);
    expect(briefDue(450, { minutes: 450 + 179 })).toBe(true);
    expect(briefDue(450, { minutes: 450 + 180 })).toBe(false);
  });
});

describe("the schedule from a request", () => {
  it("keeps the extra channels in a fixed order, once each; in_app is implied", () => {
    const r = parseBriefSchedule({
      time: "06:45",
      timeZone: "Asia/Dubai",
      channels: ["telegram", "in_app", "email", "email"],
      locale: "ar",
    });
    expect(r).toEqual({
      ok: true,
      schedule: {
        minutes: 405,
        timeZone: "Asia/Dubai",
        channels: ["email", "telegram"],
        locale: "ar",
      },
    });
  });

  it("refuses a bad time, zone, channel (Apple sends nothing proactive) or language by code", () => {
    const base = { time: "07:00", timeZone: "Asia/Dubai", channels: [], locale: "en" };
    expect(parseBriefSchedule({ ...base, time: "07:05" })).toEqual({
      ok: false,
      code: "assistant_brief_time_invalid",
    });
    expect(parseBriefSchedule({ ...base, timeZone: "Nowhere/Land" })).toEqual({
      ok: false,
      code: "assistant_brief_time_zone_invalid",
    });
    expect(parseBriefSchedule({ ...base, channels: ["apple"] })).toEqual({
      ok: false,
      code: "assistant_brief_channel_invalid",
    });
    expect(parseBriefSchedule({ ...base, channels: "email" })).toEqual({
      ok: false,
      code: "assistant_brief_channel_invalid",
    });
    expect(parseBriefSchedule({ ...base, locale: "fr" })).toEqual({
      ok: false,
      code: "assistant_brief_locale_invalid",
    });
    expect(parseBriefSchedule({ ...base, locale: undefined })).toMatchObject({
      ok: true,
      schedule: { locale: "en", channels: [] },
    });
    expect(BRIEF_CHANNELS).not.toContain("apple");
  });

  it("a channel needs its academy ceiling and the person's live link, email too", () => {
    const allOn = { email: true, whatsapp: true, telegram: true };
    expect(LINKED_CHANNELS).toEqual(["email", "whatsapp", "telegram"]);
    expect(channelAvailability(allOn, new Set())).toEqual({
      email: "not_linked",
      whatsapp: "not_linked",
      telegram: "not_linked",
    });
    expect(channelAvailability(allOn, new Set(["email"]))).toMatchObject({ email: null });
    expect(
      channelAvailability({ email: false, whatsapp: true, telegram: true }, new Set(["email"])),
    ).toMatchObject({ email: "flag_off" });
  });

  it("WhatsApp and Telegram stay closed, linked or not, until their adapters can send", () => {
    const allOn = { email: true, whatsapp: true, telegram: true };
    expect(BRIEF_SENDABLE_CHANNELS).toEqual(["email"]);
    expect(channelAvailability(allOn, new Set(["email", "whatsapp", "telegram"]))).toEqual({
      email: null,
      whatsapp: "not_linked",
      telegram: "not_linked",
    });
    // Once an adapter sends (a later build adds it to the sendable list), its link opens it.
    expect(channelAvailability(allOn, new Set(["telegram"]), ["email", "telegram"])).toEqual({
      email: "not_linked",
      whatsapp: "not_linked",
      telegram: null,
    });
    expect(
      channelAvailability(
        { email: false, whatsapp: false, telegram: true },
        new Set(["telegram"]),
        ["telegram"],
      ),
    ).toEqual({ email: "flag_off", whatsapp: "flag_off", telegram: null });
  });
});

describe("the split (CTO 30 Nov): in-app and email only", () => {
  const bools = [false, true];
  const linkSets: BriefExtraChannel[][] = [
    [],
    ["email"],
    ["whatsapp"],
    ["telegram"],
    ["whatsapp", "telegram"],
    ["email", "whatsapp", "telegram"],
  ];

  it("WhatsApp and Telegram can't be chosen with any academy switch or link and yes", () => {
    for (const email of bools)
      for (const whatsapp of bools)
        for (const telegram of bools)
          for (const set of linkSets) {
            const o = channelAvailability({ email, whatsapp, telegram }, new Set(set));
            expect(o.whatsapp).not.toBeNull();
            expect(o.telegram).not.toBeNull();
            // Email: exactly its ceiling and the person's link with their yes.
            expect(o.email === null).toBe(email && set.includes("email"));
          }
  });

  it("a request naming WhatsApp or Telegram parses, so the availability check is what refuses it", () => {
    for (const c of ["whatsapp", "telegram"]) {
      const parsed = parseBriefSchedule({
        time: "07:30",
        timeZone: "Asia/Dubai",
        channels: ["email", c],
        locale: "en",
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;
      const allOn = { email: true, whatsapp: true, telegram: true };
      const o = channelAvailability(allOn, new Set(["email", "whatsapp", "telegram"]));
      // The api refuses a schedule when any chosen channel is unavailable.
      expect(parsed.schedule.channels.some((x) => o[x] !== null)).toBe(true);
    }
  });

  it("no gate answer ever sends a brief to WhatsApp or Telegram", () => {
    for (const g of [
      null,
      { allowed: true, withheld: 0 },
      { allowed: false, withheld: 0 },
      { allowed: true, withheld: 2 },
    ])
      expect(briefDeliveryChannels(g).every((c) => c === "in_app" || c === "email")).toBe(true);
  });
});

describe("where one brief goes", () => {
  it("the app always; email only through the channel gate and with no child withheld", () => {
    expect(briefDeliveryChannels(null)).toEqual(["in_app"]);
    expect(briefDeliveryChannels({ allowed: true, withheld: 0 })).toEqual(["in_app", "email"]);
    expect(briefDeliveryChannels({ allowed: false, withheld: 0 })).toEqual(["in_app"]);
    expect(briefDeliveryChannels({ allowed: true, withheld: 1 })).toEqual(["in_app"]);
  });
});

describe("what each role's brief covers", () => {
  it("owners and admins: invoices, trials, sessions, absences, expiring credentials", () => {
    expect(briefSections({ ...NOBODY, owner: true, staff: true })).toEqual([
      "unpaid_invoices",
      "trials_today",
      "sessions_today",
      "absences_today",
      "expiring_credentials",
    ]);
  });

  it("others: what their role covers; nobody: no brief", () => {
    expect(briefSections({ ...NOBODY, finance: true, staff: true })).toEqual([
      "unpaid_invoices",
      "trials_today",
      "sessions_today",
    ]);
    expect(briefSections({ ...NOBODY, coach: true, staff: true })).toEqual([
      "trials_today",
      "sessions_today",
      "registers_to_take",
    ]);
    expect(briefSections({ ...NOBODY, family: true })).toEqual([
      "children_today",
      "family_invoices",
    ]);
    expect(briefSections({ ...NOBODY, athlete: true })).toEqual(["my_sessions_today"]);
    expect(briefSections(NOBODY)).toEqual([]);
  });

  it("gates in order: no role, a minor, AI permissions off, AI off for the academy", () => {
    const ok = { sections: 3, minor: false, permitted: true, aiOn: true };
    expect(briefGate(ok)).toBeNull();
    expect(briefGate({ ...ok, sections: 0, minor: true })).toBe("not_eligible");
    expect(briefGate({ ...ok, minor: true, permitted: false })).toBe("minor");
    expect(briefGate({ ...ok, permitted: false, aiOn: false })).toBe("not_permitted");
    expect(briefGate({ ...ok, aiOn: false })).toBe("ai_off");
  });
});

describe("children and consent", () => {
  it("names a child only with a current AI yes; everyone else is a count", () => {
    const kids = [
      { id: "ath_1", firstName: "Maya Al Noor" },
      { id: "ath_2", firstName: "Omar" },
      { id: "ath_3", firstName: "Lina" },
    ];
    const r = briefChildren(kids, new Set(["ath_1", "ath_3"]));
    expect(r.named.map((n) => n.firstName)).toEqual(["Maya", "Lina"]);
    expect(r.withheld).toBe(1);
    expect(JSON.stringify(r.named.map((n) => n.firstName))).not.toContain("Omar");
  });

  it("no consent at all: nobody named, all counted", () => {
    const r = briefChildren([{ id: "ath_1", firstName: "Maya" }], new Set());
    expect(r).toEqual({ named: [], withheld: 1 });
  });

  it("a name that isn't a plain first name, or past the cap, is a count", () => {
    const many = Array.from({ length: BRIEF_CHILDREN_MAX + 2 }, (_, i) => ({
      id: `ath_${i}`,
      firstName: i === 0 ? "<b>x</b>" : `Kid${String.fromCharCode(97 + i)}`,
    }));
    const r = briefChildren(many, new Set(many.map((k) => k.id)));
    expect(r.named).toHaveLength(BRIEF_CHILDREN_MAX);
    expect(r.withheld).toBe(2);
    expect(r.named.some((n) => n.firstName.includes("<"))).toBe(false);
  });
});

describe("the facts the model may see", () => {
  it("are rebuilt from an allow-list: numbers capped, times checked, nothing else survives", () => {
    const planted = {
      date: "2026-11-30",
      unpaidInvoices: { open: 7, overdue: 900, payer: "Sara Haddad", amount: 120000 },
      sessionsToday: { count: 3, firstAt: "16:00", venue: "Pitch 2" },
      absencesToday: { staffAway: 2, kind: "sick" },
      expiringCredentials: { staff: -4 },
      children: [{ firstName: "Maya", sessionsToday: 1, firstAt: "25:99", lastName: "Haddad" }],
      note: "call me on +971 50 123 4567",
    };
    const f = briefFacts(planted);
    expect(f).toEqual({
      date: "2026-11-30",
      unpaidInvoices: { open: 7, overdue: BRIEF_COUNT_MAX },
      sessionsToday: { count: 3, firstAt: "16:00" },
      absencesToday: { staffAway: 2 },
      expiringCredentials: { staff: 0 },
      children: [{ firstName: "Maya", sessionsToday: 1, firstAt: null }],
    });
    const json = JSON.stringify(f);
    for (const leak of ["Sara", "Haddad", "120000", "Pitch", "sick", "971", "note"])
      expect(json).not.toContain(leak);
  });

  it("there is something to say only when a fact isn't zero", () => {
    expect(briefHasContent({ date: "2026-11-30" })).toBe(false);
    expect(
      briefHasContent({ date: "2026-11-30", sessionsToday: { count: 0, firstAt: null } }),
    ).toBe(false);
    expect(
      briefHasContent({
        date: "2026-11-30",
        children: [{ firstName: "Maya", sessionsToday: 0, firstAt: null }],
      }),
    ).toBe(false);
    expect(briefHasContent({ date: "2026-11-30", expiringCredentials: { staff: 1 } })).toBe(true);
  });

  it("the prompt is the task and the allow-listed facts only", () => {
    const facts: BriefFacts = { date: "2026-11-30", registersToTake: { count: 2 } };
    const p = briefPrompt(facts);
    expect(p).toContain('"registersToTake":{"count":2}');
    expect(p).toContain("Name a child only by a first name given");
  });

  it("counts sessions that are on, with the first local start", () => {
    const s = (startsAt: string, status = "scheduled", kind = "training") => ({
      event: { startsAt, status, kind },
    });
    expect(
      daySessionsOf(
        [
          s("2026-11-30T14:00:00Z"),
          s("2026-11-30T12:30:00Z", "cancelled"),
          s("2026-11-30T13:00:00Z"),
        ],
        "Asia/Dubai",
      ),
    ).toEqual({ count: 2, firstAt: "17:00" });
    expect(daySessionsOf([], "Asia/Dubai")).toEqual({ count: 0, firstAt: null });
  });

  it("counts open invoices with something due, and the overdue ones", () => {
    const i = (status: string, dueOn: string | null, amountMinor: number) => ({
      status,
      dueOn,
      amountDue: { amountMinor },
    });
    expect(
      invoiceCountsOf(
        [
          i("issued", "2026-11-20", 5000),
          i("overdue", "2026-11-01", 100),
          i("partially_paid", "2026-12-05", 100),
          i("paid", "2026-11-01", 0),
          i("issued", null, 100),
          i("void", "2026-11-01", 100),
        ],
        "2026-11-30",
      ),
    ).toEqual({ open: 4, overdue: 2 });
  });
});

describe("the brief's text", () => {
  it("never goes with a contact detail, empty, or over-long", () => {
    expect(briefTextProblems("Good morning. 3 sessions today, the first at 16:00.")).toEqual([]);
    expect(briefTextProblems("Call +971 50 123 4567")).toEqual(["contact_detail"]);
    expect(briefTextProblems("Write to coach@example.com")).toEqual(["contact_detail"]);
    expect(briefTextProblems("   ")).toEqual(["empty"]);
    expect(briefTextProblems("a".repeat(BRIEF_TEXT_MAX + 1))).toEqual(["too_long"]);
  });
});

describe("the opt-out link", () => {
  it("a token is 256 random bits; only its hash is kept", () => {
    const t = newBriefStopToken();
    expect(isBriefStopToken(t)).toBe(true);
    expect(newBriefStopToken()).not.toBe(t);
    const h = briefStopHash(t);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(t.slice(3, 20));
    for (const bad of ["", "bs.short", `xx.${t.slice(3)}`, `${t}x`, 42])
      expect(isBriefStopToken(bad)).toBe(false);
  });

  it("opens the signed-in page on an https origin (or localhost) only", () => {
    const t = newBriefStopToken();
    expect(briefStopUrl("https://app.academorix.com", t)).toBe(
      `https://app.academorix.com/ai/brief/stop?t=${encodeURIComponent(t)}`,
    );
    expect(briefStopUrl("http://localhost:5173", t)).toContain(
      "http://localhost:5173/ai/brief/stop",
    );
    expect(briefStopUrl("http://app.academorix.com", t)).toBeNull();
    expect(briefStopUrl("https://user:pw@app.academorix.com", t)).toBeNull();
    expect(briefStopUrl("not a url", t)).toBeNull();
    expect(briefStopUrl("https://app.academorix.com", "bs.bad")).toBeNull();
  });
});

describe("the notifications", () => {
  const base = {
    recipientUserId: "usr_1",
    locale: EN,
    date: "2026-11-30",
    draftId: "aid_1",
    text: "Good morning. Maya has training at 16:00.",
    stopUrl: "https://app.academorix.com/ai/brief/stop?t=bs.x",
    email: false,
  };

  it("the inbox keeps the text and the opt-out link; the push says only that it is ready", () => {
    const [inbox, push, ...rest] = briefIntents(base);
    expect(rest).toEqual([]);
    expect(inbox).toMatchObject({ channels: ["in_app"], title: BRIEF_WORDS.en.inboxTitle });
    expect(inbox?.body).toContain("Maya has training");
    expect(inbox?.body).toContain(`Stop these briefs: ${base.stopUrl}`);
    expect(push).toMatchObject({
      channels: ["push"],
      title: BRIEF_WORDS.en.pushTitle,
      body: BRIEF_WORDS.en.pushBody,
    });
    expect(`${push?.title} ${push?.body}`).not.toMatch(/Maya|\d/);
  });

  it("email only when chosen: a fixed subject, the text and the opt-out link", () => {
    const all = briefIntents({ ...base, email: true, locale: "ar" });
    const mail = all.find((i) => i.channels.includes("email"));
    expect(mail?.title).toBe(BRIEF_WORDS.ar.emailTitle);
    expect(mail?.title).not.toMatch(/Maya|\d/);
    expect(mail?.body).toContain(base.stopUrl);
    expect(new Set(all.map((i) => i.dedupeKey)).size).toBe(all.length);
    expect(all.every((i) => i.dedupeKey.startsWith("ai-morning-brief:2026-11-30:usr_1"))).toBe(
      true,
    );
  });

  it("every language has every fixed word", () => {
    for (const l of LOCALES) {
      const w = BRIEF_WORDS[l];
      for (const v of [
        w.inboxTitle,
        w.pushTitle,
        w.pushBody,
        w.emailTitle,
        w.stopped,
        w.already,
        w.closed,
      ])
        expect(v.trim().length).toBeGreaterThan(0);
      expect(w.stopLine("U")).toContain("U");
    }
  });
});

describe("WhatsApp", () => {
  it("outside the 24-hour window: only the Utility template, its one variable the date", () => {
    const plan = briefWhatsAppPlan({
      windowOpen: false,
      text: "Maya has 2 sessions",
      date: "2026-11-30",
      locale: "en",
    });
    expect(plan).toEqual({
      mode: "template",
      template: { key: "morning_brief", params: ["November 30"], replyId: BRIEF_READ_REPLY },
    });
    expect(JSON.stringify(plan)).not.toContain("Maya");
  });

  it("inside the window (or after the reply opened it): the text with a stop button", () => {
    expect(
      briefWhatsAppPlan({ windowOpen: true, text: " Hi ", date: "2026-11-30", locale: "ru" }),
    ).toEqual({ mode: "session", text: "Hi", stopReply: BRIEF_STOP_REPLY });
  });

  it("knows its own reply ids only", () => {
    expect(briefReply(BRIEF_READ_REPLY)).toBe("read");
    expect(briefReply(BRIEF_STOP_REPLY)).toBe("stop");
    expect(briefReply("ax.b1")).toBeNull();
    expect(briefReply("yes")).toBeNull();
  });
});
