import {
  abVariantFor,
  emptyAudience,
  type AbTest,
  type MarketingContent,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, people } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  recipientMarketingConsent,
  type TestWorld,
} from "../../../people/src/__tests__/testing";
import { dispatchTenant } from "../modules/campaigns/services/campaigns.service";
import { effectiveFor } from "../modules/consent/services/consent.service";
import {
  confirmationEmail,
  confirmByToken,
  planImport,
  sendConfirmations,
} from "../modules/consent/actions/imports.action";
import { getOrm } from "../database/orm";
import { tid } from "../modules/campaigns/services/tenant-sql.service";

/*
 * Marketing Phase 2 (spec 048) through the real endpoints: the CSV contact import never counts
 * as an opt-in, skips minors / strangers / opted-out people, and only the person's own
 * confirmation records the opt-in (row 2.75); an A/B campaign sends each variant to its test
 * share first, then the winner to everyone else (row 2.74).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const content: MarketingContent = {
  default: { en: { subject: "Open day", title: "Open day", body: "Join us on Saturday." } },
};
const contentB: MarketingContent = {
  default: { en: { subject: "Free trial", title: "Free trial", body: "Bring a friend." } },
};

/** 12:00 Dubai, outside quiet hours. */
const DAYTIME = () => {
  const d = new Date();
  d.setUTCHours(8, 0, 0, 0);
  if (d.getTime() < Date.now()) d.setUTCDate(d.getUTCDate() + 1);
  return d;
};

let W: TestWorld;
let g1: string;
let g1Email: string;
let g2: string;
let g2Email: string;

/** ACA-2584 (CTO ruling, FIG-88): an opt-in is the person's own; staff record only an opt-out. */
async function consent(userId: string, channels: string[], value: "opt_in" | "opt_out") {
  if (value === "opt_in") return recipientMarketingConsent(W, userId, channels);
  const s = await marketing.marketingSettings({ authData: W.owner });
  return marketing.recordMarketingConsent(
    {
      idempotencyKey: idem(),
      userId,
      channels,
      value,
      source: "console_staff",
      textVersion: s.consentTextVersion,
      evidence: "Asked by phone",
    },
    { authData: W.owner },
  );
}

const effective = async (userId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) =>
    (await effectiveFor(em, [userId])).get(userId)!,
  );

/** Give a sent confirmation a token the test knows (the real one only exists in the email). */
const knownToken = async (userId: string) => {
  const token = `${W.tenantId}.test-${Math.random().toString(36).slice(2)}`;
  await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(
      `UPDATE consent_confirmations SET token_hash = ? WHERE tenant_id = ?::uuid AND user_id = ?`,
      [sha256Hex(token), tid(em), fromPublicId("user", userId)],
    ),
  );
  return token;
};

beforeAll(async () => {
  W = await buildTestWorld("mkp2");
  const d1 = draft(W.teams.u10.id);
  g1Email = (d1.guardians[0] as { email: string }).email;
  g1 = (await people.createAthlete(d1 as never, { authData: W.frontDesk })).guardians[0]!.userId;
  const d2 = draft(W.teams.u10.id);
  g2Email = (d2.guardians[0] as { email: string }).email;
  g2 = (await people.createAthlete(d2 as never, { authData: W.frontDesk })).guardians[0]!.userId;
  await W.claim(g1);
  await W.claim(g2);
});

describe("CSV contact import with double opt-in (row 2.75)", () => {
  it("plans: opted-out never asked again, opted-in skipped, the rest invited", () => {
    const plan = planImport(
      new Map([
        ["u1", { blocker: null }],
        ["u2", { blocker: null }],
        ["u3", { blocker: "crm_opt_out" }],
        ["u4", { blocker: null }],
        ["u5", { blocker: null }],
      ]),
      new Map([
        ["u2", { email: "opt_out" }],
        ["u4", { email: "opt_in" }],
      ]),
      new Set(["u5"]),
      ["email"],
    );
    expect(plan.invite).toEqual([{ userId: "u1", channels: ["email"] }]);
    expect(plan.optedOut).toBe(2);
    expect(plan.already).toBe(2);
  });

  it("an email opt-out blocks the confirmation email whatever channels the import asks for", () => {
    const plan = planImport(
      new Map([["u1", { blocker: null }]]),
      new Map([["u1", { email: "opt_out" }]]),
      new Set(),
      ["sms", "push"],
    );
    expect(plan).toEqual({ invite: [], already: 0, optedOut: 1 });
  });

  it("writes the confirmation email in the person's language, escaped", () => {
    const en = confirmationEmail("en", "A <b>", ["email"], "T", "https://x/y", 14);
    expect(en.html).toContain("A &lt;b&gt;");
    expect(en.text).toContain("https://x/y");
    expect(confirmationEmail("ar", "A", ["email"], "T", "u", 14).html).toContain('dir="rtl"');
  });

  it("imports as declared (never an opt-in) and opts in only on the person's confirmation", async () => {
    await consent(g2, ["email"], "opt_out");
    const csv = [
      "Email,Name",
      `${g1Email},Mona`,
      `"${g2Email.toUpperCase()}",Other`,
      "not-an-email,x",
      "stranger.nobody@example.com,y",
      `${g1Email},dup`,
    ].join("\n");
    const imp = await marketing.importContacts(
      { idempotencyKey: idem(), csv, channels: ["email"], evidence: "Open day sign-up sheet" },
      { authData: W.owner },
    );
    expect(imp).toMatchObject({
      rows: 5,
      invalid: 1,
      unmatched: 1,
      optedOut: 1,
      invited: 1,
      confirmed: 0,
    });
    // Declared + pending: never counts as an opt-in.
    expect((await effective(g1)).email).toBe("none");

    expect(await sendConfirmations(W.tenantId)).toBe(1);
    expect(await sendConfirmations(W.tenantId)).toBe(0); // nothing pending: nobody emailed twice
    const token = await knownToken(g1);
    expect(await confirmByToken(`${W.tenantId}.wrong`)).toBe("unknown");
    expect(await confirmByToken(token)).toBe("confirmed");
    expect(await confirmByToken(token)).toBe("confirmed"); // idempotent
    expect((await effective(g1)).email).toBe("opt_in");
    expect((await effective(g2)).email).toBe("opt_out");

    const list = await marketing.contactImports({ authData: W.owner });
    expect(list.items.find((x) => x.id === imp.id)).toMatchObject({ sent: 1, confirmed: 1 });

    // A second import: g1 already opted in, g2 still opted out — nobody is asked again.
    const again = await marketing.importContacts(
      {
        idempotencyKey: idem(),
        csv: `${g1Email}\n${g2Email}`,
        channels: ["email"],
        evidence: "Open day sign-up sheet",
      },
      { authData: W.owner },
    );
    expect(again).toMatchObject({ rows: 2, already: 1, optedOut: 1, invited: 0 });
  });

  it("an expired link records nothing", async () => {
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE consent_confirmations SET status = 'sent', expires_at = now() - interval '1 day'
          WHERE tenant_id = ?::uuid AND user_id = ?`,
        [tid(em), fromPublicId("user", g1)],
      ),
    );
    expect(await confirmByToken(await knownToken(g1))).toBe("expired");
  });

  it("someone who opts out of email after the import is never emailed", async () => {
    const d3 = draft(W.teams.u10.id);
    const g3Email = (d3.guardians[0] as { email: string }).email;
    const g3 = (await people.createAthlete(d3 as never, { authData: W.frontDesk })).guardians[0]!
      .userId;
    await W.claim(g3);
    const imp = await marketing.importContacts(
      {
        idempotencyKey: idem(),
        csv: g3Email,
        channels: ["push"],
        evidence: "Open day sign-up sheet",
      },
      { authData: W.owner },
    );
    expect(imp).toMatchObject({ invited: 1 });
    await consent(g3, ["email"], "opt_out");
    expect(await sendConfirmations(W.tenantId)).toBe(0);
    const rows = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ status: string }[]>(
        `SELECT status FROM consent_confirmations WHERE tenant_id = ?::uuid AND user_id = ?`,
        [tid(em), fromPublicId("user", g3)],
      ),
    );
    expect(rows.map((r) => r.status)).toEqual(["failed"]);
  });

  it("refuses bad input and members without marketing.manage", async () => {
    const body = { csv: `${g1Email}`, channels: ["email"], evidence: "Open day sheet" };
    expect(
      await code(
        marketing.importContacts({ idempotencyKey: idem(), ...body }, { authData: W.coach }),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        marketing.importContacts(
          { idempotencyKey: idem(), ...body, channels: [] },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.importContacts(
          { idempotencyKey: idem(), ...body, evidence: "x" },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("A/B tests (row 2.74)", () => {
  it("sends the test share first, then the winner to everyone else", async () => {
    await consent(g1, ["in_app"], "opt_in");
    await consent(g2, ["in_app"], "opt_in");
    const abTest: AbTest = {
      variants: [{ key: "a" }, { key: "b", content: contentB }],
      testPercent: 50,
      metric: "delivered",
      waitHours: 1,
    };
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "A/B open day",
        kind: "bulk",
        audience: emptyAudience(),
        channels: ["in_app"],
        content,
        abTest,
      },
      { authData: W.owner },
    );
    expect(c.abTest?.variants).toHaveLength(2);
    expect(
      await code(
        marketing.scheduleCampaign(
          {
            idempotencyKey: idem(),
            campaignId: c.id,
            version: c.version,
            schedule: { kind: "weekly", days: [6], time: "10:00", until: null },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const at = DAYTIME();
    await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: at.toISOString() },
      },
      { authData: W.owner },
    );
    const test = [g1, g2].filter((u) => abVariantFor(c.id, u, abTest) !== null);

    await dispatchTenant(W.tenantId, new Date(at.getTime() + 60_000));
    const r1 = await marketing.campaignResults({ campaignId: c.id }, { authData: W.owner });
    expect(r1.ab?.winner).toBeNull();
    expect(r1.ab?.variants.reduce((n, v) => n + v.recipients, 0)).toBe(test.length);
    expect((await marketing.campaign({ campaignId: c.id }, { authData: W.owner })).state).toBe(
      "sending",
    );

    // Past the wait: the winner is picked and the rest of the audience gets it.
    const later = new Date(at.getTime() + 2 * 3_600_000);
    await dispatchTenant(W.tenantId, later);
    await dispatchTenant(W.tenantId, later);
    const r2 = await marketing.campaignResults({ campaignId: c.id }, { authData: W.owner });
    expect(["a", "b"]).toContain(r2.ab?.winner);
    const sends = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ user_id: string; n: number }[]>(
        `SELECT user_id::text AS user_id, count(*)::int AS n FROM sends
          WHERE tenant_id = ?::uuid AND campaign_id = ? GROUP BY user_id`,
        [tid(em), fromPublicId("campaign", c.id)],
      ),
    );
    // Everyone consented got exactly one message.
    expect(sends.map((s) => s.n)).toEqual([1, 1]);
    expect((await marketing.campaign({ campaignId: c.id }, { authData: W.owner })).state).toBe(
      "sent",
    );
  });

  it("refuses a bad A/B setup", async () => {
    expect(
      await code(
        marketing.createCampaign(
          {
            idempotencyKey: idem(),
            name: "Bad",
            kind: "bulk",
            audience: emptyAudience(),
            channels: ["in_app"],
            content,
            abTest: { variants: [{ key: "a" }], testPercent: 5, metric: "opened", waitHours: 0 },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});
