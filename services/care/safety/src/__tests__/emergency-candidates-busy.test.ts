import { beforeAll, describe, expect, it } from "vitest";
import { safety, scheduling } from "~encore/clients";

import { copySessions, soonSession } from "../../../../academy/scheduling/src/__tests__/test-world";
import { authAs, grant } from "../../../../lib/testing";
import { careWorld, type CareWorld } from "./test-world";

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("emergencybusy");
});

describe("emergency candidates in a busy academy", () => {
  it("offers a scoped sender's session after 320 unrelated sessions, including tomorrow", async () => {
    const mine = await soonSession(w, 24 * 60 + 90);
    const unrelated = await soonSession(w, 60, { teamId: w.u12.id });
    const start = new Date(
      (await scheduling.sessionInfo({ eventId: mine }, { authData: w.owner })).event.startsAt,
    );
    await copySessions(w, unrelated, 320, new Date(Date.now() + 60_000), start);
    const outsideWindow = await soonSession(w, 3 * 24 * 60);
    const sender = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", w.u10.path)],
    });

    const scoped = await safety.emergencyCandidates({ authData: sender });
    expect(scoped.candidates.map((c) => c.session.id)).toEqual([mine]);

    const owner = await safety.emergencyCandidates({ authData: w.owner });
    expect(owner.candidates).toHaveLength(322);
    expect(owner.candidates.map((c) => c.session.id)).toContain(mine);
    expect(owner.candidates.map((c) => c.session.id)).not.toContain(outsideWindow);
  });
});
