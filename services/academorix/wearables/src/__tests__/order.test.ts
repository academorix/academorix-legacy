import { newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { wearables } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import { ConnectionRow, ConsentRow, EptsRow, SessionRow } from "../database/entities/entities";
import {
  eptsJobRequested,
  wearableConnectionChanged,
} from "../modules/wearables/events/wearable-events.event";
import { getOrm } from "../database/orm";
import { consentGiverFixture } from "../contracts/testing/test-fixtures";
import { fakeFootbar, wearablesWorld, type WearablesWorld } from "../contracts/testing/test-world";

/*
 * The order of the two writes (`POST /wearables/epts/fetch`, `POST /wearables/footbar/disconnect`)
 * and the input / rule order of the seven reads, pinned through what a caller, the topics and the
 * audit topic can see:
 *
 *   write:  session (tenant)  ->  input check (the id)  ->  Idempotency-Key checks and replay lookup
 *           ->  one transaction (the athlete rule is read from the placement rows there)
 *           ->  after the commit: the topic publish (and, for a disconnect, the global user row)
 *           ->  audit line  ->  answer (a disconnect answers with the view as it is then)
 *   read:   session (tenant)  ->  input check  ->  one transaction (the rule is read there)
 *           ->  names from people / identity / tenancy / scheduling, after the transaction
 *
 * wearables has no permission key before the transaction (except `footbarIntegration`): the rule is
 * `requireForAthlete` / `allowedForTeam` on the athlete's placement rows. So there is no
 * "permission before the key" case; the id check comes before the key, a refusal is not remembered,
 * a replay runs nothing (no second publish, no second audit line) and the publish comes BEFORE the
 * audit line. Any change to how these endpoints are built, by hand or by the service generator, must
 * keep every case here green without editing it. The three public or raw endpoints, `connectFootbar`,
 * `confirmFootbarConnect`, `quoteEpts` and the internal ones are written by hand and covered by
 * wearables.test.ts and isolation.test.ts. Fake ids and the recorded Footbar only; no secret.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("wearables_session_not_found", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

/** Code and stable code only, for the cases whose message is not the point. */
const short = async (p: Promise<unknown>): Promise<[string, string | undefined] | "ok"> => {
  const f = await failure(p);
  return f === "ok" ? f : [f.code, f.stable];
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const NO_TENANT: Stable = {
  code: "failed_precondition",
  message: "no active tenant; switch tenant first",
  stable: "no_active_tenant",
};
const INVALID_ID: [string, string] = ["invalid_argument", "invalid_id"];
const KEY_REQUIRED: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};
const KEY_INVALID: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
  stable: "idempotency_key_invalid",
};
const SESSION_NOT_FOUND: [string, string] = ["not_found", "wearables_session_not_found"];
const ATHLETE_NOT_FOUND: [string, string] = ["not_found", "wearables_athlete_not_found"];
const MISSING_PERMISSION: [string, string] = ["permission_denied", "wearables_missing_permission"];
const NO_CONNECTION: [string, string] = [
  "not_found",
  "wearables_no_footbar_connection_for_this_athlete",
];
const PRICE_EXPIRED: [string, string] = [
  "failed_precondition",
  "wearables_price_confirmation_expired_ask",
];

interface World extends WearablesWorld {
  /** Branch manager over the whole academy: may view, may not connect or fetch EPTS. */
  viewer: AuthData;
  /** The athlete's guardian: the athlete is under 18, so they connect Footbar (ACA-2674). */
  guardian: AuthData;
  /** The athlete's Footbar connection and its imported sessions (a match and a training). */
  matchId: string;
  trainingId: string;
}

const root = (w: WearablesWorld) => w.teamPath.split(".")[0]!;

/*
 * Who records the Footbar consent follows the from-18 rule (ACA-2674), pinned on for this file: the
 * athlete is under 18, so their guardian connects; staff never do. Disconnecting stays with whoever
 * holds `wearables.connect` (the owner here), so the write cases below run as before.
 */
const consentGiver = consentGiverFixture();

/** One tenant per case, so a count or an audit line never carries another case's rows. */
async function world(label: string, connected: boolean): Promise<World> {
  const w = await wearablesWorld(label);
  const viewer = authAs({
    tenantID: w.tenantId,
    grants: [grant("branch_manager", root(w))],
    name: "Vera Viewer",
  });
  const guardian = consentGiver.guardianOf(w);
  if (!connected) return { ...w, viewer, guardian, matchId: "", trainingId: "" };
  // The link is live (connected, tokens stored) before any case runs against it.
  await consentGiver.connectAs(w, guardian, "order");
  const orm = await getOrm();
  const ids = await withTenant(orm, { tenantID: w.tenantId }, async (em) => ({
    matchId: (await em.findOneOrFail(SessionRow, { externalId: "90377" })).id as string,
    trainingId: (await em.findOneOrFail(SessionRow, { externalId: "90311" })).id as string,
  }));
  return { ...w, viewer, guardian, ...ids };
}

const connectionOf = async (w: WearablesWorld) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(ConnectionRow, { athleteId: w.athleteId as never }),
  );

const sessionCount = async (w: WearablesWorld) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.count(SessionRow, { athleteId: w.athleteId as never }),
  );

const eptsRows = async (w: WearablesWorld, sessionId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(EptsRow, { wearableSessionId: sessionId as never }),
  );

const liveConsents = async (w: WearablesWorld) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.count(ConsentRow, { athleteId: w.athleteId as never, provider: "footbar", revokedAt: null }),
  );

describe("order of the EPTS fetch and disconnect writes, and of the reads", () => {
  const audits = vi.spyOn(auditRecorded, "publish");
  const jobs = vi.spyOn(eptsJobRequested, "publish");
  const changes = vi.spyOn(wearableConnectionChanged, "publish");
  const fb = fakeFootbar();

  beforeAll(() => {
    consentGiver.pin();
    audits.mockClear();
    jobs.mockClear();
    changes.mockClear();
    // The recorded Footbar answers everything, except that the paid EPTS calls stay at 503:
    // `fetchEpts` also queues the real `wearables-epts-job` subscription, which must not race
    // these cases to `ready`.
    setFootbarFetchForTests((input, init) =>
      new URL(input).pathname.startsWith("/v1/session/epts")
        ? Promise.resolve(new Response("", { status: 503, headers: { "Retry-After": "600" } }))
        : fb.fetch(input, init),
    );
  });
  afterAll(() => {
    setFootbarFetchForTests(null);
    consentGiver.restore();
    audits.mockRestore();
    jobs.mockRestore();
    changes.mockRestore();
  });

  /** This tenant's audit lines, oldest first, with the global call number of each publish. */
  const lines = (tenantId: string, prefix?: string) =>
    audits.mock.calls
      .map(([m], i) => ({ m, at: audits.mock.invocationCallOrder[i]! }))
      .filter((x) => x.m.tenantId === tenantId && (!prefix || x.m.action.startsWith(prefix)));
  const jobsOf = (tenantId: string) =>
    jobs.mock.calls
      .map(([m], i) => ({ m, at: jobs.mock.invocationCallOrder[i]! }))
      .filter((x) => x.m.tenantId === tenantId);
  const revokedEvents = (tenantId: string) =>
    changes.mock.calls
      .map(([m], i) => ({ m, at: changes.mock.invocationCallOrder[i]! }))
      .filter((x) => x.m.tenantId === tenantId && x.m.kind === "revoked");

  /** A fresh quote for the match, taken as the athlete's coach. */
  const quote = async (w: World) =>
    (await wearables.quoteEpts({ wearableSessionId: w.matchId }, { authData: w.coach }))
      .confirmationToken;

  it("O1 the tenant, then the id, are checked before the key (both writes)", async () => {
    const w = await world("wo1", false);
    const noTenant = authAs({ tenantID: null, name: "nowhere" });

    // No academy entered: the tenant error wins over a malformed id, on both writes.
    expect(
      await failure(
        wearables.fetchEpts(
          { idempotencyKey: noKey, wearableSessionId: "not-an-id", confirmationToken: "x" },
          { authData: noTenant },
        ),
      ),
    ).toEqual(NO_TENANT);
    expect(
      await failure(
        wearables.disconnectFootbar(
          { idempotencyKey: noKey, athleteId: "not-an-id", keepImported: true },
          { authData: noTenant },
        ),
      ),
    ).toEqual(NO_TENANT);

    // A malformed id with no key, and with a bad key: the id error, never the key message.
    for (const key of [noKey, "short"]) {
      expect(
        await short(
          wearables.fetchEpts(
            { idempotencyKey: key, wearableSessionId: "not-an-id", confirmationToken: "x" },
            { authData: w.coach },
          ),
        ),
      ).toEqual(INVALID_ID);
      expect(
        await short(
          wearables.disconnectFootbar(
            { idempotencyKey: key, athleteId: "not-an-id", keepImported: true },
            { authData: w.owner },
          ),
        ),
      ).toEqual(INVALID_ID);
    }
    // An id of another kind is malformed too (an athlete id is not a session id, and the reverse).
    expect(
      await short(
        wearables.fetchEpts(
          { idempotencyKey: noKey, wearableSessionId: w.athleteId, confirmationToken: "x" },
          { authData: w.coach },
        ),
      ),
    ).toEqual(INVALID_ID);
    expect(
      await short(
        wearables.disconnectFootbar(
          { idempotencyKey: noKey, athleteId: w.teamId, keepImported: true },
          { authData: w.owner },
        ),
      ),
    ).toEqual(INVALID_ID);

    expect(lines(w.tenantId)).toHaveLength(0);
    expect(jobsOf(w.tenantId)).toHaveLength(0);
  });

  it("O2 a well-formed id gets the key checks, before any row is looked at", async () => {
    const w = await world("wo2", false);
    // The session and the connection do not exist: the key message still wins over not_found.
    const unknownSession = newPublicId("wearableSession");
    for (const [key, expected] of [
      [noKey, KEY_REQUIRED],
      ["short", KEY_INVALID],
    ] as const) {
      expect(
        await failure(
          wearables.fetchEpts(
            { idempotencyKey: key, wearableSessionId: unknownSession, confirmationToken: "x" },
            { authData: w.coach },
          ),
        ),
      ).toEqual(expected);
      expect(
        await failure(
          wearables.disconnectFootbar(
            { idempotencyKey: key, athleteId: w.athleteId, keepImported: true },
            { authData: w.owner },
          ),
        ),
      ).toEqual(expected);
    }
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O3 fetchEpts: the rule runs inside the replay; a refusal stores nothing, publishes and audits nothing", async () => {
    const w = await world("wo3", true);
    const token = await quote(w);
    const key = idem();

    // An unknown session: not_found, and the same again with the same key (nothing was stored).
    const unknown = newPublicId("wearableSession");
    for (let i = 0; i < 2; i++)
      expect(
        await short(
          wearables.fetchEpts(
            { idempotencyKey: key, wearableSessionId: unknown, confirmationToken: token },
            { authData: w.coach },
          ),
        ),
      ).toEqual(SESSION_NOT_FOUND);

    // The rule is the athlete's placement rows, read in the transaction: a viewer who may only
    // view is permission_denied, a coach of another team does not even know the athlete.
    expect(
      await short(
        wearables.fetchEpts(
          { idempotencyKey: key, wearableSessionId: w.matchId, confirmationToken: token },
          { authData: w.viewer },
        ),
      ),
    ).toEqual(MISSING_PERMISSION);
    expect(
      await short(
        wearables.fetchEpts(
          { idempotencyKey: key, wearableSessionId: w.matchId, confirmationToken: token },
          { authData: w.stranger },
        ),
      ),
    ).toEqual(ATHLETE_NOT_FOUND);

    // Nothing was published or audited, the quote is untouched, and the refusals were not
    // remembered: the coach with the same key now runs the write.
    expect(jobsOf(w.tenantId)).toHaveLength(0);
    expect(lines(w.tenantId, "epts_request.")).toHaveLength(0);
    expect((await eptsRows(w, w.matchId)).map((r) => r.status)).toEqual(["quoted"]);
    const done = await wearables.fetchEpts(
      { idempotencyKey: key, wearableSessionId: w.matchId, confirmationToken: token },
      { authData: w.coach },
    );
    expect(done.status).toBe("preparing");
  });

  it("O4 fetchEpts: a wrong token or a used one is refused inside the replay and changes nothing", async () => {
    const w = await world("wo4", true);
    const token = await quote(w);
    const key = idem();

    for (let i = 0; i < 2; i++)
      expect(
        await short(
          wearables.fetchEpts(
            { idempotencyKey: key, wearableSessionId: w.matchId, confirmationToken: "nope" },
            { authData: w.coach },
          ),
        ),
      ).toEqual(PRICE_EXPIRED);
    expect((await eptsRows(w, w.matchId)).map((r) => r.status)).toEqual(["quoted"]);
    expect(jobsOf(w.tenantId)).toHaveLength(0);
    expect(lines(w.tenantId, "epts_request.")).toHaveLength(0);

    // The right token, with a key never used: the write runs once.
    const first = await wearables.fetchEpts(
      { idempotencyKey: key, wearableSessionId: w.matchId, confirmationToken: token },
      { authData: w.coach },
    );
    expect(first.status).toBe("preparing");

    // The confirmation is single use: another key with the same token is refused.
    expect(
      await short(
        wearables.fetchEpts(
          { idempotencyKey: idem(), wearableSessionId: w.matchId, confirmationToken: token },
          { authData: w.coach },
        ),
      ),
    ).toEqual(PRICE_EXPIRED);
    expect(jobsOf(w.tenantId)).toHaveLength(1);
    expect(lines(w.tenantId, "epts_request.")).toHaveLength(1);
  });

  it("O5 fetchEpts: the job is published BEFORE the one audit line; a replay runs nothing", async () => {
    const w = await world("wo5", true);
    const token = await quote(w);
    const key = idem();
    const req = { idempotencyKey: key, wearableSessionId: w.matchId, confirmationToken: token };

    const first = await wearables.fetchEpts(req, { authData: w.coach });
    expect(first.status).toBe("preparing");
    expect(first.cost).toEqual({ amountMinor: 3, currency: "EUR" });

    const job = jobsOf(w.tenantId);
    expect(job).toHaveLength(1);
    expect(job[0]!.m).toMatchObject({ tenantId: w.tenantId, eptsRequestId: first.requestId });

    const audit = lines(w.tenantId, "epts_request.");
    expect(audit).toHaveLength(1);
    expect(audit[0]!.m).toMatchObject({
      action: "epts_request.confirmed",
      tenantId: w.tenantId,
      scopePath: w.teamPath,
      idempotencyKey: key,
      target: { type: "epts_request", id: first.requestId, athleteId: w.athleteId },
      changes: [{ field: "cost", after: first.cost, class: "internal" }],
    });
    // The order: the publish comes first, then the audit line (the generator's default would audit first).
    expect(job[0]!.at).toBeLessThan(audit[0]!.at);

    // A replay answers the first body and publishes and audits nothing a second time.
    const again = await wearables.fetchEpts(req, { authData: w.coach });
    expect(again).toEqual(first);
    expect(jobsOf(w.tenantId)).toHaveLength(1);
    expect(lines(w.tenantId, "epts_request.")).toHaveLength(1);
  });

  it("O6 disconnectFootbar: the rule runs inside the replay, before 'no connection' is judged", async () => {
    const w = await world("wo6", false);
    const key = idem();
    const req = { idempotencyKey: key, athleteId: w.athleteId, keepImported: true };

    // The athlete has no Footbar connection. The viewer may only view; the stranger cannot see the
    // athlete; the owner may disconnect and gets the "no connection" answer. Each, twice with the same
    // key: nothing is stored.
    for (let i = 0; i < 2; i++) {
      expect(await short(wearables.disconnectFootbar(req, { authData: w.viewer }))).toEqual(
        MISSING_PERMISSION,
      );
      expect(await short(wearables.disconnectFootbar(req, { authData: w.stranger }))).toEqual(
        ATHLETE_NOT_FOUND,
      );
      expect(await short(wearables.disconnectFootbar(req, { authData: w.owner }))).toEqual(
        NO_CONNECTION,
      );
    }
    expect(revokedEvents(w.tenantId)).toHaveLength(0);
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O7 disconnectFootbar: the event goes out BEFORE the one audit line, and the answer is read after both", async () => {
    const w = await world("wo7", true);
    const key = idem();
    const req = { idempotencyKey: key, athleteId: w.athleteId, keepImported: true };
    const before = await connectionOf(w);
    expect(before.tokenBlob).toBeTruthy();
    expect(await liveConsents(w)).toBe(1);

    const first = await wearables.disconnectFootbar(req, { authData: w.owner });
    // The answer is the athlete's view as it is after the write (tokens gone, consent revoked).
    expect(first).toMatchObject({
      athleteId: w.athleteId,
      provider: "footbar",
      status: "revoked",
      consent: { granted: false },
      sessionCount: 2,
    });
    const after = await connectionOf(w);
    expect(after.tokenBlob).toBeNull();
    expect(after.status).toBe("revoked");
    expect(await liveConsents(w)).toBe(0);

    const event = revokedEvents(w.tenantId);
    expect(event).toHaveLength(1);
    expect(event[0]!.m).toMatchObject({
      tenantId: w.tenantId,
      connectionId: before.id,
      athleteId: w.athleteId,
      provider: "footbar",
      kind: "revoked",
      reason: "Disconnected",
      // The person who connected (the guardian) is told, whoever disconnects.
      notifyUserIds: [w.guardian.userID],
    });
    const audit = lines(w.tenantId, "wearable_connection.disconnected");
    expect(audit).toHaveLength(1);
    expect(audit[0]!.m).toMatchObject({
      action: "wearable_connection.disconnected",
      tenantId: w.tenantId,
      scopePath: w.teamPath,
      idempotencyKey: key,
      target: {
        type: "wearable_connection",
        id: before.id,
        athleteId: w.athleteId,
        label: "Footbar",
      },
      changes: [{ field: "keepImported", after: true, class: "internal" }],
    });
    expect(event[0]!.at).toBeLessThan(audit[0]!.at);

    // A replay answers the first body and runs nothing: no second event, no second audit line.
    const again = await wearables.disconnectFootbar(req, { authData: w.owner });
    expect(again).toEqual(first);
    expect(revokedEvents(w.tenantId)).toHaveLength(1);
    expect(lines(w.tenantId, "wearable_connection.disconnected")).toHaveLength(1);
  });

  it("O8 disconnectFootbar: keepImported decides what happens to the imported data", async () => {
    const keep = await world("wo8k", true);
    const drop = await world("wo8d", true);
    // An EPTS quote on the match, so the delete has a row to take along.
    await quote(drop);
    expect(await eptsRows(drop, drop.matchId)).toHaveLength(1);

    const kept = await wearables.disconnectFootbar(
      { idempotencyKey: idem(), athleteId: keep.athleteId, keepImported: true },
      { authData: keep.owner },
    );
    expect(kept.sessionCount).toBe(2);
    expect(await sessionCount(keep)).toBe(2);

    const dropped = await wearables.disconnectFootbar(
      { idempotencyKey: idem(), athleteId: drop.athleteId, keepImported: false },
      { authData: drop.owner },
    );
    expect(dropped.status).toBe("revoked");
    expect(dropped.sessionCount).toBe(0);
    expect(await sessionCount(drop)).toBe(0);
    expect(await eptsRows(drop, drop.matchId)).toHaveLength(0);

    const audit = lines(drop.tenantId, "wearable_connection.disconnected");
    expect(audit).toHaveLength(1);
    expect(audit[0]!.m).toMatchObject({ changes: [{ field: "keepImported", after: false }] });
  });

  it("O9 the reads: tenant, then the input, then the rule (no connection is used for a bad id)", async () => {
    const w = await world("wo9", true);
    const noTenant = authAs({ tenantID: null, name: "nowhere" });

    // No academy entered wins over a malformed id.
    for (const call of [
      () => wearables.footbarStatus({ athleteId: "not-an-id" }, { authData: noTenant }),
      () => wearables.wearableSessions({}, { authData: noTenant }),
      () => wearables.wearableSession({ id: "not-an-id" }, { authData: noTenant }),
      () => wearables.teamLoad({ teamId: "not-an-id" }, { authData: noTenant }),
      () => wearables.eventLoad({ eventId: "not-an-id" }, { authData: noTenant }),
      () => wearables.eptsTimeline({ wearableSessionId: "not-an-id" }, { authData: noTenant }),
      () => wearables.footbarIntegration({ authData: noTenant }),
    ])
      expect(await failure(call())).toEqual(NO_TENANT);

    // A malformed id is refused as such.
    for (const call of [
      () => wearables.footbarStatus({ athleteId: "not-an-id" }, { authData: w.owner }),
      () => wearables.wearableSession({ id: "not-an-id" }, { authData: w.owner }),
      () => wearables.teamLoad({ teamId: "not-an-id" }, { authData: w.owner }),
      () => wearables.eventLoad({ eventId: "not-an-id" }, { authData: w.owner }),
      () => wearables.eptsTimeline({ wearableSessionId: "not-an-id" }, { authData: w.owner }),
      () => wearables.wearableSessions({ athleteId: "not-an-id" }, { authData: w.owner }),
      () => wearables.wearableSessions({ teamId: "not-an-id" }, { authData: w.owner }),
    ])
      expect(await short(call())).toEqual(INVALID_ID);

    // The sessions list wants one of its two filters, whatever the caller may see.
    expect(await failure(wearables.wearableSessions({}, { authData: w.owner }))).toEqual({
      code: "invalid_argument",
      message: "athleteId or teamId is required",
      stable: "wearables_athleteid_or_teamid_is_required",
    });
  });

  it("O10 the reads: the rule is read inside the transaction, in the same words as before", async () => {
    const w = await world("wo10", true);

    // A coach of another team does not know the athlete, the team or the session.
    expect(
      await short(wearables.footbarStatus({ athleteId: w.athleteId }, { authData: w.stranger })),
    ).toEqual(ATHLETE_NOT_FOUND);
    expect(
      await short(wearables.wearableSessions({ athleteId: w.athleteId }, { authData: w.stranger })),
    ).toEqual(ATHLETE_NOT_FOUND);
    expect(
      await short(wearables.wearableSessions({ teamId: w.teamId }, { authData: w.stranger })),
    ).toEqual(["not_found", "wearables_team_not_found"]);
    expect(await short(wearables.teamLoad({ teamId: w.teamId }, { authData: w.stranger }))).toEqual(
      ["not_found", "wearables_team_not_found"],
    );
    expect(
      await short(wearables.wearableSession({ id: w.matchId }, { authData: w.stranger })),
    ).toEqual(ATHLETE_NOT_FOUND);
    expect(
      await short(
        wearables.eptsTimeline({ wearableSessionId: w.matchId }, { authData: w.stranger }),
      ),
    ).toEqual(SESSION_NOT_FOUND);

    // An unknown session is not_found for the owner too.
    const unknown = newPublicId("wearableSession");
    expect(await short(wearables.wearableSession({ id: unknown }, { authData: w.owner }))).toEqual(
      SESSION_NOT_FOUND,
    );
    expect(
      await short(wearables.eptsTimeline({ wearableSessionId: unknown }, { authData: w.owner })),
    ).toEqual(SESSION_NOT_FOUND);

    // The settings overview is the one read with a permission key before the transaction.
    expect(await failure(wearables.footbarIntegration({ authData: w.coach }))).toMatchObject({
      code: "permission_denied",
    });
  });

  it("O11 the reads: the answers carry the names, and nothing from the transaction's side leaks", async () => {
    const w = await world("wo11", true);
    const status = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: w.owner });
    const list = await wearables.wearableSessions(
      { athleteId: w.athleteId },
      { authData: w.coach },
    );
    const detail = await wearables.wearableSession({ id: w.matchId }, { authData: w.coach });
    const load = await wearables.teamLoad({ teamId: w.teamId, weeks: 4 }, { authData: w.coach });
    const overview = await wearables.footbarIntegration({ authData: w.owner });
    const timeline = await wearables.eptsTimeline(
      { wearableSessionId: w.matchId },
      { authData: w.coach },
    );

    // The names are resolved after the transaction and are always strings (empty when unknown).
    expect(typeof status.athleteName).toBe("string");
    expect(typeof status.academyName).toBe("string");
    expect(typeof status.connection?.connectedByName).toBe("string");
    expect(typeof status.consent.byName).toBe("string");
    expect(list.sessions).toHaveLength(2);
    for (const s of list.sessions) expect(typeof s.athleteName).toBe("string");
    expect(typeof detail.athleteName).toBe("string");
    expect(load.rows.map((r) => r.athleteId)).toEqual([w.athleteId]);
    expect(typeof load.rows[0]!.athleteName).toBe("string");
    expect(overview.connections.map((c) => c.athleteId)).toEqual([w.athleteId]);
    expect(typeof overview.connections[0]!.athleteName).toBe("string");
    expect(timeline).toEqual({ timeline: null });

    // The transaction's side of the split never reaches the wire: no tenant id, no raw user ids,
    // no token (the connection's tokens and the OAuth state stay in the service).
    for (const answer of [status, list, detail, load, overview, timeline]) {
      const json = JSON.stringify(answer);
      expect(json).not.toContain('"tenantId"');
      expect(json).not.toContain('"connectedBy"');
      expect(json).not.toContain('"grantedBy"');
      expect(json).not.toContain('"tokenBlob"');
      expect(json).not.toContain("fixture-access");
      expect(json).not.toContain("fixture-refresh");
    }
  });

  it("O12 system audit lines keep no idempotency key and the system actor", async () => {
    const w = await world("wo12", true);
    // The connect callback wrote `wearable_connection.connected` as the system.
    const connected = lines(w.tenantId, "wearable_connection.connected");
    expect(connected).toHaveLength(1);
    expect(connected[0]!.m).toMatchObject({
      tenantId: w.tenantId,
      idempotencyKey: null,
      actor: { role: "system" },
    });
  });
});
