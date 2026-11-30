import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendar_sync } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { disconnectCore, handleCalendarCallback, onStaffChanged } from "../actions/api.action";
import { setCalendarFetchForTests } from "../services/config.service";
import {
  accessToken,
  ReconnectRequired,
  runSync,
  type BusyFeed,
  type BusySink,
} from "../services/core.service";
import {
  BusyItemRow,
  CalendarConnectionRow,
  PushedEventRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  fixtureJson,
  GOOGLE_GONE,
  GRAPH_BUSY,
  INVALID_GRANT,
  recordedProviders,
  type Recorded,
} from "../../../__tests__/test-recordings";
import {
  acceptGoogleNotification,
  acceptMicrosoftNotification,
  pushSession,
  renewChannels,
  type SessionFacts,
} from "../actions/workers.action";

/*
 * calendar-sync with recorded Google / Graph payloads: no network, fake tokens, no secrets.
 */

let rec: Recorded;
let tenantId: string;
let coach: AuthData;
let staffId: string;
const fed: BusyFeed[] = [];
const sink: BusySink = async (_t, f) => {
  fed.push(f);
};

async function conn(provider: string) {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, (em) =>
    em.findOneOrFail(CalendarConnectionRow, { userId: coach.userID as never, provider }),
  );
}

async function connect(provider: "google" | "microsoft") {
  const r = await calendar_sync.connectCalendar(
    { idempotencyKey: idem(), provider },
    { authData: coach },
  );
  return {
    r,
    out: await handleCalendarCallback(provider, { code: "fixture-code", state: r.state }, sink),
  };
}

beforeAll(async () => {
  rec = recordedProviders();
  setCalendarFetchForTests(rec.fetch);
  tenantId = newPublicId("tenant");
  const root = testSlug("cal");
  coach = authAs({
    tenantID: tenantId,
    grants: [grant("coach", `${root}.u10`)],
    name: "Carl Coach",
  });
  staffId = newPublicId("staff");
  await onStaffChanged({
    version: 1,
    dedupeKey: idem(),
    tenantId,
    kind: "saved",
    revision: 1,
    staff: {
      staffId,
      userId: coach.userID,
      name: "Carl Coach",
      title: "Coach",
      email: null,
      office: false,
      teamIds: [],
      status: "active",
    },
    occurredAt: new Date().toISOString(),
  });
});
afterAll(() => setCalendarFetchForTests(null));

describe("Google", () => {
  it("connect hands out a PKCE (S256) offline authorize URL", async () => {
    const r = await calendar_sync.connectCalendar(
      { idempotencyKey: idem(), provider: "google" },
      { authData: coach },
    );
    const u = new URL(r.authorizeUrl);
    expect(u.hostname).toBe("accounts.google.com");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("state")).toBe(r.state);
    expect(
      await code(
        calendar_sync.connectCalendar(
          { idempotencyKey: idem(), provider: "yahoo" },
          { authData: coach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("the callback seals tokens, syncs free/busy (no titles) and opens a push channel", async () => {
    fed.length = 0;
    const { r, out } = await connect("google");
    expect(out.outcome).toBe("connected");
    expect(out.location).toContain("academorix://integrations/calendar/connected?provider=google");
    expect(
      (await handleCalendarCallback("google", { code: "again", state: r.state }, sink)).outcome,
    ).toBe("invalid");
    const c = await conn("google");
    expect(c.status).toBe("connected");
    expect(c.tokenBlob).not.toContain("fixture-google");
    expect(c.syncToken).toBe("fixture-sync-1");
    expect(c.channelId).toMatch(/^ch_/);
    const exchange = rec.calls.find((x) =>
      x.url.startsWith("https://oauth2.googleapis.com/token"),
    )!;
    expect(exchange.body).toContain("code_verifier=");
    const list = rec.calls.find((x) => x.url.includes("/calendars/primary/events?"))!;
    expect(new URL(list.url).searchParams.get("fields")).not.toContain("summary");
    expect(fed).toHaveLength(1);
    expect(fed[0]!.staffId).toBe(staffId);
    expect(fed[0]!.blocks).toHaveLength(2); // the busy event + the all-day; the transparent one is free
    expect(JSON.stringify(fed)).not.toMatch(/Dentist|Family trip|Reminder/);
    const orm = await getOrm();
    const raw = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute("SELECT * FROM busy_items"),
    );
    expect(JSON.stringify(raw)).not.toMatch(/Dentist|g-busy-1/);
  });

  it("returns to the caller's allow-listed target — the console page — never a caller URL", async () => {
    const r = await calendar_sync.connectCalendar(
      { idempotencyKey: idem(), provider: "google", returnTo: "console" },
      { authData: coach },
    );
    const out = await handleCalendarCallback(
      "google",
      { error: "access_denied", state: r.state },
      sink,
    );
    expect(out.outcome).toBe("failed");
    const back = new URL(out.location!);
    expect(back.protocol).toMatch(/^https?:$/);
    expect(back.pathname).toBe("/settings/calendar");
    expect(back.searchParams.get("provider")).toBe("google");
    expect(back.searchParams.get("error")).toBe("access_denied");
    for (const returnTo of ["https://evil.example/steal", "//evil.example", "Console"])
      expect(
        await code(
          calendar_sync.connectCalendar(
            { idempotencyKey: idem(), provider: "google", returnTo },
            { authData: coach },
          ),
        ),
      ).toBe("invalid_argument");
  });

  it("incremental sync applies deletions with the stored sync token", async () => {
    fed.length = 0;
    const r = await runSync(tenantId, (await conn("google")).id, sink);
    expect(r?.changed).toBe(1);
    expect(fed[0]!.blocks).toHaveLength(1);
    expect((await conn("google")).syncToken).toBe("fixture-sync-2");
  });

  it("a 410 (sync token gone) falls back to a full window", async () => {
    rec.once.push({ match: "syncToken=", respond: () => fixtureJson(GOOGLE_GONE, 410) });
    fed.length = 0;
    await runSync(tenantId, (await conn("google")).id, sink);
    expect(fed[0]!.blocks).toHaveLength(2);
  });

  it("push notifications need the channel token", async () => {
    const c = await conn("google");
    expect(
      await acceptGoogleNotification({
        channelId: c.channelId!,
        channelToken: "guess",
        resourceState: "exists",
      }),
    ).toBe("ignored");
    expect(await acceptGoogleNotification({})).toBe("ignored");
  });

  it("writes our sessions into the coach's calendar, updates and removes them", async () => {
    const eventId = newPublicId("event");
    let facts: SessionFacts = {
      title: "U10 training",
      startsAt: "2030-01-04T15:00:00.000Z",
      endsAt: "2030-01-04T16:30:00.000Z",
      venue: "Pitch 1",
      status: "scheduled",
      coachStaffIds: [staffId],
    };
    const lookup = async () => facts;
    expect(await pushSession({ tenantId, eventId, kind: "created" }, lookup)).toEqual({
      written: 1,
      removed: 0,
    });
    facts = { ...facts, startsAt: "2030-01-04T16:00:00.000Z", endsAt: "2030-01-04T17:30:00.000Z" };
    await pushSession({ tenantId, eventId, kind: "moved" }, lookup);
    expect(rec.calls.some((x) => x.method === "PATCH" && x.url.includes("fixture-gevent-1"))).toBe(
      true,
    );
    expect(await pushSession({ tenantId, eventId, kind: "cancelled" }, lookup)).toEqual({
      written: 0,
      removed: 1,
    });
    const orm = await getOrm();
    expect(
      await withTenant(orm, { tenantID: tenantId }, (em) => em.count(PushedEventRow, {})),
    ).toBe(0);
  });
});

describe("Microsoft Graph", () => {
  it("connects, reads the delta (busy only) and subscribes", async () => {
    fed.length = 0;
    const { out } = await connect("microsoft");
    expect(out.outcome).toBe("connected");
    const c = await conn("microsoft");
    expect(c.syncToken).toContain("deltatoken=fixture-delta-1");
    expect(c.channelId).toBe("fixture-subscription-1");
    expect(fed[0]!.blocks).toEqual([GRAPH_BUSY]);
    expect(JSON.stringify(fed)).not.toMatch(/Parent meeting|Lunch/);
    expect(
      await acceptMicrosoftNotification(
        JSON.stringify({
          value: [{ subscriptionId: "fixture-subscription-1", clientState: "wrong" }],
        }),
      ),
    ).toBe(0);
  });

  it("the renewal cron renews channels close to expiry", async () => {
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.execute("UPDATE calendar_channels SET expires_at = now() + interval '1 hour'"),
    );
    const r = await renewChannels();
    expect(r.failed).toBe(0);
    expect(r.renewed).toBeGreaterThanOrEqual(2);
    expect(
      rec.calls.some(
        (x) => x.method === "PATCH" && x.url.includes("/subscriptions/fixture-subscription-1"),
      ),
    ).toBe(true);
  });
});

describe("tokens", () => {
  it("invalid_grant on refresh → needs_reconnect, tokens purged", async () => {
    const c = await conn("microsoft");
    const orm = await getOrm();
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.nativeUpdate(
        CalendarConnectionRow,
        { id: c.id as never },
        { tokenExpiresAt: new Date(0) },
      ),
    );
    // Expire the sealed copy too: rewrite it through the same sealing path.
    const { sealTokens } = await import("../services/core.service");
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.nativeUpdate(
        CalendarConnectionRow,
        { id: c.id as never },
        sealTokens(c.id, {
          accessToken: "fixture-old",
          refreshToken: "fixture-old-refresh",
          expiresAt: 0,
        }),
      ),
    );
    rec.once.push({
      match: "login.microsoftonline.com",
      respond: () => fixtureJson(INVALID_GRANT, 400),
    });
    await expect(accessToken(tenantId, c.id)).rejects.toBeInstanceOf(ReconnectRequired);
    const after = await conn("microsoft");
    expect(after.status).toBe("needs_reconnect");
    expect(after.tokenBlob).toBeNull();
  });

  it("disconnect purges tokens + busy times and withdraws them from scheduling", async () => {
    fed.length = 0;
    const w = await disconnectCore(tenantId, coach.userID, "google", sink, async () => {});
    expect(w.status).toBe("revoked");
    expect(fed[0]!.blocks).toEqual([]);
    const c = await conn("google");
    expect(c.tokenBlob).toBeNull();
    const orm = await getOrm();
    expect(
      await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.count(BusyItemRow, { connectionId: c.id as never }),
      ),
    ).toBe(0);
  });
});

async function code(p: Promise<unknown>) {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
}
