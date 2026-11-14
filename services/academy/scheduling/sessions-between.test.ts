import { withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { EventRow } from "./entities";
import { getOrm } from "./orm";
import { copySessions, opsWorld, soonSession } from "./test-world";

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
