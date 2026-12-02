import { fromPublicId, withTenant } from "@academorix/db";
import { errorCodeOf, FOOTBAR_CONSENT_TEXT_VERSION } from "@academorix/domain";
import { createTokenManager, refreshTokens, toStoredTokens } from "@academorix/footbar";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import {
  INVALID_GRANT,
  WEBHOOK_DEAUTHORIZED,
  WEBHOOK_SESSION_CREATE,
} from "../../../../../packages/academorix/footbar/src/core/__recorded__/recorded";
import { authAs, grant, idem } from "#lib/testing";
import type { AuthData } from "../../../../platform/service-kit/auth-data";
import type { Relations } from "../../../../platform/service-kit/relations";
import { setRelationsForTests } from "../modules/wearables/access/athlete-access.policy";
import { consentGiverReads } from "../modules/wearables/access/consent-giver.policy";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import { handleFootbarCallback } from "../modules/wearables/actions/connect.action";
import { ConnectionRow, ConsentRow, EptsRow, SessionRow } from "../database/entities/entities";
import { EptsNotReady, runEptsJob } from "../modules/wearables/actions/epts.action";
import {
  advisoryLock,
  budgetNow,
  tokenStore,
} from "../modules/wearables/services/footbar-client.service";
import { getOrm } from "../database/orm";
import type { EventSource } from "../modules/wearables/services/sessions.service";
import {
  fakeFootbar,
  scriptedClient,
  tokenJson,
  wearablesWorld,
  type FakeFootbar,
  type WearablesWorld,
} from "../contracts/testing/test-world";
import {
  acceptFootbarWebhook,
  processFootbarWebhook,
  REVOKE_CHECK_PENDING,
} from "../modules/wearables/actions/footbar-webhook.action";
import type { RevokeProbeAnswer } from "../modules/wearables/functions/revoke-check.function";
import {
  deliveryOutcome,
  type AcademyResult,
} from "../modules/wearables/functions/webhook-fanout.function";

/*
 * wearables against the real service with a recorded-fixture Footbar: no network, fake tokens,
 * no secrets (local / test use the development keyring).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const noEvents: EventSource = async () => [];

/*
 * Who records the Footbar consent (ACA-2674, consent-giver.policy.ts): under 18 only a guardian of
 * the athlete, from 18 only the athlete from their own login, staff and coaches never. The flag
 * `wearables.footbarConsentFromEighteen` is pinned on in this file (as development and staging run
 * it) so every connect below takes the rule's path, whatever the flag store says. The age is the
 * server's answer, switched here per athlete (`adults`); the caller's relationships come from the
 * family registered for each world (`setRelationsForTests`), never from the request.
 */
const reads = { ...consentGiverReads };
const adults = new Set<string>();
const families = new Map<string, Relations>();

/** A guardian of the world's athlete (the athlete under 18: they record the consent). */
function guardianOf(wx: WearablesWorld): AuthData {
  const g = authAs({
    tenantID: wx.tenantId,
    grants: [grant("guardian", wx.teamPath.split(".")[0]!)],
    name: "Gina Guardian",
  });
  families.set(g.userID, { childIds: [wx.athleteId], athleteId: null });
  return g;
}

/** The athlete's own login; `adult` makes them 18 or over (then only they record the consent). */
function athleteSelf(wx: WearablesWorld, adult: boolean): AuthData {
  const s = authAs({
    tenantID: wx.tenantId,
    grants: [grant("athlete", wx.teamPath.split(".")[0]!)],
    name: "Sam Athlete",
  });
  families.set(s.userID, { childIds: [], athleteId: wx.athleteId });
  if (adult) adults.add(wx.athleteId);
  else adults.delete(wx.athleteId);
  return s;
}

/** An adult athlete connects Footbar for themself and the link completes (setup for later cases). */
async function adultConnected(wx: WearablesWorld, codeLabel: string): Promise<void> {
  const self = athleteSelf(wx, true);
  const r = await wearables.connectFootbar(
    { idempotencyKey: idem(), athleteId: wx.athleteId, consent: true },
    { authData: self },
  );
  const { outcome } = await handleFootbarCallback({ code: codeLabel, state: r.state }, noEvents);
  if (outcome !== "connected") throw new Error(`setup: Footbar connect failed (${outcome})`);
}

let w: WearablesWorld;
let fb: FakeFootbar;
let state: string;
let connectionId: string;
/** The main world's athlete is under 18: their guardian records the consent. */
let guardian: AuthData;
let child: AuthData;

async function connection() {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(ConnectionRow, { athleteId: w.athleteId as never }),
  );
}

beforeAll(async () => {
  consentGiverReads.flag = async () => true;
  consentGiverReads.adult = async (athleteId) => adults.has(athleteId);
  setRelationsForTests((a) => families.get(a.userID) ?? {});
  w = await wearablesWorld("wbl");
  guardian = guardianOf(w);
  child = athleteSelf(w, false);
  fb = fakeFootbar();
  setFootbarFetchForTests(fb.fetch);
});
afterAll(() => {
  setFootbarFetchForTests(null);
  setRelationsForTests(null);
  Object.assign(consentGiverReads, reads);
});

describe("connect (OAuth + PKCE, server-side exchange)", () => {
  it("needs the consent and a permission on the athlete", async () => {
    expect(
      await code(
        wearables.connectFootbar(
          { idempotencyKey: idem(), athleteId: w.athleteId, consent: false },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        wearables.connectFootbar(
          { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        wearables.connectFootbar(
          { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
          { authData: w.stranger },
        ),
      ),
    ).toBe("not_found");
  });

  it("refuses a yes given against older consent words (ACA-934)", async () => {
    expect(
      await code(
        wearables.connectFootbar(
          {
            idempotencyKey: idem(),
            athleteId: w.athleteId,
            consent: true,
            shownTextVersion: "2026-01-01.1",
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("an athlete under 18 can't connect for themself, nor can staff: a guardian gives it (ACA-2674)", async () => {
    const refusal = async (a: AuthData) => {
      try {
        await wearables.connectFootbar(
          { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
          { authData: a },
        );
        return ["ok", null, null];
      } catch (e) {
        const err = e as { code?: string; details?: unknown; message?: string };
        return [err.code ?? String(e), errorCodeOf(err.details) ?? null, err.message ?? null];
      }
    };
    const refused = [
      "permission_denied",
      "wearables_guardian_decides",
      "For an athlete under 18, a parent or guardian gives this consent in their app",
    ];
    expect(await refusal(child)).toEqual(refused);
    expect(await refusal(w.coach)).toEqual(refused);
    expect(await refusal(w.owner)).toEqual(refused);
    // Refused before anything is written: no consent recorded, no connection started.
    const orm = await getOrm();
    const [consents, connections] = await withTenant(orm, { tenantID: w.tenantId }, async (em) => [
      await em.count(ConsentRow, { athleteId: w.athleteId as never }),
      await em.count(ConnectionRow, { athleteId: w.athleteId as never }),
    ]);
    expect([consents, connections]).toEqual([0, 0]);
  });

  it("returns an S256 authorize URL; the verifier stays server-side", async () => {
    const r = await wearables.connectFootbar(
      {
        idempotencyKey: idem(),
        athleteId: w.athleteId,
        consent: true,
        shownTextVersion: FOOTBAR_CONSENT_TEXT_VERSION,
      },
      { authData: guardian },
    );
    // The consent records the words the guardian read.
    const consents = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(ConsentRow, { athleteId: w.athleteId as never }, { orderBy: { grantedAt: "desc" } }),
    );
    expect(consents[0]?.textVersion).toBe(FOOTBAR_CONSENT_TEXT_VERSION);
    expect(consents[0]?.grantedBy).toBe(guardian.userID);
    const url = new URL(r.authorizeUrl);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe(r.state);
    expect(url.searchParams.get("code_verifier")).toBeNull();
    state = r.state;
  });

  it("the callback exchanges the code, seals the tokens and redirects to the app", async () => {
    const out = await handleFootbarCallback({ code: "fixture-code", state }, noEvents);
    expect(out.outcome).toBe("connected");
    expect(out.location).toBe(
      `academorix://integrations/footbar/connected?state=${encodeURIComponent(state)}`,
    );
    const tokenCall = fb.calls.find((c) => c.path === "/oauth/token/")!;
    expect(tokenCall.body).toContain("grant_type=authorization_code");
    expect(tokenCall.body).toContain("code_verifier=");
    const c = await connection();
    connectionId = c.id;
    expect(c.status).toBe("connected");
    expect(c.externalUserId).toBe("4812");
    expect(c.tokenKeyId).toBe("dev");
    expect(c.tokenBlob).toBeTruthy();
    expect(c.tokenBlob).not.toContain("fixture-access-1");
    expect(c.tokenBlob).not.toContain("fixture-refresh-1");
  });

  it("a replayed callback is refused (state consumed once)", async () => {
    expect((await handleFootbarCallback({ code: "fixture-code", state }, noEvents)).outcome).toBe(
      "invalid",
    );
    expect(
      (await handleFootbarCallback({ code: "x", state: "not-a-state" }, noEvents)).outcome,
    ).toBe("invalid");
  });

  it("imported the recent sessions and metered the requests", async () => {
    const s = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: w.owner });
    expect(s.status).toBe("connected");
    expect(s.sessionCount).toBe(2);
    expect(JSON.stringify(s)).not.toContain("fixture-access");
    expect((await budgetNow()).used).toBeGreaterThanOrEqual(3);
    // The attempt is the guardian's: only they read its outcome back.
    const confirm = await wearables.confirmFootbarConnect(
      { athleteId: w.athleteId, state },
      { authData: guardian },
    );
    expect(confirm.outcome).toBe("connected");
    expect(
      await code(
        wearables.confirmFootbarConnect({ athleteId: w.athleteId, state }, { authData: w.owner }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        wearables.confirmFootbarConnect({ athleteId: w.athleteId, state }, { authData: w.coach }),
      ),
    ).toBe("not_found");
  });

  it("a coach on the team sees the sessions; a coach elsewhere doesn't", async () => {
    const mine = await wearables.wearableSessions(
      { athleteId: w.athleteId },
      { authData: w.coach },
    );
    expect(mine.sessions).toHaveLength(2);
    expect(
      await code(wearables.wearableSessions({ athleteId: w.athleteId }, { authData: w.stranger })),
    ).toBe("not_found");
    const load = await wearables.teamLoad({ teamId: w.teamId, weeks: 4 }, { authData: w.coach });
    expect(load.rosterCount).toBe(1);
    expect(load.connectedCount).toBe(1);
  });
});

describe("matching", () => {
  it("matches a Footbar session to the team's scheduled match", async () => {
    const { importSession } = await import("../modules/wearables/services/sessions.service");
    const { SESSION_DETAIL } = await import("../contracts/testing/test-world");
    const detail = (await import("@academorix/footbar")).sessionDetailSchema.parse(SESSION_DETAIL);
    const eventId = "evt_" + "0".repeat(26);
    const r = await importSession(
      w.tenantId,
      { id: connectionId as never, athleteId: w.athleteId as never },
      detail,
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
    expect(r.created).toBe(false);
    expect(r.match).toMatchObject({ kind: "event", eventId, teamId: w.teamId });
    const ev = await wearables.eventLoad({ eventId }, { authData: w.coach });
    expect(ev.rows).toHaveLength(1);
  });
});

describe("single-flight refresh", () => {
  async function expire() {
    const t = toStoredTokens(
      {
        access_token: "fixture-access-old",
        refresh_token: "fixture-refresh-old",
        expires_in: 1,
        token_type: "Bearer",
        scope: "read_from_trackers",
        user: { id: 4812 },
      } as never,
      Date.now() - 60_000,
    );
    await tokenStore(w.tenantId).save(connectionId, t);
  }

  it("two managers (two instances) refreshing at once rotate the token once", async () => {
    await expire();
    const before = fb.calls.filter((c) => c.body.includes("grant_type=refresh_token")).length;
    const mk = () =>
      createTokenManager({
        store: tokenStore(w.tenantId),
        lock: advisoryLock,
        refresh: (refreshToken) =>
          refreshTokens({ fetch: fb.fetch, clientId: "academorix-local", refreshToken }),
      });
    const [a, b] = await Promise.all([
      mk().getAccessToken(connectionId),
      mk().getAccessToken(connectionId),
    ]);
    expect(a).toBe("fixture-access-2");
    expect(b).toBe("fixture-access-2");
    expect(
      fb.calls.filter((c) => c.body.includes("grant_type=refresh_token")).length - before,
    ).toBe(1);
  });
});

describe("webhooks (unsigned: path token, dedupe, re-fetch)", () => {
  const body = (o: object) => JSON.stringify(o);

  it("refuses a wrong or unconfigured path token", async () => {
    expect(
      (await acceptFootbarWebhook("guess", "fixture-path-token", body(WEBHOOK_SESSION_CREATE)))
        .status,
    ).toBe(404);
    expect(
      (await acceptFootbarWebhook("anything", null, body(WEBHOOK_SESSION_CREATE))).status,
    ).toBe(404);
  });

  it("acks, and dedupes on (object_id, aspect_type, event_time)", async () => {
    const msg = { ...WEBHOOK_SESSION_CREATE, event_time: new Date().toISOString() };
    expect(
      (await acceptFootbarWebhook("fixture-path-token", "fixture-path-token", body(msg))).outcome,
    ).toBe("queued");
    expect(
      (await acceptFootbarWebhook("fixture-path-token", "fixture-path-token", body(msg))).outcome,
    ).toBe("duplicate");
    expect(
      (await acceptFootbarWebhook("fixture-path-token", "fixture-path-token", "not json")).outcome,
    ).toBe("ignored");
  });

  it("the worker re-fetches the session through the API", async () => {
    // The delivery reaches every academy holding Footbar user 4812, and other files connect the same fixture user in the
    // shared database, each academy with its own family consent. This academy (consent given) re-fetches and imports;
    // the delivery's outcome is the strictest over every academy it reached (webhook-fanout.function.ts).
    const fetchedFor: string[] = [];
    const results: [string, AcademyResult][] = [];
    const out = await processFootbarWebhook(
      {
        idempotencyKey: `t:${Date.now()}`,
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
        events: noEvents,
        onAcademy: (tenantId, result) => results.push([tenantId, result]),
      },
    );
    expect(results.filter(([t]) => t === w.tenantId).map(([, r]) => r)).toEqual(["processed"]);
    expect(fetchedFor).toContain(w.tenantId);
    expect(out).toBe(
      deliveryOutcome(
        results.length,
        results.map(([, r]) => r),
      ),
    );
  });

  it("wearables off for the academy: accepted and dropped, nothing fetched or stored (ACA-3064)", async () => {
    // The intake acks before any academy is known; the worker then drops this academy's import.
    const msg = { ...WEBHOOK_SESSION_CREATE, event_time: new Date().toISOString() };
    expect(
      (await acceptFootbarWebhook("fixture-path-token", "fixture-path-token", body(msg))).status,
    ).toBe(200);
    const orm = await getOrm();
    const countSessions = () =>
      withTenant(orm, { tenantID: w.tenantId }, (em) => em.count(SessionRow, {}));
    const before = await countSessions();
    const fetchedFor: string[] = [];
    const results: [string, AcademyResult][] = [];
    await processFootbarWebhook(
      {
        idempotencyKey: `t-off:${Date.now()}`,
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
        events: noEvents,
        onAcademy: (tenantId, result) => results.push([tenantId, result]),
        moduleOn: async (tenantId) => tenantId !== w.tenantId,
      },
    );
    expect(results.filter(([t]) => t === w.tenantId).map(([, r]) => r)).toEqual(["none"]);
    expect(fetchedFor).not.toContain(w.tenantId);
    expect(await countSessions()).toBe(before);
  });
});

describe("EPTS (quote → confirmation → job → aggregates)", () => {
  let sessionId: string;
  beforeAll(async () => {
    const orm = await getOrm();
    sessionId = await withTenant(
      orm,
      { tenantID: w.tenantId },
      async (em) => (await em.findOneOrFail(SessionRow, { externalId: "90377" })).id,
    );
  });

  it("training sessions can't be fetched; a wrong token is refused", async () => {
    const orm = await getOrm();
    const training = await withTenant(
      orm,
      { tenantID: w.tenantId },
      async (em) => (await em.findOneOrFail(SessionRow, { externalId: "90311" })).id,
    );
    expect(
      await code(wearables.quoteEpts({ wearableSessionId: training }, { authData: w.coach })),
    ).toBe("failed_precondition");
    await wearables.quoteEpts({ wearableSessionId: sessionId }, { authData: w.coach });
    expect(
      await code(
        wearables.fetchEpts(
          { idempotencyKey: idem(), wearableSessionId: sessionId, confirmationToken: "nope" },
          { authData: w.coach },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("503 + Retry-After → preparing; then ready with aggregates only, billed once", async () => {
    // fetchEpts also queues the real `wearables-epts-job` subscription; keep its EPTS calls at 503
    // so it can't race this test's scripted runs to `ready` (it would make them a no-op).
    setFootbarFetchForTests((input, init) =>
      new URL(input).pathname.startsWith("/v1/session/epts")
        ? Promise.resolve(new Response("", { status: 503, headers: { "Retry-After": "600" } }))
        : fb.fetch(input, init),
    );
    try {
      const q = await wearables.quoteEpts({ wearableSessionId: sessionId }, { authData: w.coach });
      expect(q.price).toEqual({ amountMinor: 3, currency: "EUR" });
      const v = await wearables.fetchEpts(
        {
          idempotencyKey: idem(),
          wearableSessionId: sessionId,
          confirmationToken: q.confirmationToken,
        },
        { authData: w.coach },
      );
      expect(v.status).toBe("preparing");
      const job = { tenantId: w.tenantId, eptsRequestId: v.requestId };
      const notReady = scriptedClient(
        async () => new Response("", { status: 503, headers: { "Retry-After": "40" } }),
      );
      await expect(runEptsJob(job, () => notReady)).rejects.toBeInstanceOf(EptsNotReady);
      const ready = await runEptsJob(job, () => scriptedClient(fb.fetch));
      expect(ready?.status).toBe("ready");
      expect(ready?.summary?.shots).toHaveLength(2);
      expect(ready?.summary?.highAccCount).toBe(2);
      expect(JSON.stringify(ready)).not.toContain("09:45:01");
      expect(await runEptsJob(job, () => scriptedClient(fb.fetch))).toBeNull();
      const orm = await getOrm();
      const row = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
        em.findOneOrFail(EptsRow, { id: v.requestId as never }),
      );
      expect(row.costRecordedAt).toBeTruthy();
      expect(row.tokenHash).not.toBe(q.confirmationToken);
      const t = await wearables.eptsTimeline(
        { wearableSessionId: sessionId },
        { authData: w.coach },
      );
      expect(t.timeline?.status).toBe("ready");
    } finally {
      setFootbarFetchForTests(fb.fetch);
    }
  });
});

describe("revocation", () => {
  it("invalid_grant → needs_reconnect, tokens purged", async () => {
    const t = toStoredTokens(
      {
        access_token: "fixture-access-x",
        refresh_token: "fixture-refresh-x",
        expires_in: 1,
        token_type: "Bearer",
        scope: "read_from_trackers",
        user: { id: 4812 },
      } as never,
      Date.now() - 60_000,
    );
    await tokenStore(w.tenantId).save(connectionId, t);
    fb.tokenAnswers.push(() => tokenJson(INVALID_GRANT, 400));
    const m = createTokenManager({
      store: tokenStore(w.tenantId),
      lock: advisoryLock,
      refresh: (refreshToken) =>
        refreshTokens({ fetch: fb.fetch, clientId: "academorix-local", refreshToken }),
    });
    await expect(m.getAccessToken(connectionId)).rejects.toThrow(/reconnect/);
    const c = await connection();
    expect(c.status).toBe("needs_reconnect");
    expect(c.tokenBlob).toBeNull();
  });

  it("disconnect purges tokens and (by choice) the imported data", async () => {
    const s = await wearables.disconnectFootbar(
      { idempotencyKey: idem(), athleteId: w.athleteId, keepImported: false },
      { authData: w.owner },
    );
    expect(s.status).toBe("revoked");
    expect(s.sessionCount).toBe(0);
    const c = await connection();
    expect(c.tokenBlob).toBeNull();
  });

  it("a deauthorization webhook revokes a live connection (flag off: on the claim)", async () => {
    const w2 = await wearablesWorld("wbd");
    // An adult athlete connects for themself (ACA-2674); the claim then revokes it.
    const self = athleteSelf(w2, true);
    const r = await wearables.connectFootbar(
      { idempotencyKey: idem(), athleteId: w2.athleteId, consent: true },
      { authData: self },
    );
    expect((await handleFootbarCallback({ code: "c2", state: r.state }, noEvents)).outcome).toBe(
      "connected",
    );
    expect(
      (await wearables.footbarStatus({ athleteId: w2.athleteId }, { authData: w2.owner })).status,
    ).toBe("connected");
    await processFootbarWebhook(
      {
        idempotencyKey: `d:${Date.now()}`,
        kind: "deauthorized",
        aspect: null,
        sessionId: null,
        userId: WEBHOOK_DEAUTHORIZED.user_id,
        eventTime: new Date().toISOString(),
      },
      { client: () => scriptedClient(fb.fetch), events: noEvents, authV2: false },
    );
    const s = await wearables.footbarStatus({ athleteId: w2.athleteId }, { authData: w2.owner });
    expect(s.status).toBe("revoked");
    fromPublicId("athlete", w2.athleteId);
  });

  describe("flag on: a revoke claim is checked with Footbar first (ACA-2981)", () => {
    /** A live connection (an adult athlete connected for themself), proven before the claim. */
    async function connected(label: string) {
      const wx = await wearablesWorld(label);
      await adultConnected(wx, `c-${label}`);
      const before = await rowOf(wx);
      expect(before.status).toBe("connected");
      expect(before.tokenBlob).not.toBeNull();
      expect(before.revokeCheck ?? null).toBeNull();
      return wx;
    }
    async function rowOf(wx: WearablesWorld) {
      const orm = await getOrm();
      return withTenant(orm, { tenantID: wx.tenantId }, (em) =>
        em.findOneOrFail(ConnectionRow, { athleteId: wx.athleteId as never }),
      );
    }
    const claim = (answer: RevokeProbeAnswer) =>
      processFootbarWebhook(
        {
          idempotencyKey: `d:${answer}:${Date.now()}`,
          kind: "deauthorized",
          aspect: null,
          sessionId: null,
          userId: WEBHOOK_DEAUTHORIZED.user_id,
          eventTime: new Date().toISOString(),
        },
        { events: noEvents, authV2: true, probe: async () => answer },
      );

    it("a forged claim (Footbar says the token is valid) keeps the connection and its tokens", async () => {
      const wx = await connected("wrf");
      await claim("valid");
      const c = await rowOf(wx);
      expect(c.status).toBe("connected");
      expect(c.tokenBlob).not.toBeNull();
      expect(c.revokeCheck).toMatchObject({ state: "refused" });
    });

    it("Footbar unreachable: check pending, nothing purged, the delivery is retried", async () => {
      const wx = await connected("wrp");
      expect(await claim("unreachable")).toBe(REVOKE_CHECK_PENDING);
      const c = await rowOf(wx);
      expect(c.status).toBe("connected");
      expect(c.tokenBlob).not.toBeNull();
      expect(c.revokeCheck).toMatchObject({ state: "pending", attempts: 1 });
    });

    it("Footbar confirms (401 / invalid_grant): purged", async () => {
      const wx = await connected("wrr");
      await claim("revoked");
      const c = await rowOf(wx);
      expect(c.status).toBe("revoked");
      expect(c.tokenBlob).toBeNull();
      expect(c.revokeCheck).toBeNull();
    });
  });
});

describe("ported from the fixture suite (overview, roles, load, single-use EPTS)", () => {
  let w3: WearablesWorld;
  let viewer: ReturnType<typeof authAs>;
  let frontDesk: ReturnType<typeof authAs>;

  beforeAll(async () => {
    w3 = await wearablesWorld("wfx");
    viewer = authAs({
      tenantID: w3.tenantId,
      grants: [grant("branch_manager", w3.teamPath.split(".")[0]!)],
    });
    frontDesk = authAs({
      tenantID: w3.tenantId,
      grants: [grant("front_desk", w3.teamPath.split(".")[0]!)],
    });
    await adultConnected(w3, "c3");
  });

  it("the integration overview counts connections, names the scope and the weekly meter", async () => {
    const o = await wearables.footbarIntegration({ authData: w3.owner });
    expect(o.scope).toBe("read_from_trackers");
    expect(o.connections.map((c) => [c.athleteId, c.status])).toEqual([
      [w3.athleteId, "connected"],
    ]);
    expect(o.counts).toMatchObject({ connected: 1 });
    expect(o.budget.used).toBeGreaterThanOrEqual(0);
    expect(await code(wearables.footbarIntegration({ authData: w3.coach }))).toBe(
      "permission_denied",
    );
  });

  it("staff who only view can't disconnect; staff without the view get not_found", async () => {
    expect(
      await code(
        wearables.disconnectFootbar(
          { idempotencyKey: idem(), athleteId: w3.athleteId, keepImported: true },
          { authData: viewer },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(wearables.footbarStatus({ athleteId: w3.athleteId }, { authData: frontDesk })),
    ).toBe("not_found");
  });

  it("team load: weekly rows add up for the coach; others don't see the team", async () => {
    const r = await wearables.teamLoad({ teamId: w3.teamId, weeks: 6 }, { authData: w3.coach });
    expect(r.weekStarts).toHaveLength(6);
    const row = r.rows.find((x) => x.athleteId === w3.athleteId)!;
    expect(row.weekly.reduce((s, x) => s + x.sessions, 0)).toBe(row.sessions);
    expect(await code(wearables.teamLoad({ teamId: w3.teamId }, { authData: frontDesk }))).toBe(
      "not_found",
    );
  });

  it("an EPTS confirmation is single-use; staff without the fetch permission can't quote", async () => {
    const list = await wearables.wearableSessions(
      { athleteId: w3.athleteId },
      { authData: w3.coach },
    );
    const match = list.sessions.find((s) => s.activity === "match")!;
    const detail = await wearables.wearableSession({ id: match.id }, { authData: viewer });
    expect(detail.canFetchEpts).toBe(false);
    expect(
      await code(wearables.quoteEpts({ wearableSessionId: match.id }, { authData: viewer })),
    ).toBe("permission_denied");
    const q = await wearables.quoteEpts({ wearableSessionId: match.id }, { authData: w3.coach });
    const fetch = () =>
      wearables.fetchEpts(
        {
          idempotencyKey: idem(),
          wearableSessionId: match.id,
          confirmationToken: q.confirmationToken,
        },
        { authData: w3.coach },
      );
    expect((await fetch()).status).toBe("preparing");
    expect(await code(fetch())).toBe("failed_precondition");
  });
});
