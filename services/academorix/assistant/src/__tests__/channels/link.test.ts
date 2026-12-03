import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assistant } from "~encore/clients";

import { opsWorld, type OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, grant, outcomeOf } from "../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import { confirmations } from "../../infra/cache";
import {
  applyChannelControl,
  consentReads,
  onGrantRevoked,
} from "../../modules/ai_consent/functions/consent-channels";
import {
  CHANNEL_LINK_DAYS,
  senderHash,
} from "../../modules/ai_consent/functions/consent-channels-rule";
import { AssistantChannelLinkRow } from "../../database/entities/entities";
import { onTenantErasure } from "../../modules/assistant/listeners/erasure.listener";
import { onAccountErased } from "../../modules/data_lifecycle/listeners/member-erasure.listener";
import { getOrm } from "../../database/orm";
import type { AssistantChannel } from "../../modules/ai_consent/functions/security/channel-rules";
import {
  APPROVED_WRITE_PURPOSE,
  channelLinkPorts,
  LINKED_MEMBER_PURPOSE,
  linkReads,
  linkReply,
  resolveLink,
} from "../../modules/ai_consent/functions/channels/link";
import { LINKED, LINK_WAIT } from "../../modules/ai_consent/functions/channels/link-rule";
import { openSupportSession } from "../testing";
import { issueWriteGrant } from "../../modules/ai_consent/functions/channels/write-grant";
import { WRITE_GRANT_MS } from "../../modules/ai_consent/functions/channels/write-grant-rule";

/*
 * ACA-2718 — channel account linking, the Encore side (Encore test: written, run by the suite, not
 * by the builder). HIGH threat set: a cross-tenant link attempt answers not_found; the academy is
 * the page session's, never the chat's; a code replay is refused; a code brute force is
 * rate-limited; an expired code and an unverified phone are refused; the channel number is absent
 * from the stored rows and the audit; unlink, revoke, STOP's UNLINK, the member leaving, account
 * erasure and academy erasure remove links and routes; refusals for the switch off and consent are
 * the gate's (consent-channels.test.ts); tenant isolation (security-tenancy-isolation-test).
 */

const MIN = 60_000;
const DAY = 86_400_000;
let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("link-a");
  B = await opsWorld("link-b");
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Open the academy's ceiling and let the member stay a member. */
const open = () => {
  vi.spyOn(consentReads, "aiOn").mockResolvedValue(true);
  vi.spyOn(consentReads, "flagOn").mockResolvedValue(true);
  vi.spyOn(consentReads, "stillMember").mockResolvedValue(true);
};

/** identity.memberAuthData stood in for: the member's own AuthData, marked as identity would. */
const memberAuthAs = (people: AuthData[]) =>
  vi
    .spyOn(linkReads, "memberAuth")
    .mockImplementation(async (tenantId, userId, purpose, grantId) => {
      const a = people.find((p) => p.tenantID === tenantId && p.userID === userId);
      if (!a) return null;
      if (purpose !== APPROVED_WRITE_PURPOSE) return { ...a, purpose, readOnly: true };
      // As identity does (verify D2): a write session only for a grant the assistant's redeem takes.
      const redeemed = await assistant.redeemChannelWriteGrant({
        grantId: grantId ?? "",
        tenantId,
        userId,
      });
      return redeemed.grant
        ? {
            ...a,
            readOnly: false,
            aiChannelWrite: { channel: redeemed.grant.channel, linkId: redeemed.grant.linkId },
          }
        : null;
    });

/** A confirmation the person pressed from the chat's button (confirmations.ts `pressConfirmation`). */
async function pressedConfirmation(who: AuthData, channel: AssistantChannel, pressed = true) {
  const token = `tok-${newPublicId("user").slice(4)}`;
  await confirmations.set(
    { tenant: who.tenantID ?? "", user: who.userID, token },
    {
      channel,
      tool: "book_session",
      args: "{}",
      subject: "{}",
      turnId: null,
      toolCallId: null,
      expiresAt: Date.now() + 10 * MIN,
      pressedBy: pressed ? "channel_button" : null,
    },
  );
  return token;
}

/** Mark a link stepped up now (as `confirmChannelStepUp` would). */
const stepUpNow = async (tenantId: string, userId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.nativeUpdate(
      AssistantChannelLinkRow,
      { userId, revokedAt: null },
      { steppedUpAt: new Date() },
    ),
  );

const waSender = () => `9715${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const tgSender = () => String(Math.floor(Math.random() * 1e10));

const tokenIn = (text: string, kind: "r" | "s" = "r"): string => {
  const m = new RegExp(`#${kind}=([A-Za-z0-9_-]{43})`).exec(text);
  if (!m?.[1]) throw new Error("no token in the reply");
  return m[1];
};

const view = (who: AuthData, token: string) =>
  assistant.viewChannelLinkRequest({ token }, { authData: who });
const confirm = (who: AuthData, token: string) =>
  assistant.confirmChannelLinkRequest({ token }, { authData: who });

/** The whole flow: message → sign-in link → page confirm (as `who`) → code typed back. */
async function linkChat(channel: AssistantChannel, senderId: string, who: AuthData) {
  const first = await linkReply(channel, senderId, "Hi", "en");
  const token = tokenIn(first.text);
  const { code } = await confirm(who, token);
  const done = await linkReply(channel, senderId, code, "en");
  return { token, code, done };
}

const linkRows = async (tenantId: string, userId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(AssistantChannelLinkRow, { userId }, { orderBy: { createdAt: "asc" } }),
  );

const routeCount = async (channel: AssistantChannel, senderId: string) => {
  const rows = await (
    await getOrm()
  ).em
    .fork()
    .getConnection()
    .execute<{ n: number }[]>(
      "SELECT count(*)::int AS n FROM assistant_channel_routes WHERE channel = ? AND sender_hash = ?",
      [channel, senderHash(channel, senderId) ?? ""],
    );
  return rows[0]?.n ?? 0;
};

describe("the linking flow (sign-in link, verified phone, code typed back)", () => {
  it("links a WhatsApp chat for the member who signed in, in their session's academy, for 90 days", async () => {
    open();
    const sender = waSender();
    vi.spyOn(linkReads, "verifiedPhone").mockResolvedValue(`+${sender}`);
    const audits = vi.spyOn(auditRecorded, "publish");
    const first = await linkReply("whatsapp", sender, "Hi there", "en");
    expect(first.outcome).toBe("unlinked");
    const token = tokenIn(first.text);
    const v = await view(A.guardian, token);
    expect(v).toMatchObject({
      channel: "whatsapp",
      academyId: A.tenantId,
      available: true,
      closedReason: null,
      phone: "match",
      replaces: false,
    });
    expect(v.senderHint).toBe(`•••${sender.slice(-4)}`);
    const { code } = await confirm(A.guardian, token);
    expect(code).toMatch(/^\d{6}$/);
    const done = await linkReply("whatsapp", sender, code, "en");
    expect(done).toEqual({ text: LINKED.en, outcome: "linked" });
    const [row] = await linkRows(A.tenantId, A.guardian.userID);
    expect(row).toMatchObject({
      channel: "whatsapp",
      senderHash: senderHash("whatsapp", sender),
      senderHint: `•••${sender.slice(-4)}`,
      revokedAt: null,
    });
    expect((row?.expiresAt.getTime() ?? 0) - (row?.verifiedAt?.getTime() ?? 0)).toBe(
      CHANNEL_LINK_DAYS * DAY,
    );
    expect(await routeCount("whatsapp", sender)).toBe(1);
    expect(await resolveLink("whatsapp", sender)).toMatchObject({
      tenantId: A.tenantId,
      userId: A.guardian.userID,
    });
    // Audited with ids only: the number appears nowhere in what was published.
    const linked = audits.mock.calls
      .map((c) => c[0])
      .find((e) => e.action === "assistant.channel_linked");
    expect(linked).toMatchObject({
      tenantId: A.tenantId,
      target: { type: "ai_channel", id: "whatsapp" },
    });
    expect(JSON.stringify(audits.mock.calls)).not.toContain(sender);
    expect(JSON.stringify(audits.mock.calls)).not.toContain(code);
    // It shows in Connected apps (the member's live links here), hint only.
    const list = await assistant.channelLinks({ authData: A.guardian });
    expect(list.links).toEqual([
      expect.objectContaining({ channel: "whatsapp", hint: `•••${sender.slice(-4)}` }),
    ]);
    expect(JSON.stringify(list)).not.toContain(sender);
  });

  it("the reply to an unknown sender is one fixed text with a link, whoever asks; nothing is stored", async () => {
    const a = await linkReply("telegram", tgSender(), "Is Maya registered?", "en");
    const b = await linkReply("telegram", tgSender(), "Hello", "en");
    const strip = (t: string) => t.replace(/https?:\/\/\S+/g, "<url>");
    expect(strip(a.text)).toBe(strip(b.text));
    expect(a.text).not.toContain("Maya");
    expect(a.outcome).toBe("unlinked");
  });

  it("an unverified phone is refused; a verified phone that isn't the chat's is refused", async () => {
    open();
    const sender = waSender();
    const first = await linkReply("whatsapp", sender, "Hi", "en");
    const token = tokenIn(first.text);
    const phone = vi.spyOn(linkReads, "verifiedPhone").mockResolvedValue(null);
    expect((await view(A.guardian, token)).phone).toBe("unverified");
    expect(await outcomeOf(confirm(A.guardian, token))).toBe(
      "assistant_channel_link_phone_unverified",
    );
    phone.mockResolvedValue("+971509999999");
    expect((await view(A.guardian, token)).phone).toBe("mismatch");
    expect(await outcomeOf(confirm(A.guardian, token))).toBe(
      "assistant_channel_link_phone_mismatch",
    );
    expect(await linkRows(A.tenantId, A.guardian.userID)).not.toContainEqual(
      expect.objectContaining({ senderHash: senderHash("whatsapp", sender) }),
    );
  });

  it("Telegram, email and Apple need no phone", async () => {
    open();
    const phone = vi.spyOn(linkReads, "verifiedPhone");
    const { done } = await linkChat("telegram", tgSender(), A.coach);
    expect(done.outcome).toBe("linked");
    expect(phone).not.toHaveBeenCalled();
  });

  it("with the channel switched off (production flags) the page says why and confirm is refused", async () => {
    const first = await linkReply("telegram", tgSender(), "Hi", "en");
    const token = tokenIn(first.text);
    const v = await view(A.owner, token);
    expect(v).toMatchObject({ available: false });
    expect(v.closedReason).not.toBeNull();
    expect(await outcomeOf(confirm(A.owner, token))).toMatch(/^assistant_channel_/);
  });

  it("an unknown, replaced or malformed token answers not_found, the same for everyone", async () => {
    open();
    const sender = tgSender();
    const first = await linkReply("telegram", sender, "Hi", "en");
    const old = tokenIn(first.text);
    const second = await linkReply("telegram", sender, "Hi again", "en");
    expect(tokenIn(second.text)).not.toBe(old);
    for (const t of [old, "x".repeat(43), "short"])
      expect(await outcomeOf(view(A.guardian, t))).toBe("assistant_channel_link_not_found");
  });

  it("an operator inside an Impersonation Session can't link a member's chat", async () => {
    open();
    const first = await linkReply("telegram", tgSender(), "Hi", "en");
    // A real support session (support grant + roster operator), so the guard records the request and the
    // endpoint's own refusal answers; a made-up grant never gets past the guard (ACA-3085).
    const session = await openSupportSession(A, A.guardian);
    try {
      expect(await outcomeOf(view(session.acting, tokenIn(first.text)))).toBe(
        "assistant_channel_link_not_while_acting",
      );
    } finally {
      await session.end();
    }
  });
});

describe("the code: single use, short-lived, rate-limited (threat CS, RP)", () => {
  it("a replayed code is refused (the request was taken when it linked)", async () => {
    open();
    const sender = tgSender();
    const { code, done } = await linkChat("telegram", sender, A.frontDesk);
    expect(done.outcome).toBe("linked");
    // Unlink, then replay the same code from the same chat: a fresh link, nothing linked.
    await applyChannelControl("telegram", sender, "UNLINK");
    const replay = await linkReply("telegram", sender, code, "en");
    expect(replay.outcome).toBe("unlinked");
    expect(await resolveLink("telegram", sender)).toBeNull();
  });

  it("an expired code is refused with the unknown sender's reply", async () => {
    open();
    const sender = tgSender();
    const first = await linkReply("telegram", sender, "Hi", "en");
    const { code } = await confirm(A.headCoach, tokenIn(first.text));
    const late = await linkReply("telegram", sender, code, "en", Date.now() + 11 * MIN);
    expect(late.outcome).toBe("unlinked");
    expect(await resolveLink("telegram", sender)).toBeNull();
  });

  it("five wrong codes burn the code: the right one then links nothing", async () => {
    open();
    const sender = tgSender();
    const first = await linkReply("telegram", sender, "Hi", "en");
    const { code } = await confirm(A.otherGuardian, tokenIn(first.text));
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++)
      expect((await linkReply("telegram", sender, wrong, "en")).outcome).toBe("unlinked");
    expect((await linkReply("telegram", sender, code, "en")).outcome).toBe("unlinked");
    expect(await resolveLink("telegram", sender)).toBeNull();
  });

  it("brute force across fresh codes is cut by the sender's ten tries an hour", async () => {
    open();
    const sender = tgSender();
    const first = await linkReply("telegram", sender, "Hi", "en");
    let token = tokenIn(first.text);
    const tryWrong = async (code: string, n: number) => {
      const wrong = code === "000000" ? "111111" : "000000";
      for (let i = 0; i < n; i++) {
        const r = await linkReply("telegram", sender, wrong, "en");
        // While new links are still given out, the page uses the newest one.
        if (r.text !== LINK_WAIT.en) token = tokenIn(r.text);
      }
    };
    await tryWrong((await confirm(B.guardian, token)).code, 4);
    await tryWrong((await confirm(B.guardian, token)).code, 4);
    await tryWrong((await confirm(B.guardian, token)).code, 2);
    const last = await confirm(B.guardian, token);
    const r = await linkReply("telegram", sender, last.code, "en");
    expect(r).toEqual({ text: LINK_WAIT.en, outcome: "unlinked" });
    expect(await resolveLink("telegram", sender)).toBeNull();
  });

  it("a code typed from another chat links nothing", async () => {
    open();
    const sender = tgSender();
    const first = await linkReply("telegram", sender, "Hi", "en");
    const { code } = await confirm(B.coach, tokenIn(first.text));
    const thief = tgSender();
    expect((await linkReply("telegram", thief, code, "en")).outcome).toBe("unlinked");
    expect(await resolveLink("telegram", thief)).toBeNull();
  });
});

describe("the academy comes from the session, never the chat (rule 10, threat TI)", () => {
  it("a token opened by a member of B links in B (their session), never in A", async () => {
    open();
    const sender = tgSender();
    await linkChat("telegram", sender, B.owner);
    expect(await resolveLink("telegram", sender)).toMatchObject({ tenantId: B.tenantId });
    expect(await linkRows(A.tenantId, B.owner.userID)).toEqual([]);
  });

  it("another member's link, step-up or move answers not_found (no existence leak)", async () => {
    open();
    const sender = tgSender();
    memberAuthAs([A.owner]);
    await linkChat("telegram", sender, A.owner);
    const [row] = await linkRows(A.tenantId, A.owner.userID);
    const id = row?.id ?? "";
    expect(await outcomeOf(assistant.revokeChannelLink({ id }, { authData: B.owner }))).toBe(
      "assistant_channel_link_not_found",
    );
    expect(await outcomeOf(assistant.revokeChannelLink({ id }, { authData: A.coach }))).toBe(
      "assistant_channel_link_not_found",
    );
    // ACA-3108: B.owner linked a chat of their own in B in the test above, so their list is not
    // empty; what matters is that A's link is never in it, nor in A's coach's (same academy).
    const ids = async (who: AuthData) =>
      (await assistant.channelLinks({ authData: who })).links.map((l) => l.id);
    expect(id).not.toBe("");
    expect(await ids(B.owner)).not.toContain(id);
    expect(await ids(A.coach)).not.toContain(id);
    expect(await ids(A.owner)).toContain(id);
    // A member of B who linked nothing lists nothing.
    const freshInB = authAs({ tenantID: B.tenantId, grants: [grant("owner", B.rootPath)] });
    expect((await assistant.channelLinks({ authData: freshInB })).links).toEqual([]);
    expect(
      await outcomeOf(assistant.moveChannelLink({ channel: "telegram" }, { authData: B.coach })),
    ).toBe("assistant_channel_link_not_found");
    // A step-up link for A's owner, opened by anyone else.
    const ports = channelLinkPorts();
    const caller = await ports.resolve("telegram", sender);
    vi.spyOn(linkReads, "now").mockReturnValue(Date.now() + 12 * 3_600_000 + MIN);
    const text = (await caller?.stepUp?.("read", "en")) ?? "";
    const stepToken = tokenIn(text, "s");
    for (const who of [A.coach, B.owner])
      expect(
        await outcomeOf(assistant.viewChannelStepUp({ token: stepToken }, { authData: who })),
      ).toBe("assistant_channel_link_not_found");
  });

  it("an owner of two academies moves the chat to the session's academy (the link keeps its 90 days)", async () => {
    open();
    const sender = tgSender();
    const inB = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    await linkChat("telegram", sender, A.owner);
    const [before] = (await linkRows(A.tenantId, A.owner.userID)).filter(
      (r) => r.senderHash === senderHash("telegram", sender) && !r.revokedAt,
    );
    const moved = await assistant.moveChannelLink({ channel: "telegram" }, { authData: inB });
    expect(moved.links).toEqual([expect.objectContaining({ channel: "telegram" })]);
    expect(await resolveLink("telegram", sender)).toMatchObject({ tenantId: B.tenantId });
    const old = (await linkRows(A.tenantId, A.owner.userID)).find((r) => r.id === before?.id);
    expect(old?.revokedReason).toBe("moved");
    expect(moved.links[0]?.expiresAt).toBe(before?.expiresAt.toISOString());
    expect(await routeCount("telegram", sender)).toBe(1);
  });
});

describe("step-up (12 idle hours, before writes) and the link's limits", () => {
  it("after 12 idle hours: the step-up link; stepping up needs a fresh second factor and works once", async () => {
    open();
    const sender = tgSender();
    memberAuthAs([A.headCoach]);
    await linkChat("telegram", sender, A.headCoach);
    const caller = await channelLinkPorts().resolve("telegram", sender);
    expect(await caller?.stepUp?.("read", "en")).toBeNull();
    vi.spyOn(linkReads, "now").mockReturnValue(Date.now() + 12 * 3_600_000 + MIN);
    const text = (await caller?.stepUp?.("read", "en")) ?? "";
    expect(text).toContain("/link/chat#s=");
    const token = tokenIn(text, "s");
    vi.mocked(linkReads.now).mockRestore();
    const v = await assistant.viewChannelStepUp({ token }, { authData: A.headCoach });
    expect(v).toMatchObject({ channel: "telegram", academyId: A.tenantId, sameAcademy: true });
    expect(
      await outcomeOf(assistant.confirmChannelStepUp({ token }, { authData: A.headCoach })),
    ).toBe("step_up_required");
    const fresh: AuthData = { ...A.headCoach, secondFactorAt: new Date().toISOString() };
    const done = await assistant.confirmChannelStepUp({ token }, { authData: fresh });
    expect(Date.parse(done.steppedUpAt)).toBeGreaterThan(Date.now() - MIN);
    expect(await outcomeOf(assistant.confirmChannelStepUp({ token }, { authData: fresh }))).toBe(
      "assistant_channel_link_not_found",
    );
    const after = await channelLinkPorts().resolve("telegram", sender);
    expect(await after?.stepUp?.("write", "en")).toBeNull();
  });

  it("a write needs a recent step-up; the write session is asked for only then, with the write purpose", async () => {
    open();
    const sender = tgSender();
    const auth = memberAuthAs([A.frontDesk]);
    await linkChat("telegram", sender, A.frontDesk);
    const caller = await channelLinkPorts().resolve("telegram", sender);
    expect(await caller?.stepUp?.("write", "en")).toContain("/link/chat#s=");
    expect(auth.mock.calls.map((c) => c[2])).toEqual([LINKED_MEMBER_PURPOSE]);
    const token = await pressedConfirmation(A.frontDesk, "telegram");
    // Pressed but not stepped up: the grant is made, identity's redeem refuses it.
    expect(await caller?.forWrite?.(token)).toBeNull();
    await stepUpNow(A.tenantId, A.frontDesk.userID);
    const after = await channelLinkPorts().resolve("telegram", sender);
    expect(await after?.stepUp?.("write", "en")).toBeNull();
    const writer = await after?.forWrite?.(token);
    expect(writer).not.toBeNull();
    const writes = auth.mock.calls.filter((c) => c[2] === APPROVED_WRITE_PURPOSE);
    expect(writes.length).toBe(2);
    expect(writes.every((c) => typeof c[3] === "string" && c[3].length === 32)).toBe(true);
  });

  it("verify D2: a write grant is one use, bound to its press, person and academy, and short-lived", async () => {
    open();
    const sender = tgSender();
    const auth = memberAuthAs([A.coach]);
    await linkChat("telegram", sender, A.coach);
    await stepUpNow(A.tenantId, A.coach.userID);
    const caller = await channelLinkPorts().resolve("telegram", sender);
    // ACA-3109: A.coach linked another Telegram chat earlier in this file ("Telegram, email and
    // Apple need no phone"); that row was revoked (replaced) by this link and is the OLDEST, so
    // the first row is not this test's link. Take the live link of this sender.
    const rows = await linkRows(A.tenantId, A.coach.userID);
    const live = rows.find(
      (r) => r.revokedAt === null && r.senderHash === senderHash("telegram", sender),
    );
    expect(live).toBeDefined();
    const linkId = live?.id ?? "";
    const redeem = (grantId: string, tenantId = A.tenantId, userId = A.coach.userID) =>
      assistant.redeemChannelWriteGrant({ grantId, tenantId, userId });
    // No press, an unpressed confirmation, or no token at all: no write session.
    expect(await caller?.forWrite?.("")).toBeNull();
    expect(await caller?.forWrite?.("never-issued-token")).toBeNull();
    expect(
      await caller?.forWrite?.(await pressedConfirmation(A.coach, "telegram", false)),
    ).toBeNull();
    // A press on another channel's card opens nothing on this one.
    expect(await caller?.forWrite?.(await pressedConfirmation(A.coach, "email"))).toBeNull();
    // The right press: one write session, marked with this link and channel.
    const token = await pressedConfirmation(A.coach, "telegram");
    const writer = await caller?.forWrite?.(token);
    expect(writer).not.toBeNull();
    const used = auth.mock.calls.filter((c) => c[2] === APPROVED_WRITE_PURPOSE).at(-1)?.[3] ?? "";
    // Used: the same grant redeemed again is nothing (replay).
    expect((await redeem(used)).grant).toBeNull();
    const fresh = (now = Date.now()) =>
      issueWriteGrant({
        tenantId: A.tenantId,
        userId: A.coach.userID,
        linkId,
        channel: "telegram",
        confirmationToken: token,
        now,
      });
    // Unbound: asked for another person or another academy (confused deputy), nothing.
    expect((await redeem(await fresh(), A.tenantId, A.headCoach.userID)).grant).toBeNull();
    expect((await redeem(await fresh(), B.tenantId)).grant).toBeNull();
    // Expired: older than a minute, nothing.
    expect((await redeem(await fresh(Date.now() - WRITE_GRANT_MS - MIN))).grant).toBeNull();
    // A grant whose link was revoked in the meantime: nothing.
    const late = await fresh();
    await assistant.revokeChannelLink({ id: linkId }, { authData: A.coach });
    expect((await redeem(late)).grant).toBeNull();
    // Revoking an already revoked link is not_found (revoke is not idempotent: it answers only a
    // live link of the caller's, like every other link lookup), and a grant made for a link that
    // was already revoked before it was made redeems to nothing too.
    expect(
      await outcomeOf(assistant.revokeChannelLink({ id: linkId }, { authData: A.coach })),
    ).toBe("assistant_channel_link_not_found");
    expect((await redeem(await fresh())).grant).toBeNull();
    // A made-up grant, or one asked for inside a person's request: nothing / refused.
    expect((await redeem("B".repeat(32))).grant).toBeNull();
    expect(
      await outcomeOf(
        assistant.redeemChannelWriteGrant(
          { grantId: await fresh(), tenantId: A.tenantId, userId: A.coach.userID },
          { authData: A.coach },
        ),
      ),
    ).toBe("assistant_channel_write_grant_refused");
  });

  it("a link carries 60 messages a minute (ACA-2746 defaults), then is refused; each records its last use", async () => {
    open();
    const sender = tgSender();
    memberAuthAs([B.frontDesk]);
    await linkChat("telegram", sender, B.frontDesk);
    const caller = await channelLinkPorts().resolve("telegram", sender);
    for (let i = 0; i < 60; i++) expect(await caller?.admit?.("en")).toEqual({ allowed: true });
    expect(await caller?.admit?.("en")).toMatchObject({
      allowed: false,
      code: "assistant_channel_rate_limited",
    });
    const [row] = await linkRows(B.tenantId, B.frontDesk.userID);
    expect(row?.lastUsedAt).not.toBeNull();
  });

  it("a member identity can't issue (not a member any more): the sender reaches nothing", async () => {
    open();
    const sender = tgSender();
    await linkChat("telegram", sender, B.coach);
    vi.spyOn(linkReads, "memberAuth").mockResolvedValue(null);
    expect(await channelLinkPorts().resolve("telegram", sender)).toBeNull();
  });
});

describe("unlink, revoke and erasure remove links and routes", () => {
  it("revoking a link in Connected apps unlinks the channel: link and route gone, audited", async () => {
    open();
    const sender = tgSender();
    await linkChat("telegram", sender, A.otherGuardian);
    const [row] = await linkRows(A.tenantId, A.otherGuardian.userID);
    const audits = vi.spyOn(auditRecorded, "publish");
    const left = await assistant.revokeChannelLink(
      { id: row?.id ?? "" },
      { authData: A.otherGuardian },
    );
    expect(left.links).toEqual([]);
    expect(await routeCount("telegram", sender)).toBe(0);
    expect(await resolveLink("telegram", sender)).toBeNull();
    expect(audits.mock.calls.map((c) => c[0].action)).toContain("assistant.channel_unlinked");
    expect(JSON.stringify(audits.mock.calls)).not.toContain(sender);
  });

  it("STOP's UNLINK typed in the chat removes the route", async () => {
    open();
    const sender = tgSender();
    await linkChat("telegram", sender, B.otherGuardian);
    await applyChannelControl("telegram", sender, "unlink");
    expect(await routeCount("telegram", sender)).toBe(0);
  });

  it("account erasure removes the member's links, routes and a link they were confirming", async () => {
    open();
    const userId = newPublicId("user");
    const who = authAs({
      tenantID: A.tenantId,
      userID: userId,
      grants: [grant("guardian", A.rootPath)],
    });
    const linked = tgSender();
    await linkChat("telegram", linked, who);
    const pending = tgSender();
    const first = await linkReply("telegram", pending, "Hi", "en");
    const { code } = await confirm(who, tokenIn(first.text));
    await onAccountErased({ version: 1, userId });
    expect(await linkRows(A.tenantId, userId)).toEqual([]);
    expect(await routeCount("telegram", linked)).toBe(0);
    expect(await resolveLink("telegram", linked)).toBeNull();
    expect((await linkReply("telegram", pending, code, "en")).outcome).toBe("unlinked");
    expect(await resolveLink("telegram", pending)).toBeNull();
  });

  it("the member leaving the academy removes their routes", async () => {
    open();
    const userId = newPublicId("user");
    const who = authAs({
      tenantID: B.tenantId,
      userID: userId,
      grants: [grant("coach", B.rootPath)],
    });
    const sender = tgSender();
    await linkChat("telegram", sender, who);
    vi.mocked(consentReads.stillMember).mockResolvedValue(false);
    await onGrantRevoked({
      version: 1,
      dedupeKey: `grant.revoked:${newPublicId("grant")}`,
      tenantId: B.tenantId,
      kind: "revoked",
      grantId: newPublicId("grant"),
      userId,
      role: "coach",
      permission: null,
      scopePath: B.rootPath,
      occurredAt: new Date().toISOString(),
    });
    expect(await routeCount("telegram", sender)).toBe(0);
    expect(await resolveLink("telegram", sender)).toBeNull();
  });

  it("the academy erased: its routes go (global table), another academy's stay", async () => {
    open();
    const C = await opsWorld("link-c");
    const inC = tgSender();
    const inB = tgSender();
    await linkChat("telegram", inC, C.owner);
    await linkChat("telegram", inB, B.headCoach);
    await onTenantErasure({
      version: 1,
      dedupeKey: `erasure:${C.tenantId}:link:due`,
      tenantId: C.tenantId,
      kind: "due",
      source: "owner",
      eraseAfter: null,
      occurredAt: new Date().toISOString(),
    });
    expect(await routeCount("telegram", inC)).toBe(0);
    expect(await routeCount("telegram", inB)).toBe(1);
  });
});

describe("tenant isolation (security-tenancy-isolation-test)", () => {
  it("B lists none of A's links and can't revoke one; the endpoints take no tenant or user", async () => {
    open();
    await linkChat("telegram", tgSender(), A.guardian);
    expect((await assistant.channelLinks({ authData: B.guardian })).links).toEqual([]);
    const aLinks = await assistant.channelLinks({ authData: A.guardian });
    for (const l of aLinks.links)
      expect(
        await outcomeOf(assistant.revokeChannelLink({ id: l.id }, { authData: B.guardian })),
      ).toBe("assistant_channel_link_not_found");
    expect((await assistant.channelLinks({ authData: A.guardian })).links.length).toBe(
      aLinks.links.length,
    );
  });

  it("ACA-3108: the same person signed in to another academy lists, revokes and steps up none of this academy's links", async () => {
    open();
    const sender = tgSender();
    const who = authAs({ tenantID: A.tenantId, grants: [grant("owner", A.rootPath)] });
    await linkChat("telegram", sender, who);
    const [row] = await linkRows(A.tenantId, who.userID);
    const id = row?.id ?? "";
    expect(id).not.toBe("");
    // Same user id, B's session: the academy is the session's, so A's link is invisible there.
    const sameInB = authAs({
      tenantID: B.tenantId,
      userID: who.userID,
      grants: [grant("owner", B.rootPath)],
    });
    expect((await assistant.channelLinks({ authData: sameInB })).links).toEqual([]);
    expect(await outcomeOf(assistant.revokeChannelLink({ id }, { authData: sameInB }))).toBe(
      "assistant_channel_link_not_found",
    );
    // A's link is still live for its owner in A.
    expect((await assistant.channelLinks({ authData: who })).links.map((l) => l.id)).toEqual([id]);
  });

  it("an unwrapped query (no tenant set) reads zero links: RLS fails closed", async () => {
    open();
    await linkChat("telegram", tgSender(), A.coach);
    const rows = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ n: number }[]>("SELECT count(*)::int AS n FROM assistant_channel_links");
    expect(rows[0]?.n).toBe(0);
  });

  it("a route only says where to look: a route to a link that isn't live reaches nothing", async () => {
    open();
    const sender = tgSender();
    await linkChat("telegram", sender, B.guardian);
    await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.nativeUpdate(
        AssistantChannelLinkRow,
        { senderHash: senderHash("telegram", sender) ?? "", revokedAt: null },
        { expiresAt: new Date(Date.now() - MIN) },
      ),
    );
    expect(await routeCount("telegram", sender)).toBe(1);
    expect(await resolveLink("telegram", sender)).toBeNull();
  });
});
