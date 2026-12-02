import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assistant, config } from "~encore/clients";

import { opsWorld, type OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, idem, outcomeOf } from "../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import { consentReads } from "../../modules/ai_consent/functions/consent-channels";
import { senderHash } from "../../modules/ai_consent/functions/consent-channels-rule";
import { POLICY_FLAG } from "../../modules/ai_consent/functions/policy/rules";
import {
  CHAT_START_CLAIMED,
  CHAT_START_MISSED,
  startTokenIn,
} from "../../modules/ai_consent/functions/channels/chat-start-rule";
import {
  channelLinkPorts,
  linkReads,
  resolveLink,
  startReply,
} from "../../modules/ai_consent/functions/channels/link";
import { forgetPendingLink } from "../../modules/ai_consent/functions/channels/link-pending";
import { openSupportSession } from "../testing";

/*
 * ACA-2748 — the WhatsApp and Telegram connect buttons (app → chat → app), the Encore side (Encore
 * test: written, run by the suite on ci-box, not by the builder). The start is made for the session's
 * academy and person only (rule 10); the start code alone links nothing (the first chat to send it
 * claims it, the person confirms that chat in the app); WhatsApp only from the member's verified
 * phone; single use and ten minutes; every gate (the academy's AI, the channel's flag, the person,
 * the academy's AI policy, the environment's bot or number) refuses the start and hides the button;
 * a code never reaches the model; an operator acting for a member never starts or confirms; the
 * number appears in no audit; tenant isolation between two academies.
 */

const MIN = 60_000;
const CFG = { telegramBot: "AcademorixTestBot", whatsappNumber: "971500000001" };
let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("start-a");
  B = await opsWorld("start-b");
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Open the academy's ceiling, keep members members, and give this environment a bot and a number. */
const open = (cfg = CFG) => {
  vi.spyOn(consentReads, "aiOn").mockResolvedValue(true);
  vi.spyOn(consentReads, "flagOn").mockResolvedValue(true);
  vi.spyOn(consentReads, "stillMember").mockResolvedValue(true);
  vi.spyOn(linkReads, "chatStartConfig").mockReturnValue(cfg);
};

const waSender = () => `9715${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const tgSender = () => String(Math.floor(Math.random() * 1e10));

const startFor = (who: AuthData, channel: string, locale?: string) =>
  assistant.startChannelLink({ channel, ...(locale ? { locale } : {}) }, { authData: who });
const statusOf = (who: AuthData, channel: string) =>
  assistant.channelLinkStart({ channel }, { authData: who });
const confirmFor = (who: AuthData, channel: string) =>
  assistant.confirmChannelLinkStart({ channel }, { authData: who });

/** What the chat sends: Telegram's start payload, or WhatsApp's prefilled sentence. */
const sentFrom = (url: string): string => {
  const u = new URL(url);
  const text = u.searchParams.get("start") ?? u.searchParams.get("text") ?? "";
  if (!startTokenIn(text)) throw new Error("no start code in the deeplink");
  return text;
};

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const stepped = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - MIN).toISOString(),
});

const policyFlag = (w: OpsWorld, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: POLICY_FLAG,
      value,
      reason: "test",
    },
    { authData: operator },
  );

const savePolicy = async (
  w: OpsWorld,
  policy: Parameters<typeof assistant.setAiPolicy>[0]["policy"],
) => {
  const owner = stepped(w.owner);
  const { version } = await assistant.aiPolicy({ authData: owner });
  await assistant.setAiPolicy({ idempotencyKey: idem(), version, policy }, { authData: owner });
};

describe("Telegram: start in the app, send in the chat, confirm in the app", () => {
  it("links the chat that sent the code, for the member, in the session's academy", async () => {
    open();
    const audits = vi.spyOn(auditRecorded, "publish");
    const sender = tgSender();
    const s = await startFor(A.guardian, "telegram");
    expect(s.channel).toBe("telegram");
    expect(s.academyId).toBe(A.tenantId);
    expect(s.url).toMatch(/^https:\/\/t\.me\/AcademorixTestBot\?start=lk_[A-Za-z0-9_-]{43}$/);
    expect(await statusOf(A.guardian, "telegram")).toMatchObject({
      state: "waiting",
      chatHint: null,
    });
    // The chat sends it (through the brain's control port, before the link or the model).
    const reply = await channelLinkPorts().control("telegram", sender, sentFrom(s.url), "en");
    expect(reply).toBe(CHAT_START_CLAIMED.en);
    expect(await resolveLink("telegram", sender)).toBeNull(); // nothing linked yet
    expect(await statusOf(A.guardian, "telegram")).toMatchObject({
      state: "claimed",
      chatHint: `•••${sender.slice(-4)}`,
      replaces: false,
    });
    const after = await confirmFor(A.guardian, "telegram");
    expect(after.links).toEqual([
      expect.objectContaining({ channel: "telegram", hint: `•••${sender.slice(-4)}` }),
    ]);
    expect(await resolveLink("telegram", sender)).toMatchObject({
      tenantId: A.tenantId,
      userId: A.guardian.userID,
    });
    const linked = audits.mock.calls
      .map((c) => c[0])
      .find((e) => e.action === "assistant.channel_linked");
    expect(linked).toMatchObject({
      tenantId: A.tenantId,
      reason: "Linked after the member started it in the app and confirmed the chat",
    });
    expect(JSON.stringify(audits.mock.calls)).not.toContain(sender);
    expect(JSON.stringify(audits.mock.calls)).not.toContain(s.url);
  });

  it("the code works once: a second send, and a confirm after the link, are misses", async () => {
    open();
    const sender = tgSender();
    const s = await startFor(A.coach, "telegram");
    const text = sentFrom(s.url);
    expect(await startReply("telegram", sender, text, "en")).toBe(CHAT_START_CLAIMED.en);
    expect(await startReply("telegram", sender, text, "en")).toBe(CHAT_START_MISSED.en);
    expect(await startReply("telegram", tgSender(), text, "en")).toBe(CHAT_START_MISSED.en);
    await confirmFor(A.coach, "telegram");
    expect(await outcomeOf(confirmFor(A.coach, "telegram"))).toBe(
      "assistant_channel_start_not_found",
    );
    expect(await startReply("telegram", sender, text, "en")).toBe(CHAT_START_MISSED.en);
  });

  it("someone else's chat that sends the code first links nothing: the member sees its hint and doesn't confirm", async () => {
    open();
    const stranger = tgSender();
    const s = await startFor(A.headCoach, "telegram");
    expect(await startReply("telegram", stranger, sentFrom(s.url), "en")).toBe(
      CHAT_START_CLAIMED.en,
    );
    expect((await statusOf(A.headCoach, "telegram")).chatHint).toBe(`•••${stranger.slice(-4)}`);
    // Not confirmed: after ten minutes it is gone, and nothing was ever linked.
    vi.spyOn(linkReads, "now").mockReturnValue(Date.now() + 11 * MIN);
    expect((await statusOf(A.headCoach, "telegram")).state).toBe("none");
    expect(await outcomeOf(confirmFor(A.headCoach, "telegram"))).toBe(
      "assistant_channel_start_not_found",
    );
    expect(await resolveLink("telegram", stranger)).toBeNull();
  });

  it("a new start replaces the old one: the old code is a miss", async () => {
    open();
    const first = await startFor(A.frontDesk, "telegram");
    const second = await startFor(A.frontDesk, "telegram");
    expect(first.url).not.toBe(second.url);
    expect(await startReply("telegram", tgSender(), sentFrom(first.url), "en")).toBe(
      CHAT_START_MISSED.en,
    );
    expect(await startReply("telegram", tgSender(), sentFrom(second.url), "en")).toBe(
      CHAT_START_CLAIMED.en,
    );
  });

  it("a code sent from an already linked chat is still caught before the model", async () => {
    open();
    const sender = tgSender();
    const s = await startFor(A.otherGuardian, "telegram");
    await startReply("telegram", sender, sentFrom(s.url), "en");
    await confirmFor(A.otherGuardian, "telegram");
    expect(await resolveLink("telegram", sender)).not.toBeNull();
    // Linked now: the brain's control port still answers a code (a miss), so no turn runs.
    expect(await channelLinkPorts().control("telegram", sender, sentFrom(s.url), "en")).toBe(
      CHAT_START_MISSED.en,
    );
    expect(
      await channelLinkPorts().control("telegram", sender, "How many sessions today?", "en"),
    ).toBeNull();
  });
});

describe("WhatsApp: only the member's verified phone", () => {
  it("no verified phone: no start; the button waits on the phone", async () => {
    open();
    vi.spyOn(linkReads, "verifiedPhone").mockResolvedValue(null);
    expect(await outcomeOf(startFor(A.guardian, "whatsapp"))).toBe(
      "assistant_channel_link_phone_unverified",
    );
    const o = await assistant.aiConnectOptions({ authData: A.guardian });
    expect(o.chats).toContainEqual({ channel: "whatsapp", state: "verify_phone", linked: false });
  });

  it("another number can't claim the code; the member's own number can, and confirming links it", async () => {
    open();
    const mine = waSender();
    vi.spyOn(linkReads, "verifiedPhone").mockResolvedValue(`+${mine}`);
    const s = await startFor(B.guardian, "whatsapp", "ar");
    expect(s.url).toMatch(/^https:\/\/wa\.me\/971500000001\?text=/);
    const text = sentFrom(s.url);
    expect(await startReply("whatsapp", waSender(), text, "ar")).toBe(CHAT_START_MISSED.ar);
    expect((await statusOf(B.guardian, "whatsapp")).state).toBe("waiting");
    expect(await startReply("whatsapp", mine, text, "ar")).toBe(CHAT_START_CLAIMED.ar);
    await confirmFor(B.guardian, "whatsapp");
    expect(await resolveLink("whatsapp", mine)).toMatchObject({ tenantId: B.tenantId });
  });

  it("a phone changed between the claim and the confirm is refused", async () => {
    open();
    const mine = waSender();
    const phone = vi.spyOn(linkReads, "verifiedPhone").mockResolvedValue(`+${mine}`);
    const s = await startFor(B.coach, "whatsapp");
    await startReply("whatsapp", mine, sentFrom(s.url), "en");
    phone.mockResolvedValue("+971509999999");
    expect(await outcomeOf(confirmFor(B.coach, "whatsapp"))).toBe(
      "assistant_channel_link_phone_mismatch",
    );
    expect(await resolveLink("whatsapp", mine)).toBeNull();
  });
});

describe("gates: the start is refused and the button hidden", () => {
  it("a channel's flag or the academy's AI off refuses the start and hides that button", async () => {
    open();
    vi.spyOn(consentReads, "flagOn").mockImplementation(
      async (_a, key) => key !== "ai.channels.telegram",
    );
    expect(await outcomeOf(startFor(A.guardian, "telegram"))).toMatch(/^assistant_/);
    const o = await assistant.aiConnectOptions({ authData: A.guardian });
    expect(o.chats.map((c) => c.channel)).not.toContain("telegram");
    vi.spyOn(consentReads, "aiOn").mockResolvedValue(false);
    expect((await assistant.aiConnectOptions({ authData: A.guardian })).chats).toEqual([]);
  });

  it("no bot or number in this environment: no start and no button", async () => {
    open({ telegramBot: "", whatsappNumber: "" });
    expect(await outcomeOf(startFor(A.guardian, "telegram"))).toBe(
      "assistant_channel_start_unavailable",
    );
    expect((await assistant.aiConnectOptions({ authData: A.guardian })).chats).toEqual([]);
  });

  it("the academy's AI policy closing Telegram refuses it there, not in another academy", async () => {
    open();
    await policyFlag(A, true);
    try {
      await savePolicy(A, { channels: { telegram: false } });
      expect(await outcomeOf(startFor(A.guardian, "telegram"))).toBe(
        "assistant_policy_channel_off",
      );
      expect(
        (await assistant.aiConnectOptions({ authData: A.guardian })).chats.map((c) => c.channel),
      ).not.toContain("telegram");
      expect((await startFor(B.guardian, "telegram")).academyId).toBe(B.tenantId);
    } finally {
      await savePolicy(A, { channels: { telegram: true } });
      await policyFlag(A, null);
    }
  });

  it("email and Apple, or anything else, are not started from the app", async () => {
    open();
    for (const channel of ["email", "apple", "sms", ""])
      expect(await outcomeOf(startFor(A.guardian, channel))).toBe("invalid_input");
  });

  it("an operator acting for a member never starts, reads or confirms", async () => {
    open();
    // A real support session (support grant + roster operator), so the guard records the request and the
    // endpoint's own refusal answers; a made-up grant never gets past the guard (ACA-3085).
    const session = await openSupportSession(A, A.guardian);
    try {
      for (const call of [
        startFor(session.acting, "telegram"),
        statusOf(session.acting, "telegram"),
        confirmFor(session.acting, "telegram"),
      ])
        expect(await outcomeOf(call)).toBe("assistant_channel_link_not_while_acting");
    } finally {
      await session.end();
    }
  });
});

describe("tenant isolation and erasure", () => {
  it("a start belongs to its academy and person: another academy's session and another person see none", async () => {
    open();
    const sender = tgSender();
    const s = await startFor(A.owner, "telegram");
    await startReply("telegram", sender, sentFrom(s.url), "en");
    // The same person with B as the session's academy (as after switching): none, not confirmable.
    const elsewhere: AuthData = { ...A.owner, tenantID: B.tenantId };
    expect((await statusOf(elsewhere, "telegram")).state).toBe("none");
    expect(await outcomeOf(confirmFor(elsewhere, "telegram"))).toBe(
      "assistant_channel_start_not_found",
    );
    // Another person, either academy: none.
    for (const who of [B.owner, A.coach]) {
      expect((await statusOf(who, "telegram")).state).toBe("none");
      expect(await outcomeOf(confirmFor(who, "telegram"))).toBe(
        "assistant_channel_start_not_found",
      );
    }
    // Back in A it is still the owner's to confirm, and it links in A only.
    await confirmFor(A.owner, "telegram");
    expect(await resolveLink("telegram", sender)).toMatchObject({ tenantId: A.tenantId });
  });

  it("the stored state carries the sender's hash and hint only, never its id", async () => {
    open();
    const sender = tgSender();
    const s = await startFor(B.frontDesk, "telegram");
    await startReply("telegram", sender, sentFrom(s.url), "en");
    const st = await statusOf(B.frontDesk, "telegram");
    expect(JSON.stringify(st)).not.toContain(sender);
    expect(st.chatHint).toBe(`•••${sender.slice(-4)}`);
    expect(senderHash("telegram", sender)).not.toBeNull();
  });

  it("an erased account's starts are dropped", async () => {
    open();
    const s = await startFor(B.headCoach, "telegram");
    await forgetPendingLink(B.headCoach.userID);
    expect((await statusOf(B.headCoach, "telegram")).state).toBe("none");
    expect(await startReply("telegram", tgSender(), sentFrom(s.url), "en")).toBe(
      CHAT_START_MISSED.en,
    );
  });
});

describe("the connect list", () => {
  it("both chat buttons, ready, beside the MCP hosts; a live link shows as linked", async () => {
    open();
    vi.spyOn(linkReads, "verifiedPhone").mockResolvedValue("+971500000123");
    const before = await assistant.aiConnectOptions({ authData: A.frontDesk });
    expect(before.chats.map((c) => c.channel)).toEqual(["whatsapp", "telegram"]);
    expect(before.chats.every((c) => c.state === "ready")).toBe(true);
    const sender = tgSender();
    const s = await startFor(A.frontDesk, "telegram");
    await startReply("telegram", sender, sentFrom(s.url), "en");
    await confirmFor(A.frontDesk, "telegram");
    const after = await assistant.aiConnectOptions({ authData: A.frontDesk });
    expect(after.chats).toContainEqual({ channel: "telegram", state: "ready", linked: true });
    expect(JSON.stringify(after)).not.toMatch(/lk_|t\.me|wa\.me/);
  });
});
