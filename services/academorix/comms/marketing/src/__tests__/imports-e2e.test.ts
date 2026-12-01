import { emptyAudience, type MarketingContent } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, marketing, notifications, people } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  letters,
  type TestWorld,
} from "../../../../academy/people/src/__tests__/testing";
import { dispatchTenant } from "../modules/campaigns/services/campaigns.service";
import { effectiveFor } from "../modules/consent/services/consent.service";
import { confirmByToken, sendConfirmations } from "../modules/consent/actions/imports.action";
import { getOrm } from "../database/orm";
import { tid } from "../modules/campaigns/services/tenant-sql.service";

/*
 * ACA-2248: two end-to-end guards on the CSV contact import (spec 048 row 2.75), through the real
 * endpoints and the real dispatcher.
 *
 *  1. An imported contact who has NOT confirmed gets nothing: the import only writes
 *     `pending_double_opt_in` / `import_declared`, which never counts as an opt-in, so a
 *     promotional campaign creates no `sends` row for them on any channel and the audience
 *     counts them as excluded for no consent. Their own confirmation (the double opt-in link)
 *     is the only thing that puts them in the next send.
 *  2. A minor never becomes a marketing contact: a CSV carrying a minor athlete's details or a
 *     minor's own login address produces no consent row and no confirmation mail, while a
 *     guardian and an adult athlete (18+) in the same file do.
 */

const content: MarketingContent = {
  default: { en: { subject: "Open day", title: "Open day", body: "Join us on Saturday." } },
};

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const CHANNELS = ["in_app", "push", "email"] as const;

/** 12:00 Dubai, outside quiet hours. */
const DAYTIME = () => {
  const d = new Date();
  d.setUTCHours(8, 0, 0, 0);
  if (d.getTime() < Date.now()) d.setUTCDate(d.getUTCDate() + 1);
  return d;
};

/** A date of birth `years` years ago (mid January: the age is stable all year). */
const dobYearsAgo = (years: number) => `${new Date().getUTCFullYear() - years}-01-15`;

const inTenant = async <T>(W: TestWorld, fn: (em: EntityManager) => Promise<T>): Promise<T> =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, fn);

const effective = (W: TestWorld, userId: string) =>
  inTenant(W, async (em) => (await effectiveFor(em, [userId])).get(userId)!);

/** Every `sends` row of the academy, optionally for one campaign or one person. */
const sendsOf = (W: TestWorld, by: { campaignId?: string; userId?: string } = {}) =>
  inTenant(W, (em) =>
    em.execute<{ user_id: string; channel: string; status: string }[]>(
      `SELECT user_id::text AS user_id, channel, status FROM sends
        WHERE tenant_id = ?::uuid
          AND (?::uuid IS NULL OR campaign_id = ?::uuid)
          AND (?::uuid IS NULL OR user_id = ?::uuid)`,
      [
        tid(em),
        by.campaignId ? fromPublicId("campaign", by.campaignId) : null,
        by.campaignId ? fromPublicId("campaign", by.campaignId) : null,
        by.userId ? fromPublicId("user", by.userId) : null,
        by.userId ? fromPublicId("user", by.userId) : null,
      ],
    ),
  );

const consentRowsOf = (W: TestWorld, userId: string) =>
  inTenant(W, (em) =>
    em.execute<{ channel: string; value: string; source: string }[]>(
      `SELECT channel, value, source FROM consent_records
        WHERE tenant_id = ?::uuid AND user_id = ?::uuid ORDER BY channel`,
      [tid(em), fromPublicId("user", userId)],
    ),
  );

const confirmationsOf = (W: TestWorld, userId: string) =>
  inTenant(W, (em) =>
    em.execute<{ status: string }[]>(
      `SELECT status FROM consent_confirmations WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
      [tid(em), fromPublicId("user", userId)],
    ),
  );

/** Give a sent confirmation a token the test knows (the real one only exists in the email). */
const knownToken = async (W: TestWorld, userId: string) => {
  const token = `${W.tenantId}.test-${Math.random().toString(36).slice(2)}`;
  await inTenant(W, (em) =>
    em.execute(
      `UPDATE consent_confirmations SET token_hash = ? WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
      [sha256Hex(token), tid(em), fromPublicId("user", userId)],
    ),
  );
  return token;
};

/** A real identity account with an address, active in the academy (what the import matches on). */
async function member(W: TestWorld, name: string): Promise<{ userId: string; email: string }> {
  const email = `${testSlug("mkimp")}@example.test`;
  const u = await identity.createUser({
    email,
    name,
    password: null,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Member",
  });
  await identity.addMembership({
    userId: u.userId,
    tenantId: W.tenantId,
    personas: [],
    requireVerified: false,
  });
  return { userId: u.userId, email };
}

const IMPORT = {
  channels: [...CHANNELS],
  evidence: "Open day sign-up sheet",
};

describe("ACA-2248: an unconfirmed import is never sent to", () => {
  let W: TestWorld;
  /** Imported from the CSV, never confirmed (until the test confirms). */
  let guardian: string;
  let guardianEmail: string;
  /** A control: opted in by staff on every channel, so a campaign has someone to send to. */
  let control: string;

  const consentAll = async (userId: string) => {
    const s = await marketing.marketingSettings({ authData: W.owner });
    await marketing.recordMarketingConsent(
      {
        idempotencyKey: idem(),
        userId,
        channels: [...CHANNELS],
        value: "opt_in",
        source: "console_staff",
        textVersion: s.consentTextVersion,
        evidence: "Paper form",
      },
      { authData: W.owner },
    );
  };

  beforeAll(async () => {
    W = await buildTestWorld("mkimpa");
    const d = draft(W.teams.u10.id);
    guardianEmail = (d.guardians[0] as { email: string }).email;
    guardian = (await people.createAthlete(d as never, { authData: W.frontDesk })).guardians[0]!
      .userId;
    control = (
      await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk })
    ).guardians[0]!.userId;
    await W.claim(guardian);
    await W.claim(control);
    await consentAll(control);
  });

  const create = (name: string) =>
    marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name,
        kind: "bulk",
        audience: emptyAudience(),
        channels: [...CHANNELS],
        content,
      },
      { authData: W.owner },
    );

  const schedule = (c: { id: string; version: number }, at: Date) =>
    marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: at.toISOString() },
      },
      { authData: W.owner },
    );

  /** Schedule and run the dispatcher (twice: a re-run never double-sends). */
  const run = async (name: string) => {
    const c = await create(name);
    const at = DAYTIME();
    const scheduled = await schedule(c, at);
    const later = new Date(at.getTime() + 60_000);
    await dispatchTenant(W.tenantId, later);
    await dispatchTenant(W.tenantId, later);
    return { c, scheduled };
  };

  const marketingInbox = async (userId: string) =>
    (await notifications.notifications({}, { authData: W.guardianAuth(userId) })).items.filter(
      (n) => n.category === "marketing",
    );

  const channelsOf = (rows: { channel: string }[]) => rows.map((r) => r.channel).sort();

  it("sends nothing to an unconfirmed contact on any channel, then includes them once they confirm", async () => {
    // --- Import, do NOT confirm. ---
    const imp = await marketing.importContacts(
      { idempotencyKey: idem(), csv: `Email,Name\n${guardianEmail},Mona`, ...IMPORT },
      { authData: W.owner },
    );
    expect(imp).toMatchObject({ rows: 1, invited: 1, confirmed: 0 });
    // Declared + pending on every asked channel: a ledger row, never an opt-in.
    expect(await consentRowsOf(W, guardian)).toEqual(
      [...CHANNELS].sort().map((channel) => ({
        channel,
        value: "pending_double_opt_in",
        source: "import_declared",
      })),
    );
    expect(await effective(W, guardian)).toMatchObject({
      email: "none",
      push: "none",
      in_app: "none",
    });
    // Even the confirmation email going out (without a click) is not consent.
    expect(await sendConfirmations(W.tenantId)).toBe(1);
    expect(await confirmationsOf(W, guardian)).toEqual([{ status: "sent" }]);
    expect(await effective(W, guardian)).toMatchObject({
      email: "none",
      push: "none",
      in_app: "none",
    });

    // The audience counts them, and counts them as excluded for no consent on every channel;
    // the control is reachable on every channel.
    const before = await marketing.previewMarketingAudience(
      { filters: emptyAudience(), channels: [...CHANNELS] },
      { authData: W.owner },
    );
    expect(before.recipients).toBe(2);
    for (const ch of CHANNELS) {
      expect(before.excludedNoConsent[ch], `excluded on ${ch}`).toBe(1);
      expect(before.reachable[ch], `reachable on ${ch}`).toBe(1);
    }

    // --- Promotional campaign over every channel: the control only. ---
    const first = await run("Open day (unconfirmed)");
    expect(first.scheduled.recipients).toBe(1);
    expect(await sendsOf(W, { userId: guardian })).toEqual([]);
    const firstSends = await sendsOf(W, { campaignId: first.c.id });
    expect(firstSends.map((s) => s.user_id)).toEqual(
      Array(CHANNELS.length).fill(fromPublicId("user", control)),
    );
    expect(channelsOf(firstSends)).toEqual([...CHANNELS].sort());
    const r1 = await marketing.campaignResults({ campaignId: first.c.id }, { authData: W.owner });
    expect(r1.results.recipients).toBe(1);
    expect(await marketingInbox(guardian)).toEqual([]);
    expect(await marketingInbox(control)).toHaveLength(1);

    // An audience made only of unconfirmed contacts can't even be scheduled.
    const only = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Only the unconfirmed",
        kind: "single",
        audience: { ...emptyAudience(), userIds: [guardian] },
        channels: [...CHANNELS],
        content,
      },
      { authData: W.owner },
    );
    expect(
      await code(
        marketing.scheduleCampaign(
          {
            idempotencyKey: idem(),
            campaignId: only.id,
            version: only.version,
            schedule: { kind: "at", at: DAYTIME().toISOString() },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await sendsOf(W, { userId: guardian })).toEqual([]);

    // --- Confirm (the person's own double opt-in click), run again: now included. ---
    expect(await confirmByToken(await knownToken(W, guardian))).toBe("confirmed");
    expect(await effective(W, guardian)).toMatchObject({
      email: "opt_in",
      push: "opt_in",
      in_app: "opt_in",
    });
    const after = await marketing.previewMarketingAudience(
      { filters: emptyAudience(), channels: [...CHANNELS] },
      { authData: W.owner },
    );
    for (const ch of CHANNELS) {
      expect(after.excludedNoConsent[ch] ?? 0, `excluded on ${ch}`).toBe(0);
      expect(after.reachable[ch], `reachable on ${ch}`).toBe(2);
    }

    const second = await run("Open day (confirmed)");
    expect(second.scheduled.recipients).toBe(2);
    expect(channelsOf(await sendsOf(W, { userId: guardian }))).toEqual([...CHANNELS].sort());
    // Confirming never back-fills an earlier send.
    expect(await sendsOf(W, { campaignId: first.c.id })).toEqual(firstSends);
    expect(
      (await marketing.campaignResults({ campaignId: second.c.id }, { authData: W.owner })).results
        .recipients,
    ).toBe(2);
    expect(await marketingInbox(guardian)).toHaveLength(1);
  });
});

describe("ACA-2248: minors never become marketing contacts", () => {
  let W: TestWorld;
  let guardian: { userId: string; email: string };
  let adult: { userId: string; email: string };
  let minorLogin: { userId: string; email: string };
  let minorGuardianUserId: string;

  beforeAll(async () => {
    W = await buildTestWorld("mkimpb");

    // (c) a guardian of a young child.
    const dc = draft(W.teams.u10.id);
    guardian = {
      email: (dc.guardians[0] as { email: string }).email,
      userId: (await people.createAthlete(dc as never, { authData: W.frontDesk })).guardians[0]!
        .userId,
    };
    await W.claim(guardian.userId);

    // (d) an adult athlete (20) with their own login and address.
    adult = await member(W, "Omar Khalid");
    const grown = await people.createAthlete(
      draft(null, {
        athlete: {
          firstName: "Omar",
          lastName: `Khalid${letters()}`,
          dateOfBirth: dobYearsAgo(20),
          gender: "male",
        },
        guardians: [],
      }) as never,
      { authData: W.frontDesk },
    );
    await people.linkAthleteLogin(
      { athleteId: grown.athlete.id, userId: adult.userId },
      { authData: W.owner },
    );

    // (a)+(b) a 15-year-old athlete, with a guardian of their own and their own login address.
    minorLogin = await member(W, "Sami Teen");
    const dm = draft(W.teams.swim.id, {
      athlete: {
        firstName: "Sami",
        lastName: `Teen${letters()}`,
        dateOfBirth: dobYearsAgo(15),
        gender: "male",
      },
    });
    const teen = await people.createAthlete(dm as never, { authData: W.frontDesk });
    minorGuardianUserId = teen.guardians[0]!.userId;
    await people.linkAthleteLogin(
      { athleteId: teen.athlete.id, userId: minorLogin.userId },
      { authData: W.owner },
    );
  });

  it("imports no contact, consent row or confirmation mail for a minor; a guardian and an adult do get them", async () => {
    const csv = [
      "Email,Name,Date of birth",
      `${guardian.email},Mona Nasser,1985-04-02`, // (c) guardian: control
      `${adult.email.toUpperCase()},Omar Khalid,${dobYearsAgo(20)}`, // (d) adult 18+: control
      `${minorLogin.email},Sami Teen,${dobYearsAgo(15)}`, // (b) the minor's own login address
      `,Sami Teen,${dobYearsAgo(15)}`, // (a) the minor's details with no address to match
      `sami.teen.${letters()}@example.com,Sami Teen,${dobYearsAgo(15)}`, // (a) the minor's details, an address nobody holds
    ].join("\n");

    const imp = await marketing.importContacts(
      { idempotencyKey: idem(), csv, channels: ["email"], evidence: "Open day sign-up sheet" },
      { authData: W.owner },
    );
    expect(imp).toMatchObject({
      rows: 5,
      invalid: 1, // no address
      unmatched: 1, // an address that belongs to nobody in this academy
      notEligible: 1, // the minor's login: a member, but never a Recipient
      invited: 2, // the guardian and the adult
      already: 0,
      optedOut: 0,
    });

    // (a) + (b): no consent row, no confirmation, effectively no consent.
    for (const userId of [minorLogin.userId]) {
      expect(await consentRowsOf(W, userId)).toEqual([]);
      expect(await confirmationsOf(W, userId)).toEqual([]);
      expect(await effective(W, userId)).toMatchObject({ email: "none" });
    }
    // Their guardian was not in the file either: nothing for them.
    expect(await consentRowsOf(W, minorGuardianUserId)).toEqual([]);
    expect(await confirmationsOf(W, minorGuardianUserId)).toEqual([]);

    // (c) + (d): pending, declared, awaiting their own confirmation.
    for (const userId of [guardian.userId, adult.userId]) {
      expect(await consentRowsOf(W, userId)).toEqual([
        { channel: "email", value: "pending_double_opt_in", source: "import_declared" },
      ]);
      expect(await confirmationsOf(W, userId)).toEqual([{ status: "pending" }]);
      expect(await effective(W, userId)).toMatchObject({ email: "none" });
    }

    // The ledger holds exactly those two people, and the confirmation mail goes to exactly them.
    const people_ = await inTenant(W, (em) =>
      em.execute<{ user_id: string }[]>(
        `SELECT DISTINCT user_id::text AS user_id FROM consent_records WHERE tenant_id = ?::uuid`,
        [tid(em)],
      ),
    );
    expect(people_.map((r) => r.user_id).sort()).toEqual(
      [guardian.userId, adult.userId].map((u) => fromPublicId("user", u)).sort(),
    );
    expect(await sendConfirmations(W.tenantId)).toBe(2);
    for (const userId of [guardian.userId, adult.userId])
      expect(await confirmationsOf(W, userId)).toEqual([{ status: "sent" }]);
    expect(await confirmationsOf(W, minorLogin.userId)).toEqual([]);
    expect(await confirmationsOf(W, minorGuardianUserId)).toEqual([]);

    // A second import of the same file adds nothing for the minor either (and asks nobody twice).
    const again = await marketing.importContacts(
      { idempotencyKey: idem(), csv, channels: ["email"], evidence: "Open day sign-up sheet" },
      { authData: W.owner },
    );
    expect(again).toMatchObject({ notEligible: 1, invited: 0, already: 2 });
    expect(await consentRowsOf(W, minorLogin.userId)).toEqual([]);
    expect(await sendConfirmations(W.tenantId)).toBe(0);
  });
});
