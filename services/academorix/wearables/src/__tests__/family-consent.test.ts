import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { errorCodeOf, FAMILY_CONSENT_KIND } from "@academorix/domain";
import { sessionDetailSchema } from "@academorix/footbar";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import type { ConsentChangedV1 } from "../../../../care/safety/src/infra/topics";

import { idem } from "#lib/testing";
import { consentGiverFixture } from "../contracts/testing/test-fixtures";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import {
  FAMILY_CONSENT_CALLBACK_ERROR,
  handleFootbarCallback,
} from "../modules/wearables/actions/connect.action";
import { ConnectionRow, EptsRow, SessionRow } from "../database/entities/entities";
import { FAMILY_CONSENT_SKIPPED, runEptsJob } from "../modules/wearables/actions/epts.action";
import {
  FAMILY_WITHDRAWN_REASON,
  onFamilyConsentChanged,
} from "../modules/wearables/listeners/family-withdrawal.listener";
import { getOrm } from "../database/orm";
import { importSession } from "../modules/wearables/services/sessions.service";
import {
  fakeFootbar,
  scriptedClient,
  SESSION_DETAIL,
  setWorldFamilyConsent,
  wearablesWorld,
  type WearablesWorld,
} from "../contracts/testing/test-world";
import { processFootbarWebhook } from "../modules/wearables/actions/footbar-webhook.action";

/*
 * First-use family consent (owner decision of 27 Nov 2026): wearables never process a child's data
 * before the child's family has given it. Refused with a typed answer the apps render
 * (`wearables_family_consent_required`), checked after the caller is known to reach the athlete;
 * imports skip the child. The answer comes from safety's ledger (`safety.familyConsents`, covered
 * in services/care/safety/src/modules/family_safety/__tests__/family-consent.test.ts); here the world says which families gave it.
 */

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return ["ok", null];
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return [err.code ?? String(e), errorCodeOf(err.details) ?? null];
  }
};

const sessions = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.count(SessionRow, {}));

/*
 * The athletes here are children: under the from-18 rule (ACA-2674, pinned on for this file) their
 * guardian records the Footbar consent and starts the connect; the academy's staff never do.
 */
const consentGiver = consentGiverFixture();
const fb = fakeFootbar();
beforeAll(() => {
  consentGiver.pin();
  setFootbarFetchForTests(fb.fetch);
});
afterAll(() => {
  setFootbarFetchForTests(null);
  consentGiver.restore();
});

const typed = ["failed_precondition", "wearables_family_consent_required"];

/**
 * A world whose child has Footbar connected by their guardian (with the consent), the link live
 * and the recent sessions in.
 */
async function connectedWorld(label: string): Promise<WearablesWorld> {
  const w = await wearablesWorld(label);
  await consentGiver.connectAs(w, consentGiver.guardianOf(w), label);
  return w;
}

const connectionOf = async (w: WearablesWorld) => {
  const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(ConnectionRow, {}),
  );
  const c = rows.find((x) => x.athleteId === w.athleteId);
  if (!c) throw new Error("setup: no Footbar connection");
  return c;
};

describe("wearables need the first-use family consent", () => {
  it("connect is refused with a typed answer before the consent, and goes through after it", async () => {
    const w = await wearablesWorld("wfc");
    const guardian = consentGiver.guardianOf(w);
    setWorldFamilyConsent(w.athleteId, false);
    const req = () => ({ idempotencyKey: idem(), athleteId: w.athleteId, consent: true });
    // The guardian is the one who may record the Footbar consent: the family consent still comes first.
    expect(await refusal(wearables.connectFootbar(req(), { authData: guardian }))).toEqual([
      "failed_precondition",
      "wearables_family_consent_required",
    ]);
    // Nothing was started: no connection row.
    expect(
      await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.count(ConnectionRow, {}),
      ),
    ).toBe(0);
    // Someone who can't reach the athlete still gets not_found, never the consent answer.
    expect((await refusal(wearables.connectFootbar(req(), { authData: w.stranger })))[0]).toBe(
      "not_found",
    );
    setWorldFamilyConsent(w.athleteId, true);
    const r = await wearables.connectFootbar(req(), { authData: guardian });
    expect(r.authorizeUrl).toBeTruthy();
  });

  it("a callback after a withdrawal fails typed: no code exchange, no tokens, nothing imported", async () => {
    const w = await wearablesWorld("wfi");
    const guardian = consentGiver.guardianOf(w);
    const r = await wearables.connectFootbar(
      { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
      { authData: guardian },
    );
    // The family withdraws between the connect and the callback (the event not yet handled).
    setWorldFamilyConsent(w.athleteId, false);
    const exchanged: string[] = [];
    setFootbarFetchForTests((input, init) => {
      if (new URL(input).pathname === "/oauth/token/") exchanged.push("token");
      return fb.fetch(input, init);
    });
    try {
      const out = await handleFootbarCallback(
        { code: "family-consent", state: r.state },
        async () => [],
      );
      expect(out).toMatchObject({ status: 302, outcome: "failed" });
      expect(out.location).toContain(`error=${FAMILY_CONSENT_CALLBACK_ERROR}`);
    } finally {
      setFootbarFetchForTests(fb.fetch);
    }
    expect(exchanged).toEqual([]);
    const c = await connectionOf(w);
    expect(c).toMatchObject({ status: "pending", tokenBlob: null, tokenKeyId: null });
    expect(await sessions(w.tenantId)).toBe(0);
    // The guardian's app, back from the browser, reads the failed attempt.
    const back = await wearables.confirmFootbarConnect(
      { athleteId: w.athleteId, state: r.state },
      { authData: guardian },
    );
    expect(back.outcome).toBe("failed");
    expect(back.status).toBeNull();
    // The state is spent: a replay is invalid, never a second try.
    expect(
      (await handleFootbarCallback({ code: "again", state: r.state }, async () => [])).outcome,
    ).toBe("invalid");
  });
});

describe("after a withdrawal the child's data is not served or fetched (round-1 review D4, D5)", () => {
  let w: WearablesWorld;
  let match: string;
  beforeAll(async () => {
    w = await connectedWorld("wfr");
    const list = await wearables.wearableSessions(
      { athleteId: w.athleteId },
      { authData: w.coach },
    );
    const m = list.sessions.find((x) => x.activity === "match");
    if (!m) throw new Error("setup: the recorded sessions have a match");
    match = m.id;
  });
  afterEach(() => setWorldFamilyConsent(w.athleteId, true));

  it("one athlete's sessions, one session and its timeline are refused; team load leaves the child out", async () => {
    setWorldFamilyConsent(w.athleteId, false);
    const c = { authData: w.coach };
    expect(await refusal(wearables.wearableSessions({ athleteId: w.athleteId }, c))).toEqual(typed);
    expect(await refusal(wearables.wearableSession({ id: match }, c))).toEqual(typed);
    expect(await refusal(wearables.eptsTimeline({ wearableSessionId: match }, c))).toEqual(typed);
    expect((await wearables.wearableSessions({ teamId: w.teamId }, c)).sessions).toEqual([]);
    const load = await wearables.teamLoad({ teamId: w.teamId, weeks: 4 }, c);
    expect(load.rosterCount).toBe(1);
    expect(load.rows).toEqual([]);
    // Someone who can't reach the athlete still gets not_found, never the consent answer.
    expect(
      (await refusal(wearables.wearableSession({ id: match }, { authData: w.stranger })))[0],
    ).toBe("not_found");
    // The consent given again: served again.
    setWorldFamilyConsent(w.athleteId, true);
    expect((await wearables.wearableSessions({ athleteId: w.athleteId }, c)).sessions).not.toEqual(
      [],
    );
    expect((await wearables.teamLoad({ teamId: w.teamId, weeks: 4 }, c)).rows).toHaveLength(1);
  });

  it("an event's load leaves the child out while the consent does not stand", async () => {
    const eventId = "evt_" + "1".repeat(26);
    await importSession(
      w.tenantId,
      await connectionOf(w),
      sessionDetailSchema.parse(SESSION_DETAIL),
      async () => [
        {
          id: eventId,
          kind: "match",
          status: "scheduled",
          teamId: w.teamId,
          startsAt: "2026-09-21T09:30:00Z",
          endsAt: "2026-09-21T11:30:00Z",
        },
      ],
    );
    expect((await wearables.eventLoad({ eventId }, { authData: w.coach })).rows).toHaveLength(1);
    setWorldFamilyConsent(w.athleteId, false);
    expect((await wearables.eventLoad({ eventId }, { authData: w.coach })).rows).toEqual([]);
  });

  it("a paid fetch is refused when the consent is withdrawn after the quote (epts.ts)", async () => {
    const q = await wearables.quoteEpts({ wearableSessionId: match }, { authData: w.coach });
    setWorldFamilyConsent(w.athleteId, false);
    expect(
      await refusal(
        wearables.fetchEpts(
          {
            idempotencyKey: idem(),
            wearableSessionId: match,
            confirmationToken: q.confirmationToken,
          },
          { authData: w.coach },
        ),
      ),
    ).toEqual(typed);
    // Nothing was queued: the quote is still only quoted.
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(EptsRow, { status: "queued" }),
    );
    expect(rows.filter((x) => x.wearableSessionId === match)).toEqual([]);
  });

  it("a fetch confirmed before the withdrawal is skipped when its job runs: no paid call", async () => {
    // fetchEpts also queues the real `wearables-epts-job` subscription: keep its EPTS calls at 503
    // so it can't race this test to `ready` (whichever run sees the withdrawal skips it).
    setFootbarFetchForTests((input, init) =>
      new URL(input).pathname.startsWith("/v1/session/epts")
        ? Promise.resolve(new Response("", { status: 503, headers: { "Retry-After": "600" } }))
        : fb.fetch(input, init),
    );
    try {
      const q = await wearables.quoteEpts({ wearableSessionId: match }, { authData: w.coach });
      const v = await wearables.fetchEpts(
        {
          idempotencyKey: idem(),
          wearableSessionId: match,
          confirmationToken: q.confirmationToken,
        },
        { authData: w.coach },
      );
      setWorldFamilyConsent(w.athleteId, false);
      await runEptsJob({ tenantId: w.tenantId, eptsRequestId: v.requestId }, () => {
        throw new Error("no Footbar call may be made without the family consent");
      });
      const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(EptsRow, {}),
      );
      expect(rows.find((x) => x.id === v.requestId)).toMatchObject({
        status: "failed",
        error: FAMILY_CONSENT_SKIPPED,
        costRecordedAt: null,
      });
    } finally {
      setFootbarFetchForTests(fb.fetch);
    }
  });
});

describe("the webhook skips a child whose family has not consented (webhook.ts)", () => {
  it("nothing is fetched or imported for the child", async () => {
    const w = await connectedWorld("wfw");
    const before = await sessions(w.tenantId);
    // Withdrawn after the connect, the link not yet paused (its event still on the way).
    setWorldFamilyConsent(w.athleteId, false);
    const fetchedFor: string[] = [];
    const out = await processFootbarWebhook(
      {
        idempotencyKey: `wfw:${Date.now()}`,
        kind: "session",
        aspect: "create",
        sessionId: 90377,
        userId: 4812,
        eventTime: new Date().toISOString(),
      },
      {
        client: (tenantId) => {
          fetchedFor.push(tenantId);
          return scriptedClient(fb.fetch);
        },
        events: async () => [],
      },
    );
    expect(out).toBe("skipped_family_consent");
    expect(fetchedFor).not.toContain(w.tenantId);
    expect(await sessions(w.tenantId)).toBe(before);
  });
});

describe("a withdrawal pauses the Footbar link and deletes its tokens (family-withdrawal.ts)", () => {
  it("only a data_processing withdrawal that still stands pauses the link; a redelivery is harmless", async () => {
    const w = await connectedWorld("wfp");
    const msg = (granted: boolean, kind: string = FAMILY_CONSENT_KIND) => ({
      version: 1 as const,
      dedupeKey: idem(),
      tenantId: w.tenantId,
      athleteId: w.athleteId,
      kind,
      granted,
      occurredAt: new Date().toISOString(),
    });
    // Another kind, a yes, or a withdrawal another guardian's later yes outweighs: nothing.
    expect(await onFamilyConsentChanged(msg(false, "video"))).toEqual({ paused: 0 });
    expect(await onFamilyConsentChanged(msg(true))).toEqual({ paused: 0 });
    expect(await onFamilyConsentChanged(msg(false))).toEqual({ paused: 0 });
    expect((await connectionOf(w)).tokenBlob).toBeTruthy();

    setWorldFamilyConsent(w.athleteId, false);
    expect(await onFamilyConsentChanged(msg(false))).toEqual({ paused: 1 });
    const c = await connectionOf(w);
    expect(c).toMatchObject({
      status: "revoked",
      statusReason: FAMILY_WITHDRAWN_REASON,
      tokenBlob: null,
      tokenKeyId: null,
      tokenExpiresAt: null,
    });
    const mapped = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM footbar_users WHERE connection_id = ?",
        [fromPublicId("connection", c.id)],
      ),
    );
    expect(mapped[0]?.n).toBe(0);
    // Imported sessions stay under the academy's retention choice.
    expect(await sessions(w.tenantId)).toBeGreaterThan(0);
    // A redelivery finds no live link.
    expect(await onFamilyConsentChanged(msg(false))).toEqual({ paused: 0 });
  });

  it("a withdrawal closes an open connect: its callback can't finish and the pending link ends", async () => {
    const w = await wearablesWorld("wfo");
    const r = await wearables.connectFootbar(
      { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
      { authData: consentGiver.guardianOf(w) },
    );
    setWorldFamilyConsent(w.athleteId, false);
    const msg: ConsentChangedV1 = {
      version: 1,
      dedupeKey: idem(),
      tenantId: w.tenantId,
      athleteId: w.athleteId,
      kind: FAMILY_CONSENT_KIND,
      granted: false,
      occurredAt: new Date().toISOString(),
    };
    // Nothing was ever connected, so nothing is paused (no notice, no audit line).
    expect(await onFamilyConsentChanged(msg)).toEqual({ paused: 0 });
    const state = await withGlobal(await getOrm(), (em) =>
      em.execute<{ outcome: string | null; open: boolean }[]>(
        `SELECT outcome, (completed_at IS NULL AND expires_at > now()) AS open
           FROM oauth_states WHERE athlete_id = ?`,
        [fromPublicId("athlete", w.athleteId)],
      ),
    );
    expect(state).toEqual([{ outcome: "failed", open: false }]);
    expect(await connectionOf(w)).toMatchObject({
      status: "revoked",
      statusReason: FAMILY_WITHDRAWN_REASON,
      tokenBlob: null,
    });
    // Even with the consent given again, the old attempt can't be finished: start again.
    setWorldFamilyConsent(w.athleteId, true);
    expect(
      (await handleFootbarCallback({ code: "wfo", state: r.state }, async () => [])).outcome,
    ).toBe("invalid");
    expect((await connectionOf(w)).tokenBlob).toBeNull();
  });
});
