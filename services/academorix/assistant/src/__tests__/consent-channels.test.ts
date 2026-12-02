import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assistant } from "~encore/clients";

import { opsWorld, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { grant, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  applyChannelControl,
  channelDelivery,
  consentReads,
  onGrantRevoked,
  purgeChannelLinks,
  type ChannelDeliveryDeps,
} from "../modules/ai_consent/functions/consent-channels";
import {
  CHANNEL_CONSENT_TEXT_VERSION,
  CONTROL_REPLY,
  senderHash,
  senderHint,
  type AcademyCeiling,
} from "../modules/ai_consent/functions/consent-channels-rule";
import {
  AssistantChannelConsentRow,
  AssistantChannelLinkRow,
  AssistantConnectorGrantRow,
  AssistantMessageRow,
  AssistantThreadRow,
} from "../database/entities/entities";
import { onTenantErasure } from "../modules/assistant/listeners/erasure.listener";
import { limitsDeps } from "../modules/ai_consent/functions/limits";
import { onAccountErased } from "../modules/data_lifecycle/listeners/member-erasure.listener";
import { getOrm } from "../database/orm";
import {
  AI_KILL_MESSAGE,
  AI_LIMIT_MESSAGE,
} from "../modules/ai_consent/functions/policy/limits-rule";
import { residencyFor } from "../modules/ai_consent/functions/policy/residency-api";
import { POLICY_CHANNEL_OFF } from "../modules/ai_consent/functions/policy/rules";
import { ASSISTANT_CHANNELS } from "../modules/ai_consent/functions/residency";
import { retentionWindowDays } from "../modules/data_lifecycle/services/retention-window.service";
import type { AssistantChannel } from "../modules/ai_consent/functions/security/channel-rules";
import { purgeOldThreads } from "../modules/data_lifecycle/actions/thread-retention.action";

/*
 * ACA-2755 (threat CN), the I/O side (Encore test: written, run by the suite, not by the
 * builder). A switch per channel stored as consent records under the academy's ceiling; STOP and
 * unlink in every channel; the delivery gate's refusal paths (switch off, link revoked, consent
 * missing or withdrawn, region unknown, children); transcripts 90 days at most; links, consents and
 * grants erased with the member, the leaver and the academy; tenant isolation.
 */

const DAY = 86_400_000;
let A: OpsWorld;
let B: OpsWorld;

const allOn: AcademyCeiling = {
  aiOn: true,
  channels: { whatsapp: true, telegram: true, email: true, apple: true, morning_brief: true },
};

/** Open the academy's ceiling (the AI switch and every channel flag) for the test. */
const openCeiling = () => {
  vi.spyOn(consentReads, "aiOn").mockResolvedValue(true);
  vi.spyOn(consentReads, "flagOn").mockResolvedValue(true);
};

const put = (who: AuthData, channel: string, on: boolean, key = idem()) =>
  assistant.setAiChannelConsent({ idempotencyKey: key, channel, on }, { authData: who });

const tenantOf = (who: AuthData) => who.tenantID ?? "";

const records = async (who: AuthData, channel?: string) =>
  withTenant(await getOrm(), { tenantID: tenantOf(who) }, (em) =>
    em.find(
      AssistantChannelConsentRow,
      { userId: who.userID, ...(channel ? { channel } : {}) },
      { orderBy: { recordedAt: "asc" } },
    ),
  );

/** A link between `senderId` and the member, verified unless said otherwise. */
async function seedLink(
  who: AuthData,
  channel: AssistantChannel,
  senderId: string,
  opts: { verified?: boolean; expiresInDays?: number; revokedDaysAgo?: number } = {},
) {
  const tenantID = tenantOf(who);
  const now = Date.now();
  return withTenant(await getOrm(), { tenantID }, async (em) => {
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", tenantID)],
    );
    const row = em.create(AssistantChannelLinkRow, {
      id: newPublicId("aiChannelLink"),
      tenantId: tenantID,
      userId: who.userID,
      channel,
      senderHash: senderHash(channel, senderId) ?? "",
      senderHint: senderHint(channel, senderId),
      verifiedAt: opts.verified === false ? null : new Date(now - DAY),
      createdAt: new Date(now - DAY),
      expiresAt: new Date(now + (opts.expiresInDays ?? 89) * DAY),
      lastUsedAt: null,
      revokedAt:
        opts.revokedDaysAgo === undefined ? null : new Date(now - opts.revokedDaysAgo * DAY),
      revokedReason: opts.revokedDaysAgo === undefined ? null : "unlink",
    });
    await em.flush();
    return row.id;
  });
}

/** A consent record written directly (a yes from the person's switch, at a given time). */
async function seedConsent(who: AuthData, channel: string, granted: boolean) {
  const tenantID = tenantOf(who);
  await withTenant(await getOrm(), { tenantID }, async (em) => {
    em.create(AssistantChannelConsentRow, {
      id: newPublicId("aiChannelConsent"),
      tenantId: tenantID,
      userId: who.userID,
      channel,
      granted,
      source: "settings",
      actorId: who.userID,
      textVersion: granted ? CHANNEL_CONSENT_TEXT_VERSION : null,
      recordedAt: new Date(),
    });
    await em.flush();
  });
}

const uniqueSender = (channel: AssistantChannel) =>
  channel === "whatsapp"
    ? `9715${Math.floor(Math.random() * 1e8)}`
    : channel === "email"
      ? `${newPublicId("event")}@example.com`
      : newPublicId("event");

const allowResidency: ChannelDeliveryDeps["residency"] = async () => ({ allowed: true });

const deps = (over: ChannelDeliveryDeps = {}): ChannelDeliveryDeps => ({
  ceiling: async () => allOn,
  eligible: async () => true,
  allowedAthletes: async () => new Set<string>(),
  residency: allowResidency,
  ...over,
});

beforeAll(async () => {
  A = await opsWorld("channels-a");
  B = await opsWorld("channels-b");
});

afterEach(() => {
  vi.restoreAllMocks();
  retentionWindowDays.setForTest(null);
});

describe("a switch per channel, under the academy's ceiling", () => {
  it("with the channel flags off (production), every switch is unavailable and off", async () => {
    const v = await assistant.aiChannelConsents({ authData: A.guardian });
    expect(v.channels.map((c) => c.channel)).toEqual([
      "whatsapp",
      "telegram",
      "email",
      "apple",
      "morning_brief",
    ]);
    expect(v.channels.every((c) => !c.available && !c.on && c.recordedAt === null)).toBe(true);
    expect(v.channels.find((c) => c.channel === "morning_brief")?.linked).toBeNull();
  });

  it("switching on under a closed ceiling is refused and records nothing", async () => {
    await expect(put(A.coach, "telegram", true)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    expect(await records(A.coach, "telegram")).toEqual([]);
  });

  it("switching on under an open ceiling records who, when, how and the consent text", async () => {
    openCeiling();
    const audits = vi.spyOn(auditRecorded, "publish");
    const v = await put(A.guardian, "whatsapp", true);
    expect(v.channels.find((c) => c.channel === "whatsapp")).toMatchObject({
      available: true,
      on: true,
      source: "settings",
    });
    const rows = await records(A.guardian, "whatsapp");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      granted: true,
      source: "settings",
      actorId: A.guardian.userID,
      textVersion: CHANNEL_CONSENT_TEXT_VERSION,
    });
    const ev = audits.mock.calls
      .map((c) => c[0])
      .find((e) => e.action === "assistant.channel_consent_changed");
    expect(ev).toMatchObject({
      tenantId: A.tenantId,
      target: { type: "ai_channel", id: "whatsapp" },
    });
    expect(JSON.stringify(ev?.changes ?? [])).toContain('"after":"on"');
  });

  it("the same answer again records nothing and audits nothing", async () => {
    openCeiling();
    await put(A.frontDesk, "email", true);
    const audits = vi.spyOn(auditRecorded, "publish");
    await put(A.frontDesk, "email", true);
    expect(await records(A.frontDesk, "email")).toHaveLength(1);
    expect(audits.mock.calls.some((c) => c[0].action === "assistant.channel_consent_changed")).toBe(
      false,
    );
  });

  it("the same idempotency key replays: one record", async () => {
    openCeiling();
    const key = idem();
    await put(A.headCoach, "apple", true, key);
    await put(A.headCoach, "apple", true, key);
    expect(await records(A.headCoach, "apple")).toHaveLength(1);
  });

  it("switching off is never refused, even after the academy closed the ceiling", async () => {
    openCeiling();
    await put(A.owner, "morning_brief", true);
    vi.restoreAllMocks();
    const v = await put(A.owner, "morning_brief", false);
    expect(v.channels.find((c) => c.channel === "morning_brief")).toMatchObject({
      available: false,
      on: false,
    });
    expect((await records(A.owner, "morning_brief")).map((r) => r.granted)).toEqual([true, false]);
  });

  it("a role without AI can't switch on: eligibility is read on the server from the grants", async () => {
    openCeiling();
    const medical: AuthData = { ...A.guardian, grants: [grant("medical", A.rootPath)] };
    const v = await assistant.aiChannelConsents({ authData: medical });
    expect(v.eligible).toBe(false);
    expect(v.channels.every((c) => !c.available)).toBe(true);
    await expect(put(medical, "whatsapp", true)).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("an unknown channel is invalid; the brief has no link to unlink", async () => {
    await expect(put(A.guardian, "sms", true)).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      assistant.unlinkAiChannel({ channel: "morning_brief" }, { authData: A.guardian }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("consent records are never edited, and the database refuses a yes from anything but the switch", async () => {
    openCeiling();
    await put(B.guardian, "whatsapp", true);
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute("UPDATE assistant_channel_consents SET granted = false"),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO assistant_channel_consents (id, tenant_id, user_id, channel, granted, source, text_version, recorded_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'whatsapp', true, 'stop_reply', 'x-1', now())`,
          [
            fromPublicId("aiChannelConsent", newPublicId("aiChannelConsent")),
            fromPublicId("tenant", B.tenantId),
            fromPublicId("user", B.guardian.userID),
          ],
        ),
      ),
    ).rejects.toThrow();
  });
});

describe("unlink in the app", () => {
  it("revokes every live link of the caller on that channel and withdraws its consent", async () => {
    await seedConsent(A.coach, "whatsapp", true);
    const sender = uniqueSender("whatsapp");
    await seedLink(A.coach, "whatsapp", sender);
    const before = await assistant.aiChannelConsents({ authData: A.coach });
    expect(before.channels.find((c) => c.channel === "whatsapp")).toMatchObject({
      linked: true,
      linkHint: senderHint("whatsapp", sender),
    });
    const audits = vi.spyOn(auditRecorded, "publish");
    const v = await assistant.unlinkAiChannel({ channel: "whatsapp" }, { authData: A.coach });
    expect(v.channels.find((c) => c.channel === "whatsapp")).toMatchObject({
      linked: false,
      on: false,
      source: "unlink",
    });
    const links = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AssistantChannelLinkRow, { userId: A.coach.userID, channel: "whatsapp" }),
    );
    expect(links.every((l) => l.revokedAt !== null && l.revokedReason === "unlink")).toBe(true);
    expect(audits.mock.calls.some((c) => c[0].action === "assistant.channel_unlinked")).toBe(true);
  });

  it("works with every flag off, and a second unlink changes and audits nothing", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    await assistant.unlinkAiChannel({ channel: "telegram" }, { authData: A.coach });
    expect(audits.mock.calls.some((c) => c[0].action === "assistant.channel_unlinked")).toBe(false);
  });
});

describe("STOP and UNLINK typed in every channel", () => {
  it.each(ASSISTANT_CHANNELS)(
    "%s: STOP withdraws in every academy the sender is linked to; the links stay",
    async (channel) => {
      const sender = uniqueSender(channel);
      await seedLink(A.guardian, channel, sender);
      await seedLink(B.guardian, channel, sender);
      await seedConsent(A.guardian, channel, true);
      await seedConsent(B.guardian, channel, true);
      const audits = vi.spyOn(auditRecorded, "publish");
      const r = await applyChannelControl(channel, sender, "STOP");
      expect(r).toEqual({ control: "stop", reply: CONTROL_REPLY.stop.en, academies: 2 });
      for (const who of [A.guardian, B.guardian]) {
        const last = (await records(who, channel)).at(-1);
        expect(last).toMatchObject({ granted: false, source: "stop_reply", actorId: who.userID });
      }
      expect(
        audits.mock.calls.filter((c) => c[0].action === "assistant.channel_stopped"),
      ).toHaveLength(2);
      // A replayed STOP changes nothing and records nothing twice.
      const again = await applyChannelControl(channel, sender, "stop");
      expect(again?.academies).toBe(0);
      expect((await records(A.guardian, channel)).filter((x) => !x.granted)).toHaveLength(1);
      const live = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.count(AssistantChannelLinkRow, { userId: A.guardian.userID, channel, revokedAt: null }),
      );
      expect(live).toBe(1);
      await applyChannelControl(channel, sender, "unlink");
    },
  );

  it.each(ASSISTANT_CHANNELS)("%s: UNLINK revokes the links and withdraws", async (channel) => {
    const sender = uniqueSender(channel);
    await seedLink(A.frontDesk, channel, sender);
    await seedConsent(A.frontDesk, channel, true);
    const r = await applyChannelControl(channel, sender, "فك الربط");
    expect(r).toEqual({ control: "unlink", reply: CONTROL_REPLY.unlink.ar, academies: 1 });
    const links = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AssistantChannelLinkRow, { userId: A.frontDesk.userID, channel }),
    );
    expect(links.every((l) => l.revokedAt !== null)).toBe(true);
    expect((await records(A.frontDesk, channel)).at(-1)).toMatchObject({
      granted: false,
      source: "unlink",
    });
  });

  it("an unknown sender gets the very same reply (no existence leak) and nothing changes", async () => {
    const r = await applyChannelControl("whatsapp", uniqueSender("whatsapp"), "STOP");
    expect(r).toEqual({ control: "stop", reply: CONTROL_REPLY.stop.en, academies: 0 });
  });

  it("any other message is not a control and changes nothing", async () => {
    const sender = uniqueSender("telegram");
    await seedLink(A.owner, "telegram", sender);
    await seedConsent(A.owner, "telegram", true);
    expect(await applyChannelControl("telegram", sender, "stop the session at 5")).toBeNull();
    expect(await applyChannelControl("telegram", sender, "START")).toBeNull();
    expect((await records(A.owner, "telegram")).at(-1)?.granted).toBe(true);
  });
});

describe("the delivery gate (refusal paths)", () => {
  it("passes a linked member who switched the channel on; children only with the guardian's AI consent", async () => {
    await seedLink(B.coach, "whatsapp", uniqueSender("whatsapp"));
    await seedConsent(B.coach, "whatsapp", true);
    const v = await channelDelivery(B.coach, "whatsapp", {
      athleteIds: ["ath_a", "ath_b", "ath_c"],
      deps: deps({ allowedAthletes: async () => new Set(["ath_b"]) }),
    });
    expect(v).toEqual({ allowed: true, athletes: { kept: ["ath_b"], withheld: 2 } });
  });

  it("switch off: the academy's AI switch, then the channel's ceiling", async () => {
    await seedLink(B.frontDesk, "email", uniqueSender("email"));
    await seedConsent(B.frontDesk, "email", true);
    const off = await channelDelivery(B.frontDesk, "email", {
      deps: deps({ ceiling: async () => ({ ...allOn, aiOn: false }) }),
    });
    expect(off).toMatchObject({ allowed: false, reason: "academy_ai_off" });
    const closed = await channelDelivery(B.frontDesk, "email", {
      deps: deps({
        ceiling: async () => ({ ...allOn, channels: { ...allOn.channels, email: false } }),
      }),
    });
    expect(closed).toMatchObject({ allowed: false, code: "assistant_channel_off" });
    // With the real reads every flag is off: refused.
    const live = await channelDelivery(B.frontDesk, "email", {
      deps: { residency: allowResidency },
    });
    expect(live.allowed).toBe(false);
  });

  it("link revoked, expired or never verified: not linked", async () => {
    await seedConsent(B.owner, "apple", true);
    await seedLink(B.owner, "apple", uniqueSender("apple"), { revokedDaysAgo: 1 });
    expect(await channelDelivery(B.owner, "apple", { deps: deps() })).toMatchObject({
      reason: "not_linked",
    });
    await seedLink(B.owner, "apple", uniqueSender("apple"), { verified: false });
    expect(await channelDelivery(B.owner, "apple", { deps: deps() })).toMatchObject({
      reason: "not_linked",
    });
  });

  it("consent missing, then withdrawn by STOP", async () => {
    const sender = uniqueSender("telegram");
    await seedLink(B.headCoach, "telegram", sender);
    expect(await channelDelivery(B.headCoach, "telegram", { deps: deps() })).toMatchObject({
      reason: "consent_missing",
    });
    await seedConsent(B.headCoach, "telegram", true);
    expect((await channelDelivery(B.headCoach, "telegram", { deps: deps() })).allowed).toBe(true);
    await applyChannelControl("telegram", sender, "СТОП");
    expect(await channelDelivery(B.headCoach, "telegram", { deps: deps() })).toMatchObject({
      reason: "consent_withdrawn",
    });
  });

  it("the morning brief needs its own yes", async () => {
    await seedLink(B.otherGuardian, "whatsapp", uniqueSender("whatsapp"));
    await seedConsent(B.otherGuardian, "whatsapp", true);
    expect(
      await channelDelivery(B.otherGuardian, "whatsapp", { brief: true, deps: deps() }),
    ).toMatchObject({ reason: "brief_consent_missing" });
    await seedConsent(B.otherGuardian, "morning_brief", true);
    expect(
      (await channelDelivery(B.otherGuardian, "whatsapp", { brief: true, deps: deps() })).allowed,
    ).toBe(true);
  });

  it("region unknown: refused by the residency rule with its code; today's live rule refuses every channel", async () => {
    await seedLink(B.guardian, "email", uniqueSender("email"));
    await seedConsent(B.guardian, "email", true);
    const unknown = await channelDelivery(B.guardian, "email", {
      deps: deps({
        residency: async (a, channel, children) => {
          const v = await residencyFor(a, "channel", {
            channel,
            children,
            deps: { region: async () => "unknown" },
          });
          return v.allowed
            ? { allowed: true }
            : { allowed: false, code: v.code, message: v.message };
        },
      }),
    });
    expect(unknown).toMatchObject({
      allowed: false,
      reason: "residency",
      code: "assistant_residency_region_unknown",
    });
    const live = await channelDelivery(B.guardian, "email", {
      deps: { ceiling: async () => allOn, eligible: async () => true },
    });
    expect(live).toMatchObject({ allowed: false, reason: "residency" });
  });

  it("tenant isolation: a link and a yes in academy A open nothing for the same person's session in B", async () => {
    const sender = uniqueSender("whatsapp");
    await seedLink(A.owner, "whatsapp", sender);
    await seedConsent(A.owner, "whatsapp", true);
    const asB: AuthData = { ...A.owner, tenantID: B.tenantId };
    expect(await channelDelivery(asB, "whatsapp", { deps: deps() })).toMatchObject({
      reason: "not_linked",
    });
    const noTenant: AuthData = { ...A.owner, tenantID: null };
    expect(await channelDelivery(noTenant, "whatsapp", { deps: deps() })).toMatchObject({
      reason: "not_linked",
    });
  });
});

describe("channel transcripts: 90 days at most", () => {
  /*
   * ACA-3140: the fixture wrote a message before its thread. The foreign-key chain is
   * known_tenants (the purge's list of academies; no FK) → assistant_threads →
   * assistant_messages (thread_id REFERENCES assistant_threads ON DELETE CASCADE). thread_id is a
   * plain column on the entity (no relation), so MikroORM can't order one flush holding both: the
   * thread is flushed first, then its messages, as the product does (create, then append).
   *
   * Every test seeds its own rows (fresh ids) aged against one fixed `at` handed to the purge, so
   * the 89 / 90 / 91-day edges are exact and nothing depends on another test, the clock or the run
   * order. Assertions are per row id, never global counts: other files share the database.
   */
  interface Seeded {
    thread: string;
    messages: string[];
  }

  /** A conversation whose messages were written `ages` days before `at` (its last one = youngest). */
  async function seedThread(
    who: AuthData,
    channel: AssistantChannel | null,
    at: Date,
    ages: number[],
  ): Promise<Seeded> {
    const tenantID = tenantOf(who);
    const ago = (days: number) => new Date(at.getTime() - days * DAY);
    const first = ago(Math.max(...ages));
    const last = ago(Math.min(...ages));
    return withTenant(await getOrm(), { tenantID }, async (em) => {
      await em.execute(
        "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
        [fromPublicId("tenant", tenantID)],
      );
      const thread = em.create(AssistantThreadRow, {
        id: newPublicId("aiThread"),
        tenantId: tenantID,
        userId: who.userID,
        title: "Who is missing today?",
        titleSource: "user",
        sample: false,
        channel,
        createdAt: first,
        updatedAt: last,
        lastMessageAt: last,
      });
      // The parent row first: one flush would not order the two inserts (thread_id is a plain column).
      await em.flush();
      const messages = ages.map(
        (days) =>
          em.create(AssistantMessageRow, {
            id: newPublicId("aiMessage"),
            tenantId: tenantID,
            threadId: thread.id,
            userId: who.userID,
            role: "user",
            kind: "message",
            text: "Who is missing today?",
            status: "done",
            createdAt: ago(days),
          }).id,
      );
      await em.flush();
      return { thread: thread.id, messages };
    });
  }

  const threadExists = async (who: AuthData, id: string) =>
    (await withTenant(await getOrm(), { tenantID: tenantOf(who) }, (em) =>
      em.count(AssistantThreadRow, { id }),
    )) === 1;

  /** The ids among `ids` still stored in the caller's academy. */
  const messagesLeft = async (who: AuthData, ids: string[]) =>
    (
      await withTenant(await getOrm(), { tenantID: tenantOf(who) }, (em) =>
        em.find(AssistantMessageRow, { id: { $in: ids } }, { fields: ["id"] }),
      )
    )
      .map((m) => m.id)
      .sort();

  const purgeAt = (at: Date) => purgeOldThreads({ at: at.toISOString() });

  it("a channel conversation older than 90 days goes with its messages; 89 and exactly 90 days stay", async () => {
    const at = new Date();
    const d91 = await seedThread(A.guardian, "whatsapp", at, [91]);
    const d90 = await seedThread(A.guardian, "whatsapp", at, [90]);
    const d89 = await seedThread(A.guardian, "whatsapp", at, [89]);
    const d95 = await seedThread(A.guardian, "telegram", at, [95]);
    const r = await purgeAt(at);
    expect(r.transcripts).toBeGreaterThanOrEqual(2);
    expect(await threadExists(A.guardian, d91.thread)).toBe(false);
    expect(await threadExists(A.guardian, d95.thread)).toBe(false);
    expect(await messagesLeft(A.guardian, [...d91.messages, ...d95.messages])).toEqual([]);
    expect(await threadExists(A.guardian, d90.thread)).toBe(true);
    expect(await threadExists(A.guardian, d89.thread)).toBe(true);
    expect(await messagesLeft(A.guardian, [...d90.messages, ...d89.messages])).toEqual(
      [...d90.messages, ...d89.messages].sort(),
    );
  });

  it("a channel conversation still in use loses only its messages older than 90 days", async () => {
    const at = new Date();
    const live = await seedThread(A.guardian, "email", at, [120, 91, 90, 10]);
    const [m120, m91, m90, m10] = live.messages as [string, string, string, string];
    await purgeAt(at);
    expect(await threadExists(A.guardian, live.thread)).toBe(true);
    expect(await messagesLeft(A.guardian, live.messages)).toEqual([m90, m10].sort());
    expect(await messagesLeft(A.guardian, [m120, m91])).toEqual([]);
  });

  it("with the working-copy window set to 365 days, channel transcripts still go at 90; in-app threads stay", async () => {
    retentionWindowDays.setForTest({ "retention.ai.workingCopyDays": 365 });
    const at = new Date();
    const channel = await seedThread(A.coach, "telegram", at, [120]);
    const inApp = await seedThread(A.coach, null, at, [120]);
    const inAppMixed = await seedThread(A.coach, null, at, [200, 91, 5]);
    const r = await purgeAt(at);
    expect(r.transcripts).toBeGreaterThanOrEqual(1);
    expect(await threadExists(A.coach, channel.thread)).toBe(false);
    expect(await messagesLeft(A.coach, channel.messages)).toEqual([]);
    expect(await threadExists(A.coach, inApp.thread)).toBe(true);
    expect(await threadExists(A.coach, inAppMixed.thread)).toBe(true);
    const kept = [...inApp.messages, ...inAppMixed.messages];
    expect(await messagesLeft(A.coach, kept)).toEqual(kept.sort());
  });

  it("each academy is purged inside its own scope: B's expired rows go, B's young rows stay, and neither academy sees the other's", async () => {
    const at = new Date();
    const aOld = await seedThread(A.guardian, "whatsapp", at, [91]);
    const aYoung = await seedThread(A.guardian, "whatsapp", at, [30]);
    const bOld = await seedThread(B.guardian, "whatsapp", at, [91]);
    const bYoung = await seedThread(B.guardian, "whatsapp", at, [30]);
    await purgeAt(at);
    expect(await threadExists(A.guardian, aOld.thread)).toBe(false);
    expect(await threadExists(B.guardian, bOld.thread)).toBe(false);
    expect(await messagesLeft(B.guardian, bOld.messages)).toEqual([]);
    expect(await threadExists(A.guardian, aYoung.thread)).toBe(true);
    expect(await threadExists(B.guardian, bYoung.thread)).toBe(true);
    expect(await messagesLeft(B.guardian, bYoung.messages)).toEqual(bYoung.messages);
    // RLS: the survivors are read only inside their own academy.
    expect(await threadExists(B.guardian, aYoung.thread)).toBe(false);
    expect(await threadExists(A.guardian, bYoung.thread)).toBe(false);
  });

  it("links and consent records are not transcripts: the purge leaves them alone", async () => {
    const at = new Date();
    const link = await seedLink(A.otherGuardian, "telegram", uniqueSender("telegram"));
    await seedConsent(A.otherGuardian, "telegram", true);
    const consentsBefore = (await records(A.otherGuardian, "telegram")).map((c) => c.id);
    const old = await seedThread(A.otherGuardian, "telegram", at, [91]);
    await purgeAt(at);
    expect(await threadExists(A.otherGuardian, old.thread)).toBe(false);
    expect((await records(A.otherGuardian, "telegram")).map((c) => c.id)).toEqual(consentsBefore);
    const links = await withTenant(await getOrm(), { tenantID: tenantOf(A.otherGuardian) }, (em) =>
      em.count(AssistantChannelLinkRow, { id: link }),
    );
    expect(links).toBe(1);
  });

  it("idempotent: a second run at the same moment removes nothing more", async () => {
    const at = new Date();
    const old = await seedThread(A.headCoach, "apple", at, [100]);
    const kept = await seedThread(A.headCoach, "apple", at, [120, 90, 1]);
    await purgeAt(at);
    const afterFirst = await messagesLeft(A.headCoach, kept.messages);
    await purgeAt(at);
    expect(await threadExists(A.headCoach, old.thread)).toBe(false);
    expect(await threadExists(A.headCoach, kept.thread)).toBe(true);
    expect(await messagesLeft(A.headCoach, kept.messages)).toEqual(afterFirst);
    expect(afterFirst).toEqual([kept.messages[1]!, kept.messages[2]!].sort());
  });
});

describe("erasure: links, consents and grants go with the member and the academy", () => {
  it("the member's account erased: their links and consent records go in every academy, others stay", async () => {
    const who = A.otherGuardian;
    await seedLink(who, "email", uniqueSender("email"));
    await seedConsent(who, "email", true);
    await seedLink(A.owner, "apple", uniqueSender("apple"));
    const out = await onAccountErased({ version: 1, userId: who.userID });
    expect(out.channels).toBeGreaterThanOrEqual(1);
    expect(await records(who)).toEqual([]);
    const ownerLinks = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.count(AssistantChannelLinkRow, { userId: A.owner.userID }),
    );
    expect(ownerLinks).toBeGreaterThan(0);
  });

  it("a member who left: links, consent records and connector grants erased; a member who stays keeps them", async () => {
    await seedLink(B.frontDesk, "apple", uniqueSender("apple"));
    await seedConsent(B.frontDesk, "apple", true);
    await withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => {
      em.create(AssistantConnectorGrantRow, {
        id: newPublicId("aiConnectorGrant"),
        tenantId: B.tenantId,
        userId: B.frontDesk.userID,
        clientId: "claude",
        clientName: "Claude",
        scopes: ["billing.read"],
        tokenHash: "a".repeat(64),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 90 * DAY),
        lastUsedAt: null,
        revokedAt: null,
      });
      await em.flush();
    });
    const msg = {
      version: 1 as const,
      dedupeKey: `grant.revoked:${newPublicId("grant")}`,
      tenantId: B.tenantId,
      kind: "revoked" as const,
      grantId: newPublicId("grant"),
      userId: B.frontDesk.userID,
      role: "front_desk",
      permission: null,
      scopePath: B.rootPath,
      occurredAt: new Date().toISOString(),
    };
    const stays = vi.spyOn(consentReads, "stillMember").mockResolvedValue(true);
    expect(await onGrantRevoked(msg)).toEqual({ links: 0, consents: 0, grants: 0 });
    expect(await onGrantRevoked({ ...msg, kind: "given" })).toEqual({
      links: 0,
      consents: 0,
      grants: 0,
    });
    stays.mockResolvedValue(false);
    const out = await onGrantRevoked(msg);
    expect(out.links).toBeGreaterThanOrEqual(1);
    expect(out.consents).toBeGreaterThanOrEqual(1);
    expect(out.grants).toBe(1);
    expect(await records(B.frontDesk)).toEqual([]);
    // A failed membership read is redelivered, never guessed.
    stays.mockRejectedValue(new Error("iam down"));
    await expect(onGrantRevoked(msg)).rejects.toThrow();
  });

  it("the academy erased: its links and consent records go, the other academy's stay", async () => {
    const C = await opsWorld("channels-c");
    await seedLink(C.owner, "whatsapp", uniqueSender("whatsapp"));
    await seedConsent(C.owner, "whatsapp", true);
    await seedLink(B.owner, "whatsapp", uniqueSender("whatsapp"));
    await onTenantErasure({
      version: 1,
      dedupeKey: `erasure:${C.tenantId}:test:due`,
      tenantId: C.tenantId,
      kind: "due",
      source: "owner",
      eraseAfter: null,
      occurredAt: new Date().toISOString(),
    });
    const left = await withTenant(await getOrm(), { tenantID: C.tenantId }, async (em) => ({
      links: await em.count(AssistantChannelLinkRow, {}),
      consents: await em.count(AssistantChannelConsentRow, {}),
    }));
    expect(left).toEqual({ links: 0, consents: 0 });
    const bLinks = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.count(AssistantChannelLinkRow, { userId: B.owner.userID }),
    );
    expect(bLinks).toBeGreaterThan(0);
  });

  it("revoked or expired links are purged after 30 days; live ones stay", async () => {
    const old = await seedLink(A.headCoach, "email", uniqueSender("email"), { revokedDaysAgo: 40 });
    const recent = await seedLink(A.headCoach, "email", uniqueSender("email"), {
      revokedDaysAgo: 5,
    });
    await purgeChannelLinks({});
    const ids = await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) =>
      (await em.find(AssistantChannelLinkRow, { userId: A.headCoach.userID })).map((l) => l.id),
    );
    expect(ids).not.toContain(old);
    expect(ids).toContain(recent);
  });
});

describe("tenant isolation (security-tenancy-isolation-test)", () => {
  it("B never sees or changes A's switches; the endpoints take no tenant or user", async () => {
    openCeiling();
    await put(A.guardian, "telegram", true);
    const seenByB = await assistant.aiChannelConsents({ authData: B.guardian });
    expect(seenByB.channels.find((c) => c.channel === "telegram")?.on).toBe(false);
    await put(B.guardian, "telegram", false);
    expect((await records(A.guardian, "telegram")).at(-1)?.granted).toBe(true);
  });

  it("an unwrapped query (no tenant set) returns zero rows on both tables: RLS fails closed", async () => {
    await seedConsent(A.guardian, "apple", true);
    await seedLink(A.guardian, "apple", uniqueSender("apple"));
    const conn = (await getOrm()).em.fork().getConnection();
    for (const table of ["assistant_channel_consents", "assistant_channel_links"]) {
      const rows = await conn.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
      expect(rows[0]?.n, table).toBe("0");
    }
    const fromB = await withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => ({
      seen: await em.count(AssistantChannelLinkRow, { userId: A.guardian.userID }),
      deleted: await em.nativeDelete(AssistantChannelConsentRow, { userId: A.guardian.userID }),
    }));
    expect(fromB).toEqual({ seen: 0, deleted: 0 });
  });
});

describe("limits and kill switches per link (ACA-2746)", () => {
  it("the platform's ai.engine off answers before the academy's switch, with its fixed words", async () => {
    await seedLink(A.headCoach, "whatsapp", uniqueSender("whatsapp"));
    await seedConsent(A.headCoach, "whatsapp", true);
    const v = await channelDelivery(A.headCoach, "whatsapp", {
      deps: deps({ ceiling: async () => ({ ...allOn, platformOn: false, aiOn: false }) }),
    });
    expect(v).toEqual({
      allowed: false,
      reason: "platform_ai_off",
      code: "assistant_channel_platform_ai_off",
      message: AI_KILL_MESSAGE.platform,
    });
    const academyOff = await channelDelivery(A.headCoach, "whatsapp", {
      deps: deps({ ceiling: async () => ({ ...allOn, aiOn: false }) }),
    });
    expect(academyOff).toMatchObject({
      reason: "academy_ai_off",
      message: AI_KILL_MESSAGE.academy,
    });
  });

  it("over the link's allowance a message is refused with the seconds to wait; a reply is not counted", async () => {
    await seedLink(A.coach, "telegram", uniqueSender("telegram"));
    await seedConsent(A.coach, "telegram", true);
    const asked: string[] = [];
    const refused = await channelDelivery(A.coach, "telegram", {
      deps: deps({
        limit: async (_a, linkId) => {
          asked.push(linkId);
          return {
            ok: false,
            reason: "per_minute",
            subject: "link",
            code: "assistant_ai_limit_per_minute",
            message: AI_LIMIT_MESSAGE.per_minute,
            retryAfter: 12,
          };
        },
      }),
    });
    expect(refused).toEqual({
      allowed: false,
      reason: "rate_limited",
      code: "assistant_ai_limit_per_minute",
      message: AI_LIMIT_MESSAGE.per_minute,
      retryAfter: 12,
    });
    expect(asked).toHaveLength(1);
    // A reply to the message already counted is not asked again.
    const reply = await channelDelivery(A.coach, "telegram", {
      reply: true,
      deps: deps({
        limit: async () => {
          throw new Error("a reply is never counted");
        },
      }),
    });
    expect(reply).toEqual({ allowed: true, athletes: { kept: [], withheld: 0 } });
  });

  it("live counters: the academy's lower policy per link, counted only after every other rule passed", async () => {
    vi.spyOn(limitsDeps, "now").mockReturnValue(Date.UTC(2031, 5, 1, 12, 0, 0));
    vi.spyOn(limitsDeps, "academyOverride").mockResolvedValue({ perMinute: 2 });
    await seedLink(A.frontDesk, "email", uniqueSender("email"));
    await seedConsent(A.frontDesk, "email", true);
    for (let i = 0; i < 2; i++)
      expect((await channelDelivery(A.frontDesk, "email", { deps: deps() })).allowed).toBe(true);
    // Refused by a rule above: nothing counted (the third message below is still the one refused).
    const off = await channelDelivery(A.frontDesk, "email", {
      deps: deps({ ceiling: async () => ({ ...allOn, aiOn: false }) }),
    });
    expect(off).toMatchObject({ reason: "academy_ai_off" });
    expect(await channelDelivery(A.frontDesk, "email", { deps: deps() })).toMatchObject({
      allowed: false,
      reason: "rate_limited",
      code: "assistant_ai_limit_per_minute",
      retryAfter: 60,
    });
    expect(
      (await channelDelivery(A.frontDesk, "email", { reply: true, deps: deps() })).allowed,
    ).toBe(true);
  });

  it("ACA-2744: the academy's AI policy is read on every call, before residency and the counters", async () => {
    await seedLink(B.frontDesk, "email", uniqueSender("email"));
    await seedConsent(B.frontDesk, "email", true);
    const nothingAfter: ChannelDeliveryDeps = {
      residency: async () => {
        throw new Error("residency is read after the policy");
      },
      limit: async () => {
        throw new Error("a message the policy refused is never counted");
      },
    };
    expect(
      await channelDelivery(B.frontDesk, "email", {
        deps: deps({ ...nothingAfter, policy: async () => "channel_off" }),
      }),
    ).toEqual({
      allowed: false,
      reason: "policy_channel_off",
      code: "assistant_policy_channel_off",
      message: POLICY_CHANNEL_OFF,
    });
    expect(
      await channelDelivery(B.frontDesk, "email", {
        deps: deps({ ...nothingAfter, policy: async () => "role_cannot_connect" }),
      }),
    ).toMatchObject({
      allowed: false,
      reason: "policy_role_cannot_connect",
      code: "assistant_policy_role_cannot_connect",
    });
    // A conversation asks for the channel and the role; the brief for the channel only.
    const asked: [string, boolean][] = [];
    const record: ChannelDeliveryDeps["policy"] = async (_a, channel, brief) => {
      asked.push([channel, brief]);
      return null;
    };
    expect(
      (await channelDelivery(B.frontDesk, "email", { deps: deps({ policy: record }) })).allowed,
    ).toBe(true);
    expect(asked).toEqual([["email", false]]);
    // The live check with `ai.policies` off (the default here) narrows nothing.
    expect((await channelDelivery(B.frontDesk, "email", { deps: deps() })).allowed).toBe(true);
  });
});
