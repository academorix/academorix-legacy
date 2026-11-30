import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";

/*
 * The demo menu's "Connection lost" (boards CcStates and CcWallLaptop): the wall says its
 * live figures are the last ones and from when. Off until switched on; "Reset demo data" clears it.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
let n = 0;
const key = () => `connection-test-${(n += 1)}`;

describe.each(AUTHORITIES)("connection lost (%s)", (authorityId) => {
  async function make() {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
    const [official] = await api.demo!.listDemoOfficials();
    await api.demo!.signInAs({ officialId: official!.id, idempotencyKey: key() });
    return api;
  }

  it("is live until the demo shows the lost connection", async () => {
    const api = await make();
    expect((await api.getWall()).connection).toBe("live");
  });

  it("answers the wall as stale, from the last tick before the loss", async () => {
    const api = await make();
    const live = await api.getWall();
    await api.demo!.setDemoShow({ show: "connectionLost", on: true, idempotencyKey: key() });
    const lost = await api.getWall();
    expect(lost.connection).toBe("stale");
    expect(lost.asOf.at.slice(11, 16)).toBe("16:35");
    expect(lost.asOf.at < live.asOf.at).toBe(true);
    // Only the connection changed: the figures are the same ones.
    expect(lost.live).toEqual(live.live);
  });

  it("is switched off again by the show and by the reset", async () => {
    const api = await make();
    await api.demo!.setDemoShow({ show: "connectionLost", on: true, idempotencyKey: key() });
    await api.demo!.setDemoShow({ show: "connectionLost", on: false, idempotencyKey: key() });
    expect((await api.getWall()).connection).toBe("live");
    await api.demo!.setDemoShow({ show: "connectionLost", on: true, idempotencyKey: key() });
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    expect((await api.demo!.getDemoShows()).connectionLost).toBe(false);
  });
});
