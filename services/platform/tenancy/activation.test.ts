import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AthleteRegisteredV1 } from "../../academy/people/events";
import type { SessionChangedV1 } from "../../academy/scheduling/events";
import { authAs, idem, testSlug } from "../../lib/testing";
import {
  onAthleteRegistered,
  onSessionChanged,
  saveTrialAttribution,
  sendTrialActivatedToGa4,
  type SignupAttributionWire,
} from "./activation";
import { trialActivated, type TrialActivatedV1 } from "./events";
import { getOrm } from "./orm";

/*
 * Trial activation: >= 10 athletes and >= 1 scheduled session within 72 h of the academy's
 * creation → activated once, `trial-activated` v1 once; not at 9 athletes, not after 72 h; tenant
 * isolation of both tables; GA4 only with consent and configuration (HTTP mocked, no secret).
 */

const HOUR = 3_600_000;

afterEach(() => vi.restoreAllMocks());

/** A self-serve trial row for a fresh tenant id, started `hoursAgo` hours ago. */
async function trial(hoursAgo: number, a?: SignupAttributionWire): Promise<string> {
  const tenantId = newPublicId("tenant");
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    saveTrialAttribution(em, tenantId, new Date(Date.now() - hoursAgo * HOUR), a),
  );
  return tenantId;
}

const athlete = (tenantId: string, i: number, at = new Date()) =>
  onAthleteRegistered({
    version: 1,
    dedupeKey: `ath-${tenantId}-${i}`,
    tenantId,
    athleteId: `ath_${tenantId.slice(4)}${i}`,
    occurredAt: at.toISOString(),
  } as AthleteRegisteredV1);

const session = (
  tenantId: string,
  i: number,
  at = new Date(),
  over: Partial<SessionChangedV1> = {},
) =>
  onSessionChanged({
    version: 1,
    dedupeKey: `evt-${tenantId}-${i}`,
    tenantId,
    eventId: `evt_${tenantId.slice(4)}${i}`,
    kind: "created",
    status: "scheduled",
    occurredAt: at.toISOString(),
    ...over,
  } as SessionChangedV1);

async function row(tenantId: string) {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<Record<string, unknown>[]>(`SELECT * FROM trial_activations`);
    return r ?? null;
  });
}

function publishes() {
  const spy = vi.spyOn(trialActivated, "publish");
  return (tenantId: string) =>
    spy.mock.calls.filter(([m]) => (m as TrialActivatedV1).tenantId === tenantId).length;
}

describe("trial activation", () => {
  it("fires once at 10 athletes + 1 session inside 72 h, with hours_to_activate", async () => {
    const count = publishes();
    const t = await trial(5);
    for (let i = 0; i < 10; i++) await athlete(t, i);
    expect((await row(t))?.activated_at).toBeNull(); // no session yet
    await session(t, 1);
    const r = await row(t);
    expect(r?.activated_at).toEqual(expect.any(String));
    expect(r?.hours_to_activate).toBeCloseTo(5, 0);
    // redelivery, more athletes, more sessions: nothing new
    await session(t, 1);
    await athlete(t, 11);
    await session(t, 2);
    expect(count(t)).toBe(1);
  });

  it("a redelivered athlete counts once; 9 distinct athletes never activate", async () => {
    const count = publishes();
    const t = await trial(1);
    for (let i = 0; i < 9; i++) await athlete(t, i);
    await athlete(t, 0);
    await athlete(t, 3);
    await session(t, 1);
    expect((await row(t))?.activated_at).toBeNull();
    expect(count(t)).toBe(0);
  });

  it("does not fire after 72 h; a cancelled session does not count", async () => {
    const count = publishes();
    const late = await trial(73);
    for (let i = 0; i < 10; i++) await athlete(late, i);
    await session(late, 1);
    expect((await row(late))?.activated_at).toBeNull();

    const t = await trial(1);
    for (let i = 0; i < 10; i++) await athlete(t, i);
    await session(t, 1, new Date(), { status: "cancelled" });
    await session(t, 2, new Date(), { kind: "moved" });
    expect((await row(t))?.activated_at).toBeNull();
    expect(count(late) + count(t)).toBe(0);
  });

  it("an academy without a trial row (provisioned, demo) never activates", async () => {
    const count = publishes();
    const t = newPublicId("tenant");
    for (let i = 0; i < 10; i++) await athlete(t, i);
    await session(t, 1);
    expect(count(t)).toBe(0);
  });
});

describe("trial activation — tenant isolation", () => {
  it("tenant B's athletes don't count for A, and B can't see A's rows", async () => {
    const a = await trial(1);
    const b = await trial(1);
    for (let i = 0; i < 10; i++) await athlete(b, i);
    await session(a, 1);
    expect((await row(a))?.activated_at).toBeNull();

    const seen = await withTenant(await getOrm(), { tenantID: b }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT (SELECT count(*) FROM trial_activations)::int +
                (SELECT count(*) FROM trial_activation_signals WHERE kind = 'session')::int AS n`,
      ),
    );
    expect(seen[0]?.n).toBe(1); // B's own activation row only, and none of A's sessions
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    await trial(1);
    const conn = (await getOrm()).em.fork().getConnection();
    const rows = await conn.execute(
      `SELECT (SELECT count(*) FROM trial_activations)::int +
              (SELECT count(*) FROM trial_activation_signals)::int AS n`,
    );
    expect(rows[0]?.n).toBe(0);
  });
});

describe("POST /signup/academy keeps the consented first touch", () => {
  it("scrubs utm codes, validates the GA client id, and keeps nothing without consent", async () => {
    const u = await identity.createUser({
      email: `${testSlug("act")}@example.test`,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Al Noor Academy",
        sports: ["football"],
        country: "SA",
        language: "ar",
        slug: `al-noor-${testSlug("a")}`,
        attribution: {
          analyticsConsent: true,
          gaClientId: "1234567.1700000000",
          plan: "business",
          utmSource: "Instagram",
          utmCampaign: "launch-2026-11",
          utmContent: "call me 0551234567",
        },
      },
      { authData: authAs({ tenantID: null, userID: u.userId, name: "Layla Haddad" }) },
    );
    expect(await row(created.tenantId)).toMatchObject({
      analytics_consent: true,
      ga_client_id: "1234567.1700000000",
      requested_plan: "business",
      utm_source: "instagram",
      utm_campaign: "launch-2026-11",
      utm_content: "[redacted]",
      utm_medium: null,
      activated_at: null,
    });

    const none = await trial(0, {
      analyticsConsent: false,
      gaClientId: "1.2",
      utmSource: "instagram",
      plan: "pro",
    });
    expect(await row(none)).toMatchObject({
      analytics_consent: false,
      ga_client_id: null,
      utm_source: null,
      requested_plan: "pro",
    });
  });
});

describe("trial_activated → GA4 Measurement Protocol", () => {
  async function activated(a: SignupAttributionWire): Promise<TrialActivatedV1> {
    const spy = vi.spyOn(trialActivated, "publish");
    const t = await trial(2, a);
    for (let i = 0; i < 10; i++) await athlete(t, i);
    await session(t, 1);
    const msg = spy.mock.calls.map(([m]) => m as TrialActivatedV1).find((m) => m.tenantId === t);
    if (!msg) throw new Error("not activated");
    return msg;
  }

  it("is skipped with a warning when the secret is unset (no HTTP call)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const msg = await activated({ analyticsConsent: true, utmSource: "tiktok" });
    expect(await sendTrialActivatedToGa4(msg)).toBe("not_configured");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await row(msg.tenantId))?.analytics_sent_at).toBeNull();
  });

  it("is skipped without the founder's analytics consent", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const msg = await activated({ analyticsConsent: false });
    const target = { measurementId: "G-TEST", apiSecret: "test-only", fetch: fetchMock };
    expect(await sendTrialActivatedToGa4(msg, target)).toBe("no_consent");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends once, with catalog props and utm codes only", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const msg = await activated({
      analyticsConsent: true,
      gaClientId: "42.1700000000",
      plan: "pro",
      utmSource: "instagram",
      utmContent: "f03-ar",
    });
    const target = { measurementId: "G-TEST", apiSecret: "test-only", fetch: fetchMock };
    expect(await sendTrialActivatedToGa4(msg, target)).toBe("sent");
    expect(await sendTrialActivatedToGa4(msg, target)).toBe("already_sent");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("measurement_id=G-TEST");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      client_id: "42.1700000000",
      events: [
        {
          name: "trial_activated",
          params: {
            plan: "pro",
            hours_to_activate: 2,
            utm_source: "instagram",
            utm_content: "f03-ar",
          },
        },
      ],
    });
  });

  it("releases the claim when GA4 fails, so a redelivery retries", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 500 }));
    const msg = await activated({ analyticsConsent: true });
    const target = { measurementId: "G-TEST", apiSecret: "test-only", fetch: fetchMock };
    await expect(sendTrialActivatedToGa4(msg, target)).rejects.toThrow(/500/);
    expect((await row(msg.tenantId))?.analytics_sent_at).toBeNull();
  });
});
