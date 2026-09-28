import { approvedSuggestionValues } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00Z");
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const as = async (c: Awaited<ReturnType<typeof signedIn>>, email: string) => {
  await c.signIn({ email });
  return c;
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : `unknown: ${String(e)}`),
  );
let n = 0;
const key = () => `wear-${++n}`;

const SARA = "sara@elite.academy";
const OMAR = "omar@elite.academy";
const REEM = "reem@elite.academy";
const HESSA = "hessa@elite.academy";

describe("wearables fixtures", () => {
  it("seeds two footballers with ~6 weeks of matched + own-training sessions; one needs reconnecting", async () => {
    const c = await signedIn(REEM);
    const o = await c.footbarIntegration();
    expect(o.connections).toHaveLength(2);
    expect(o.counts).toMatchObject({ connected: 1, needs_reconnect: 1 });
    expect(o.scope).toBe("read_from_trackers");
    expect(o.budget).toMatchObject({ cap: 100, level: "ok" });
    const adam = await c.wearableSessions({ athleteId: "ath_adam" });
    expect(adam.length).toBeGreaterThan(12);
    expect(adam.some((s) => s.match.kind === "event")).toBe(true);
    expect(
      adam.some((s) => s.match.kind === "own_training" && s.matchLabel === "Own training"),
    ).toBe(true);
    const days =
      (Date.parse(adam[0]!.startsAt) - Date.parse(adam[adam.length - 1]!.startsAt)) / 86_400_000;
    expect(days).toBeGreaterThan(35);
    // Ids stay stable across builds.
    const again = await (await signedIn(REEM)).wearableSessions({ athleteId: "ath_adam" });
    expect(again.map((s) => s.id)).toEqual(adam.map((s) => s.id));
  });

  it("matched sessions point at the athlete's own team events", async () => {
    const c = await signedIn(OMAR);
    const rows = await c.wearableSessions({ athleteId: "ath_adam" });
    const matched = rows.find((s) => s.match.kind === "event")!;
    const d = await c.wearableSession(matched.id);
    expect(d.matchedEvent?.teamName).toBe("U10 Boys");
    expect(d.metrics.splits.length).toBeGreaterThan(5);
  });
});

describe("connect / disconnect", () => {
  it("only football athletes can connect (Layla swims)", async () => {
    const c = await signedIn(SARA);
    const layla = await c.footbarStatus("ath_layla");
    expect(layla).toMatchObject({ canConnect: false, status: null });
    expect(layla.blockedReason).toMatch(/Football/);
    expect(
      await code(
        c.connectFootbar({ idempotencyKey: key(), athleteId: "ath_layla", consent: true }),
      ),
    ).toBe("permission_denied");
  });

  it("requires consent, returns a PKCE + state authorize URL, and the state must match", async () => {
    const c = await signedIn(REEM);
    const girl = (await c.footbarIntegration()).connections.find(
      (x) => x.status === "needs_reconnect",
    )!;
    // Reconnect as her guardian: find one via the athlete view is out of scope — use the owner, who can't connect.
    expect(
      await code(
        c.connectFootbar({ idempotencyKey: key(), athleteId: girl.athleteId, consent: true }),
      ),
    ).toBe("permission_denied");

    const sara = await as(c, SARA);
    expect(
      await code(
        sara.connectFootbar({ idempotencyKey: key(), athleteId: "ath_adam", consent: true }),
      ),
    ).toBe("failed_precondition");
    await sara.disconnectFootbar({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      keepImported: true,
    });
    expect((await sara.footbarStatus("ath_adam")).status).toBe("revoked");
    expect(
      await code(
        sara.connectFootbar({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          consent: false as unknown as true,
        }),
      ),
    ).toBe("invalid_argument");
    const start = await sara.connectFootbar({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      consent: true,
    });
    const u = new URL(start.authorizeUrl);
    expect(u.origin + u.pathname).toBe("https://api.footbar.com/oauth/authorize/");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("state")).toBe(start.state);
    expect(u.searchParams.get("scope")).toBe("read_from_trackers");
    expect(start.sandbox).toBe(true);
    expect(
      await code(
        sara.confirmFootbarConnect({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          state: "forged",
        }),
      ),
    ).toBe("invalid_argument");
    const v = await sara.confirmFootbarConnect({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      state: start.state,
    });
    expect(v).toMatchObject({
      status: "connected",
      consent: { granted: true, byName: "Sara Al Mansoori" },
    });
  });

  it("disconnect without keeping stats deletes the imported sessions", async () => {
    const c = await signedIn(SARA);
    expect((await c.wearableSessions({ athleteId: "ath_adam" })).length).toBeGreaterThan(0);
    const v = await c.disconnectFootbar({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      keepImported: false,
    });
    expect(v).toMatchObject({ status: "revoked", sessionCount: 0, consent: { granted: false } });
  });

  it("front desk can't disconnect; strangers get not_found", async () => {
    const c = await signedIn(HESSA);
    expect(
      await code(
        c.disconnectFootbar({ idempotencyKey: key(), athleteId: "ath_adam", keepImported: true }),
      ),
    ).toBe("permission_denied");
    const lina = await as(c, "lina@elite.academy");
    expect(await code(lina.footbarStatus("ath_adam"))).toBe("not_found");
  });
});

describe("team load", () => {
  it("coaches see weekly load for their team; families can't", async () => {
    const c = await signedIn(OMAR);
    const r = await c.teamLoad({ teamId: "tea_u10", weeks: 6 });
    expect(r.weeks).toBe(6);
    expect(r.weekStarts).toHaveLength(6);
    expect(r.connectedCount).toBe(1);
    const adam = r.rows.find((x) => x.athleteId === "ath_adam")!;
    expect(adam.distanceM).toBeGreaterThan(0);
    expect(adam.weekly.reduce((s, w) => s + w.sessions, 0)).toBe(adam.sessions);
    const sara = await as(c, SARA);
    expect(await code(sara.teamLoad({ teamId: "tea_u10" }))).toBe("permission_denied");
  });

  it("event load lists the whole roster with each player's session for that event", async () => {
    const c = await signedIn(OMAR);
    const matched = (await c.wearableSessions({ athleteId: "ath_adam" })).find(
      (s) => s.match.kind === "event",
    )!;
    const eventId = matched.match.kind === "event" ? matched.match.eventId : "";
    const load = await c.eventLoad(eventId as `evt_${string}`);
    const me = load.rows.find((r) => r.athleteId === "ath_adam")!;
    expect(me.session?.id).toBe(matched.id);
    expect(load.rows.length).toBeGreaterThan(5);
  });
});

describe("suggestions", () => {
  it("approval pre-fills the assessment; only the coach's save changes the PlayerCard", async () => {
    const c = await signedIn(OMAR);
    const before = (await c.athlete("ath_adam")).enrollments[0]!.attributes;
    const list = await c.attributeSuggestions({ status: "pending", athleteId: "ath_adam" });
    expect(list.length).toBeGreaterThan(0);
    const s = list[0]!;
    expect(before[s.attribute]).toBe(s.from); // still the assessed value
    expect(s.canDecide).toBe(true);
    const done = await c.decideSuggestion({
      idempotencyKey: key(),
      suggestionId: s.id,
      decision: "approve",
    });
    expect(done.status).toBe("approved");
    const en = (await c.athlete("ath_adam")).enrollments[0]!;
    expect(en.attributes[s.attribute]).toBe(s.from); // approval never writes the rating
    const approved = await c.attributeSuggestions({ status: "approved", athleteId: "ath_adam" });
    const prefill = approvedSuggestionValues(approved, en);
    expect(prefill[s.attribute]).toBe(s.to);
    await c.updateAttributes({ idempotencyKey: key(), enrollmentId: en.id, values: prefill });
    const saved = (await c.athlete("ath_adam")).enrollments[0]!;
    expect(saved.attributes[s.attribute]).toBe(s.to);
    expect(approvedSuggestionValues(approved, saved)).toEqual({}); // consumed by the save
    expect(
      await code(
        c.decideSuggestion({ idempotencyKey: key(), suggestionId: s.id, decision: "reject" }),
      ),
    ).toBe("failed_precondition");
  });

  it("families never see drafts; console staff see but can't decide", async () => {
    const c = await signedIn(SARA);
    expect(await c.attributeSuggestions()).toEqual([]);
    const reem = await as(c, REEM);
    const pending = await reem.attributeSuggestions({ status: "pending" });
    expect(pending.length).toBeGreaterThan(0);
    expect(pending.every((p) => !p.canDecide)).toBe(true);
    expect(
      await code(
        reem.decideSuggestion({
          idempotencyKey: key(),
          suggestionId: pending[0]!.id,
          decision: "approve",
        }),
      ),
    ).toBe("permission_denied");
  });
});

describe("EPTS", () => {
  it("needs a cost confirmation, answers preparing (503) then ready (200), and keeps aggregates only", async () => {
    const c = await signedIn(OMAR);
    const rows = await c.wearableSessions({ athleteId: "ath_adam" });
    const match = rows.find((s) => s.activity === "match" && s.eptsStatus === "none")!;
    const training = rows.find((s) => s.activity !== "match")!;
    expect(await code(c.quoteEpts(training.id))).toBe("failed_precondition");
    expect(
      await code(
        c.fetchEpts({
          idempotencyKey: key(),
          wearableSessionId: match.id,
          confirmationToken: "nope",
        }),
      ),
    ).toBe("failed_precondition");
    const quote = await c.quoteEpts(match.id);
    expect(quote.price).toEqual({ amountMinor: 5, currency: "EUR" });
    const first = await c.fetchEpts({
      idempotencyKey: key(),
      wearableSessionId: match.id,
      confirmationToken: quote.confirmationToken,
    });
    expect(first).toMatchObject({ status: "preparing", retryAfterS: 3, summary: null });
    const ready = await c.eptsTimeline(match.id);
    expect(ready?.status).toBe("ready");
    expect(ready?.summary?.speedBands).toHaveLength(5);
    expect(ready?.summary?.phases.map((p) => p.phase)).toEqual(["beg", "ht", "pp", "end"]);
    // The confirmation is single-use.
    expect(
      await code(
        c.fetchEpts({
          idempotencyKey: key(),
          wearableSessionId: match.id,
          confirmationToken: quote.confirmationToken,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("families can't trigger paid fetches", async () => {
    const c = await signedIn(SARA);
    const match = (await c.wearableSessions({ athleteId: "ath_adam" })).find(
      (s) => s.activity === "match",
    )!;
    const d = await c.wearableSession(match.id);
    expect(d.canFetchEpts).toBe(false);
    expect(await code(c.quoteEpts(match.id))).toBe("permission_denied");
  });
});
