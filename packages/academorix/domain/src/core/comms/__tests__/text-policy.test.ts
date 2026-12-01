import { describe, expect, it } from "vitest";

import {
  NON_SUPPRESSIBLE_KINDS,
  QUIET_HOURS_GOVERNED_KINDS,
  TEXT_POLICY,
  categoryTextChannels,
  quietHoursGoverned,
  textRule,
} from "../notification-policy";
import {
  NOTIFICATION_CATEGORIES,
  defaultMatrix,
  defaultPreference,
  isMandatory,
  shouldDeliver,
  type DeliveryContext,
  type NotificationChannel,
  type NotificationIntent,
  type Preference,
} from "../notifications";

/*
 * FOLLOWUP-G (SMS / WhatsApp per kind) and FOLLOWUP-B (the academy's "Urgent account notices
 * ignore quiet hours" setting): the policy table and how shouldDeliver applies it.
 */

const U = "usr_1";
const bare = (key: string, over: Partial<NotificationIntent> = {}): NotificationIntent => {
  const [category, kind] = key.split(".");
  return {
    category,
    kind,
    dedupeKey: `${key}:1`,
    recipientUserId: U,
    title: "t",
    body: "b",
    createdAt: "2026-09-28T10:00:00Z",
    data: {},
    ...over,
  } as unknown as NotificationIntent;
};

const TEXT_ON = { sms: true, whatsapp: true };
// 20:00 UTC = 00:00 Dubai (inside the default 22:00 – 07:00 quiet hours); 12:00 UTC = 16:00.
const NIGHT = new Date("2026-09-28T20:00:00Z");
const DAY = new Date("2026-09-28T12:00:00Z");

/** Every text cell on, so only the policy decides. */
const textOn = (): Preference => {
  const p = defaultPreference(U);
  for (const c of NOTIFICATION_CATEGORIES)
    p.matrix[c] = { ...p.matrix[c], sms: true, whatsapp: true };
  return p;
};

const decide = (i: NotificationIntent, ctx: DeliveryContext, p = textOn(), now = DAY) =>
  Object.fromEntries(
    shouldDeliver(i, p, now, { channelAvailable: TEXT_ON, ...ctx }).decisions.map((d) => [
      d.channel,
      d,
    ]),
  ) as Record<NotificationChannel, ReturnType<typeof shouldDeliver>["decisions"][number]>;

const URGENT = [
  "safeguarding.concern_raised",
  "safeguarding.emergency_alert",
  "safeguarding.pickup_notice",
  "staff.incident_reported_staff",
  "account.new_sign_in",
];

describe("the SMS / WhatsApp policy table", () => {
  it("urgent / safety kinds: SMS as the fallback only, WhatsApp never", () => {
    for (const key of URGENT) {
      expect(textRule(bare(key), "sms"), key).toBe("fallback");
      expect(textRule(bare(key), "whatsapp"), key).toBe("never");
    }
    for (const [key, p] of Object.entries(TEXT_POLICY).filter(([k]) =>
      k.startsWith("safeguarding."),
    ))
      expect(p, key).toEqual({ sms: "fallback", whatsapp: "never" });
  });

  it("mandatory billing: both channels, opt-in; invites: the academy's switch", () => {
    for (const key of ["payments.payment_failed", "payments.membership_suspended"])
      expect(TEXT_POLICY[key as keyof typeof TEXT_POLICY]).toEqual({
        sms: "opt_in",
        whatsapp: "opt_in",
      });
    expect(TEXT_POLICY["announcements.family_invite"]).toEqual({
      sms: "academy",
      whatsapp: "academy",
    });
  });

  it("everyday family notices: opt-in, off by default", () => {
    for (const key of [
      "schedule.session_changed",
      "rsvp.rsvp_reminder",
      "payments.invoice_issued",
    ]) {
      expect(textRule(bare(key), "whatsapp"), key).toBe("opt_in");
      expect(textRule(bare(key), "sms"), key).toBe("opt_in");
    }
    for (const c of ["schedule", "rsvp", "payments", "announcements", "documents"] as const) {
      expect(defaultMatrix()[c].sms, c).toBe(false);
      expect(defaultMatrix()[c].whatsapp, c).toBe(false);
    }
  });

  it("staff tasks, messages and special-category kinds never go by text; marketing keeps consent", () => {
    const never = Object.entries(TEXT_POLICY).filter(
      ([key]) =>
        (key.startsWith("staff.") && key !== "staff.incident_reported_staff") ||
        key.startsWith("messages."),
    );
    for (const [key, p] of never) expect(p, key).toEqual({ sms: "never", whatsapp: "never" });
    for (const key of [
      "progress.return_to_play_update",
      "progress.injury_status",
      "documents.clearance_expiring",
      "documents.document_update",
    ])
      expect(TEXT_POLICY[key as keyof typeof TEXT_POLICY], key).toEqual({
        sms: "never",
        whatsapp: "never",
      });
    expect(TEXT_POLICY["marketing.promotion"]).toEqual({ sms: "consent", whatsapp: "consent" });
    expect(textRule(bare("account.job_finished"), "sms")).toBe("never");
  });

  it("the console's columns: a category shows a text channel only where some kind allows it", () => {
    expect(categoryTextChannels("messages")).toEqual([]);
    expect(categoryTextChannels("staff")).toEqual(["sms"]);
    expect(categoryTextChannels("safeguarding")).toEqual(["sms"]);
    expect(categoryTextChannels("schedule")).toEqual(["sms", "whatsapp"]);
    expect(categoryTextChannels("marketing")).toEqual(["sms", "whatsapp"]);
  });
});

describe("shouldDeliver applies the text policy", () => {
  it("a never kind skips SMS / WhatsApp even with the cells on and the channel set up", () => {
    const d = decide(bare("staff.approval_requested"), { pushPermitted: true });
    expect(d.sms).toMatchObject({ action: "skip", reason: "not_allowed" });
    expect(d.whatsapp).toMatchObject({ action: "skip", reason: "not_allowed" });
    expect(decide(bare("messages.message"), { pushPermitted: false }).sms.reason).toBe(
      "not_allowed",
    );
  });

  it("an urgent kind texts only when push can't reach the person, and never on WhatsApp", () => {
    const reach = decide(bare("safeguarding.emergency_alert"), { pushPermitted: true });
    expect(reach.sms).toMatchObject({ action: "skip", reason: "push_available" });
    const noPush = decide(
      bare("safeguarding.emergency_alert"),
      { pushPermitted: false },
      defaultPreference(U),
    );
    expect(noPush.sms).toMatchObject({ action: "send" });
    expect(noPush.whatsapp).toMatchObject({ action: "skip", reason: "not_allowed" });
    // Inside quiet hours too (urgent).
    expect(
      decide(bare("account.new_sign_in"), { pushPermitted: false }, defaultPreference(U), NIGHT).sms
        .action,
    ).toBe("send");
    // Changeable: the member (or the academy's defaults) can turn the SMS fallback off.
    const off = defaultPreference(U);
    off.matrix.safeguarding.sms = false;
    expect(
      decide(bare("safeguarding.emergency_alert"), { pushPermitted: false }, off).sms.action,
    ).toBe("skip");
  });

  it("an opt-in kind follows the member's cell; the default is off", () => {
    expect(
      decide(bare("payments.payment_failed"), { pushPermitted: true }, defaultPreference(U)).sms
        .action,
    ).toBe("skip");
    expect(decide(bare("payments.payment_failed"), { pushPermitted: true }).sms.action).toBe(
      "send",
    );
    expect(decide(bare("payments.payment_failed"), { pushPermitted: true }).whatsapp.action).toBe(
      "send",
    );
  });

  it("nothing goes by text where the channel isn't configured (channelAvailable)", () => {
    const d = shouldDeliver(bare("payments.payment_failed"), textOn(), DAY, {
      pushPermitted: false,
    });
    for (const ch of ["sms", "whatsapp"] as const)
      expect(d.decisions.find((x) => x.channel === ch)).toMatchObject({
        action: "skip",
        reason: "channel_unavailable",
      });
  });

  it("a family invite: the academy's switch, quiet hours, never digested, in-app off", () => {
    const invite = bare("announcements.family_invite", { channels: ["sms", "whatsapp"] });
    const none = defaultPreference(U); // the invitee has never set anything
    expect(decide(invite, { academyText: {} }, none).sms).toMatchObject({
      action: "skip",
      reason: "academy_off",
    });
    const on = decide(invite, { academyText: { whatsapp: true } }, none);
    expect(on.whatsapp.action).toBe("send");
    expect(on.sms.reason).toBe("academy_off");
    expect(on.in_app.reason).toBe("not_requested");
    expect(decide(invite, { academyText: { sms: true } }, none, NIGHT).sms).toMatchObject({
      action: "defer",
      reason: "quiet_hours",
    });
    const digest = defaultPreference(U);
    digest.mode.announcements = "digest";
    expect(decide(invite, { academyText: { sms: true } }, digest).sms.action).toBe("send");
    // A sandbox / setup-mode academy holds every text to a non-staff member.
    expect(
      decide(invite, { academyText: { sms: true }, sandboxNonStaff: true }, none).sms.reason,
    ).toBe("sandbox");
    expect(isMandatory(invite)).toBe(false);
  });
});

describe("Urgent account notices ignore quiet hours (academy setting)", () => {
  const sentNow = (i: NotificationIntent, ctx: DeliveryContext, now = NIGHT) =>
    shouldDeliver(i, defaultPreference(U), now, { pushPermitted: true, ...ctx }).decisions.map(
      (d) => [d.channel, d.action],
    );

  const external = (i: NotificationIntent, ctx: DeliveryContext, now = NIGHT) =>
    shouldDeliver(i, defaultPreference(U), now, { pushPermitted: true, ...ctx }).decisions.filter(
      (d) => d.channel !== "in_app" && d.action !== "skip",
    );

  it("on (default): governed kinds go straight through quiet hours", () => {
    for (const key of QUIET_HOURS_GOVERNED_KINDS) {
      for (const d of external(bare(key), {})) expect([key, d.action]).toEqual([key, "send"]);
      expect(sentNow(bare(key), { urgentAccountIgnoresQuietHours: true }), key).toEqual(
        sentNow(bare(key), {}),
      );
    }
    expect(external(bare("payments.payment_failed"), {}).map((d) => d.channel)).toEqual([
      "push",
      "email",
    ]);
  });

  it("off: governed kinds wait for quiet hours to end, never dropped; in-app is recorded at once", () => {
    for (const key of QUIET_HOURS_GOVERNED_KINDS) {
      const on = external(bare(key), {});
      const off = external(bare(key), { urgentAccountIgnoresQuietHours: false });
      // The same channels, each deferred to 07:00 Dubai (03:00 UTC the next morning).
      expect(
        off.map((d) => d.channel),
        key,
      ).toEqual(on.map((d) => d.channel));
      for (const d of off)
        expect([key, d.action, d.reason, d.sendAt]).toEqual([
          key,
          "defer",
          "quiet_hours",
          "2026-09-29T03:00:00.000Z",
        ]);
      const plan = shouldDeliver(bare(key), defaultPreference(U), NIGHT, {
        pushPermitted: true,
        urgentAccountIgnoresQuietHours: false,
      });
      expect(plan.decisions.find((d) => d.channel === "in_app")?.action, key).toBe("send");
    }
    expect(
      external(bare("payments.payment_failed"), { urgentAccountIgnoresQuietHours: false }).length,
    ).toBe(2);
    // Outside quiet hours nothing changes.
    expect(
      sentNow(bare("payments.payment_failed"), { urgentAccountIgnoresQuietHours: false }, DAY),
    ).toEqual(sentNow(bare("payments.payment_failed"), {}, DAY));
  });

  it("off changes NOTHING for safeguarding, emergency, pickup, medical-alert and security kinds", () => {
    for (const key of NON_SUPPRESSIBLE_KINDS) {
      expect(quietHoursGoverned(bare(key)), key).toBe(false);
      for (const now of [NIGHT, DAY])
        for (const pushPermitted of [true, false]) {
          const on = shouldDeliver(bare(key), defaultPreference(U), now, {
            pushPermitted,
            channelAvailable: TEXT_ON,
          });
          const off = shouldDeliver(bare(key), defaultPreference(U), now, {
            pushPermitted,
            channelAvailable: TEXT_ON,
            urgentAccountIgnoresQuietHours: false,
          });
          expect(off, key).toEqual(on);
        }
    }
    expect(
      NON_SUPPRESSIBLE_KINDS.filter((k) =>
        (QUIET_HOURS_GOVERNED_KINDS as readonly string[]).includes(k),
      ),
    ).toEqual([]);
  });

  it("governs only account / billing kinds that are mandatory", () => {
    for (const key of QUIET_HOURS_GOVERNED_KINDS) {
      expect(key.startsWith("account.") || key.startsWith("payments."), key).toBe(true);
      expect(isMandatory(bare(key)), key).toBe(true);
    }
    // A non-mandatory kind already waits for quiet hours, whatever the setting.
    expect(quietHoursGoverned(bare("payments.payment_due"))).toBe(false);
  });
});

describe("a member's recovery notices (ACA-2768): their number, every time", () => {
  const KINDS = ["account.member_recovery_requested", "account.member_recovery_completed"];
  const CHANNELS: NotificationChannel[] = ["in_app", "push", "sms"];

  it("the table: SMS always, WhatsApp never, never held by any setting", () => {
    for (const key of KINDS) {
      expect(textRule(bare(key), "sms"), key).toBe("always");
      expect(textRule(bare(key), "whatsapp"), key).toBe("never");
      expect(NON_SUPPRESSIBLE_KINDS, key).toContain(key);
      expect(quietHoursGoverned(bare(key)), key).toBe(false);
      expect(isMandatory(bare(key)), key).toBe(true);
    }
  });

  it("texts even when push reaches the member and their SMS cell is off", () => {
    for (const key of KINDS) {
      const p = defaultPreference(U);
      p.matrix.account = { ...p.matrix.account, sms: false, push: false };
      const d = decide(bare(key, { channels: CHANNELS }), { pushPermitted: true }, p, NIGHT);
      expect(d.sms.action, key).toBe("send");
      expect(d.push.action, key).toBe("send");
      expect(d.in_app.action, key).toBe("send");
      expect(d.whatsapp.action, key).toBe("skip");
      expect(d.email.action, key).toBe("skip");
    }
  });

  it("still needs SMS set up in the academy (no number is texted from nowhere)", () => {
    for (const key of KINDS) {
      const d = decide(bare(key, { channels: CHANNELS }), {
        pushPermitted: true,
        channelAvailable: { sms: false, whatsapp: false },
      });
      expect(d.sms.action, key).toBe("skip");
      expect(d.sms.reason, key).toBe("channel_unavailable");
    }
  });

  it("an academy that holds urgent account notices for quiet hours does not hold these", () => {
    for (const key of KINDS) {
      const d = decide(
        bare(key, { channels: CHANNELS }),
        { pushPermitted: true, urgentAccountIgnoresQuietHours: false },
        textOn(),
        NIGHT,
      );
      expect(d.sms.action, key).toBe("send");
    }
  });
});
