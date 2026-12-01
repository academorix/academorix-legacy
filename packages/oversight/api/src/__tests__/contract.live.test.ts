import { describe, expect, it } from "vitest";

import { AUTHORITIES, failure, key, makeAuth } from "../testing/auth-test-kit";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

/*
 * LIVE DATA (apps/academorix/help/src/internal/specs/oversight-api.md, SESSION): per-surface freshness and a change feed cut to
 * the caller's sections, for polling now and a stream later.
 */

type T = ReturnType<typeof makeAuth>;

/** A unlicensed-operator log: one more serious alert, made by the call centre. */
async function logAlert(t: T) {
  await t.signInAs("call_centre");
  await t.api.logUnlicensedOperator({
    description: "A group trains by the harbour on weekends under the name Harbour Hawks.",
    idempotencyKey: key(),
  });
}

describe.each(AUTHORITIES)("live data (%s)", (authorityId) => {
  it("is in the session domain, as two reads", () => {
    for (const m of ["getLiveStatus", "listChanges"] as const) {
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("session");
      expect(OVERSIGHT_WRITES).not.toContain(m);
    }
  });

  it("says per surface when the figures are from, when they go stale and that they are live", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const status = await t.api.getLiveStatus();
    expect(status.serverNow).toBe(new Date(t.clock.now).toISOString());
    expect(status.retryAfterSeconds).toBeGreaterThan(0);
    const surfaces = status.surfaces.map((s) => s.surface);
    expect(surfaces).toEqual(expect.arrayContaining(["rail_counts", "alerts", "requests", "wall"]));
    for (const s of status.surfaces) {
      expect(s).toMatchObject({ connection: "live", asOf: status.serverNow });
      expect(s.staleAfterSeconds).toBeGreaterThan(0);
    }
    // The call centre is offered only the surfaces of its own sections.
    await t.signInAs("call_centre");
    const mine = (await t.api.getLiveStatus()).surfaces.map((s) => s.surface);
    expect(mine).toContain("calls");
    expect(mine).not.toContain("cases");
  });

  it("shows the demo's lost connection: the wall offline, the rest delayed", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoShow({ show: "connectionLost", on: true, idempotencyKey: key() });
    const status = await t.api.getLiveStatus();
    expect(status.surfaces.find((s) => s.surface === "wall")!.connection).toBe("offline");
    for (const s of status.surfaces.filter((x) => x.surface !== "wall")) {
      expect(s.connection).toBe("delayed");
      expect(Date.parse(s.asOf)).toBeLessThan(t.clock.now - s.staleAfterSeconds * 1000);
    }
  });

  it("starts the feed now, then answers what changed since the cursor it gave", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const head = await t.api.listChanges();
    expect(head).toMatchObject({ changes: [], hasMore: false, reset: false });
    expect(head.cursor).toMatch(/^ch1\.\d+$/);
    expect(await t.api.listChanges({ sinceCursor: head.cursor })).toMatchObject({ changes: [] });

    await logAlert(t);
    await t.signInAs("head_of_licensing");
    const feed = await t.api.listChanges({ sinceCursor: head.cursor });
    expect(feed.changes.map((c) => c.kind)).toEqual(["alert.created"]);
    expect(feed.changes[0]!.refresh).toEqual(expect.arrayContaining(["alerts", "session"]));
    expect(feed.changes[0]!.at).toBe(new Date(t.clock.now).toISOString());
    expect(feed.cursor).not.toBe(head.cursor);
    // The change carries no record: only kinds, roots and a counter.
    expect(Object.keys(feed.changes[0]!).sort()).toEqual(["at", "cursor", "kind", "refresh"]);
    // Asked again from the new cursor: nothing is new.
    expect((await t.api.listChanges({ sinceCursor: feed.cursor })).changes).toEqual([]);

    // Acknowledging an alert moves the rail's counter.
    const alerts = await t.api.listAlerts({ limit: 5 });
    const open = alerts.items
      .filter((a) => a.acknowledged === null && a.dismissed === null && a.can.acknowledge)
      .slice(0, 1);
    for (const alert of open) {
      await t.api.acknowledgeAlert({ alertId: alert.id, idempotencyKey: key() });
      const next = await t.api.listChanges({ sinceCursor: feed.cursor });
      expect(next.changes).toEqual([
        expect.objectContaining({ kind: "count.changed", counter: "alerts" }),
      ]);
    }
  });

  it("cuts the feed to the caller's sections", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const head = await t.api.listChanges();
    await logAlert(t);
    // A role with no alerts section never hears of an alert; one with it does.
    let without: string | null = null;
    for (const o of await t.api.demo!.listDemoOfficials()) {
      await t.signInAs(o.role);
      if (!(await t.api.getSession()).can.sections.includes("alerts")) {
        without = o.role;
        break;
      }
    }
    expect(without, "a sample role without the alerts section").not.toBeNull();
    await t.signInAs(without!);
    expect((await t.api.listChanges({ sinceCursor: head.cursor })).changes).toEqual([]);
    await t.signInAs("head_of_licensing");
    expect(
      (await t.api.listChanges({ sinceCursor: head.cursor })).changes.map((c) => c.kind),
    ).toEqual(["alert.created"]);
  });

  it("pages a long feed with hasMore, and answers reset for a cursor from before a reset or not ours", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("call_centre");
    const head = await t.api.listChanges();
    for (let n = 0; n < 3; n += 1)
      await t.api.logSafetyCall({ handling: "self", idempotencyKey: key() });
    await t.signInAs("head_of_licensing");
    const one = await t.api.listChanges({ sinceCursor: head.cursor, limit: 1 });
    expect(one.changes).toHaveLength(1);
    expect(one.hasMore).toBe(true);
    expect(one.retryAfterSeconds).toBe(0);
    const rest = await t.api.listChanges({ sinceCursor: one.cursor, limit: 10 });
    expect(rest.changes).toHaveLength(2);
    expect(rest.hasMore).toBe(false);
    const bad = await failure(() => t.api.listChanges({ sinceCursor: "nonsense" }));
    expect(isApiError(bad, "invalid_argument")).toBe(true);
    expect(
      isApiError(await failure(() => t.api.listChanges({ limit: 0 })), "invalid_argument"),
    ).toBe(true);
    // A cursor ahead of the feed (the demo was reset) asks the screen to read everything again.
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    await t.signInAs("head_of_licensing");
    expect(await t.api.listChanges({ sinceCursor: rest.cursor })).toMatchObject({
      reset: true,
      changes: [],
    });
  });

  it("needs a session", async () => {
    const t = makeAuth(authorityId);
    expect(isApiError(await failure(() => t.api.getLiveStatus()), "unauthenticated")).toBe(true);
    expect(isApiError(await failure(() => t.api.listChanges()), "unauthenticated")).toBe(true);
  });
});
