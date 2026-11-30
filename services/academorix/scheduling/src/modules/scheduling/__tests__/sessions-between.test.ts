import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { EntityManager } from "@mikro-orm/core";
import { describe, expect, it, vi } from "vitest";
import { scheduling } from "~encore/clients";

import { EventRow } from "../../../database/entities/entities";
import { SESSIONS_BETWEEN_CEILING } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { copySessions, opsWorld, soonSession } from "../../../__tests__/test-world";

describe("sessionsBetween pagination", () => {
  it("keeps every session when equal start times cross a page boundary", async () => {
    const w = await opsWorld("sessionpages");
    const template = await soonSession(w, 60);
    const info = await scheduling.sessionInfo({ eventId: template }, { authData: w.owner });
    const start = new Date(info.event.startsAt);
    const end = new Date(info.event.endsAt);
    await copySessions(w, template, 620, start, end);
    await withTenant(await getOrm(), w.owner, (em) =>
      em.nativeUpdate(EventRow, { teamId: w.u10.id as never }, { startsAt: start, endsAt: end }),
    );
    const query = { from: start.toISOString(), to: end.toISOString(), mine: true };
    const result = await scheduling.sessionsBetween(query, { authData: w.owner });
    expect(result.sessions).toHaveLength(621);
    const ids = result.sessions.map((s) => s.event.id);
    expect(new Set(ids).size).toBe(621);
    expect(ids).toContain(template);
    expect(ids).toEqual([...ids].sort());
    const foreign = await opsWorld("sessionpagesforeign");
    expect((await scheduling.sessionsBetween(query, { authData: foreign.owner })).sessions).toEqual(
      [],
    );
    expect(
      (await scheduling.sessionsBetween({ ...query, teamIds: [] }, { authData: w.owner })).sessions,
    ).toEqual([]);
  });
});

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string; message?: string }) => ({ code: e.code, message: e.message }),
  );

describe("sessionsBetween cursor", () => {
  it("keeps every session when start times differ by microseconds across a page boundary", async () => {
    const w = await opsWorld("sessionmicros");
    const template = await soonSession(w, 60);
    const info = await scheduling.sessionInfo({ eventId: template }, { authData: w.owner });
    const start = new Date(info.event.startsAt);
    const end = new Date(info.event.endsAt);
    await copySessions(w, template, 620, start, end);
    // A writer with sub-millisecond times (SQL `now()`, say): all 621 inside one millisecond.
    await withTenant(await getOrm(), w.owner, (em) =>
      em.execute(
        `UPDATE events e
            SET starts_at = ?::timestamptz + n.rn * interval '1 microsecond', ends_at = ?::timestamptz
           FROM (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM events WHERE team_id = ?) n
          WHERE e.id = n.id`,
        [start.toISOString(), end.toISOString(), fromPublicId("team", w.u10.id)],
      ),
    );
    const query = { from: start.toISOString(), to: end.toISOString(), mine: true };
    const ids = (await scheduling.sessionsBetween(query, { authData: w.owner })).sessions.map(
      (s) => s.event.id,
    );
    expect(ids).toHaveLength(621);
    expect(new Set(ids).size).toBe(621);
    expect(ids).toEqual([...ids].sort());
  });
});

describe("sessionsBetween ceiling", () => {
  it(`reads up to ${SESSIONS_BETWEEN_CEILING} sessions; one more is an error, never a short list`, async () => {
    const w = await opsWorld("sessionceiling");
    const template = await soonSession(w, 60);
    const info = await scheduling.sessionInfo({ eventId: template }, { authData: w.owner });
    const start = new Date(info.event.startsAt);
    const end = new Date(info.event.endsAt);
    await copySessions(w, template, SESSIONS_BETWEEN_CEILING - 1, start, end);
    const query = { from: start.toISOString(), to: end.toISOString() };
    const all = await scheduling.sessionsBetween(query, { authData: w.owner });
    expect(all.sessions).toHaveLength(SESSIONS_BETWEEN_CEILING);

    // A preview asks for the first few, earliest first, and is not limited by the ceiling.
    await copySessions(w, template, 1, new Date(end.getTime() - 1), end);
    const head = await scheduling.sessionsBetween({ ...query, first: 8 }, { authData: w.owner });
    expect(head.sessions.map((s) => s.event.id)).toEqual(
      all.sessions.slice(0, 8).map((s) => s.event.id),
    );

    const over = await failure(scheduling.sessionsBetween(query, { authData: w.owner }));
    expect(over).toEqual({
      code: "resource_exhausted",
      message: `More than ${SESSIONS_BETWEEN_CEILING.toLocaleString("en")} sessions fall in this window. Ask for a shorter window or fewer teams.`,
    });
  });

  it("a preview of scheduled sessions skips cancelled ones and asks for 1 to 300", async () => {
    const w = await opsWorld("sessionpreview");
    const cancelled = await soonSession(w, 60);
    const kept = await soonSession(w, 180);
    await withTenant(await getOrm(), w.owner, (em) =>
      em.nativeUpdate(EventRow, { id: cancelled as never }, { status: "cancelled" }),
    );
    const query = {
      from: new Date().toISOString(),
      to: new Date(Date.now() + 6 * 3_600_000).toISOString(),
    };
    const preview = await scheduling.sessionsBetween(
      { ...query, first: 1, scheduledOnly: true },
      { authData: w.owner },
    );
    expect(preview.sessions.map((s) => s.event.id)).toEqual([kept]);
    for (const first of [0, 301])
      expect(
        (await failure(scheduling.sessionsBetween({ ...query, first }, { authData: w.owner })))
          ?.code,
      ).toBe("invalid_argument");
  });
});

describe("sessionsInfo", () => {
  it("reads up to 300 sessions by id in the order asked; unknown and other academies' ids are left out", async () => {
    const w = await opsWorld("sessionsinfo");
    const a = await soonSession(w, 60);
    const b = await soonSession(w, 120, { teamId: w.u12.id });
    const foreign = await opsWorld("sessionsinfoforeign");
    const theirs = await soonSession(foreign, 60);
    const r = await scheduling.sessionsInfo(
      { eventIds: [b, newPublicId("event"), theirs, a, b] },
      { authData: w.owner },
    );
    expect(r.sessions.map((s) => s.event.id)).toEqual([b, a]);
    expect(r.sessions[0]).toEqual(
      await scheduling.sessionInfo({ eventId: b }, { authData: w.owner }),
    );
    const many = Array.from({ length: 301 }, () => newPublicId("event"));
    expect(
      (await failure(scheduling.sessionsInfo({ eventIds: many }, { authData: w.owner })))?.code,
    ).toBe("invalid_argument");
  });
});

describe("sessionsBetween cursor after a deletion", () => {
  it("a page's last session deleted before the next page is read doesn't end the read early", async () => {
    const w = await opsWorld("sessiondeleted");
    const template = await soonSession(w, 60);
    const info = await scheduling.sessionInfo({ eventId: template }, { authData: w.owner });
    const start = new Date(info.event.startsAt);
    const end = new Date(info.event.endsAt);
    await copySessions(w, template, 619, start, end);
    const orm = await getOrm();
    const find = EntityManager.prototype.find;
    let deleted = "";
    const spy = vi.spyOn(EntityManager.prototype, "find").mockImplementation(async function (
      this: EntityManager,
      ...args: Parameters<EntityManager["find"]>
    ) {
      const rows = (await find.apply(this, args)) as { id: string }[];
      // The first page of the read: hard-delete its last row (another connection) before the next.
      if (!deleted && args[0] === EventRow && (args[2] as { limit?: number })?.limit === 300) {
        deleted = rows[rows.length - 1]!.id;
        await withTenant(orm, w.owner, (em) => em.nativeDelete(EventRow, { id: deleted as never }));
      }
      return rows as never;
    } as never);
    try {
      const query = { from: start.toISOString(), to: end.toISOString() };
      const ids = (await scheduling.sessionsBetween(query, { authData: w.owner })).sessions.map(
        (s) => s.event.id,
      );
      expect(deleted).not.toBe("");
      // 620 sessions, the deleted one listed on the first page already: nothing after it is lost.
      expect(ids).toHaveLength(620);
      expect(new Set(ids).size).toBe(620);
    } finally {
      spy.mockRestore();
    }
  });
});
