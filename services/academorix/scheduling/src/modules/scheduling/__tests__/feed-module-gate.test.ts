import type { ModuleKey } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, scheduling } from "~encore/clients";

import {
  gateTestOperator,
  globalModuleOverride,
  idem,
} from "../../../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { limitedFeedIcs, renderFeedIcs } from "../actions/feeds.action";
import { gate } from "../functions/gate.function";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * The public calendar feed and the `schedule` gate (ACA-2630, verifier D2; CTO ruling 30 Nov, 22d
 * round 3). Nobody is signed in, so once the token resolves the feed to its academy, that academy
 * answers the gate. `schedule` is core and the server gate never refuses a core module: with a
 * stored OFF for every academy, or with config unreadable, a valid link still serves its sessions.
 */

const scheduleGate = (tenantId: string) => gate.requireModuleForAcademy("schedule", tenantId);

/** The endpoint's own path: the rate limits, then the gated render. */
const fetchFeed = (feedId: string, file: string) =>
  limitedFeedIcs(feedId, file, "203.0.113.7", (id, name) => renderFeedIcs(id, name, scheduleGate));

/** Switches `key` for every academy as an operator would, then drops the cached answers. */
async function setEveryAcademy(key: ModuleKey, value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride(key, value), { authData: gateTestOperator });
  gate.reset();
}

describe("calendar feed: the schedule gate", () => {
  let w: OpsWorld;
  let feedId = "";
  let file = "";

  beforeAll(async () => {
    w = await opsWorld("feedgate");
    await oneOff(w, 2, "17:00");
    const as = { authData: w.guardian };
    const option = (await scheduling.calendarFeeds(as)).options.find(
      (o) => o.owner.kind === "family",
    );
    if (!option) throw new Error("the guardian has no family feed to subscribe to");
    const created = await scheduling.createCalendarFeed(
      { idempotencyKey: idem(), owner: option.owner },
      as,
    );
    feedId = created.feed.id;
    file = created.url.split("/").at(-1) ?? "";
  });

  afterAll(async () => {
    await setEveryAcademy("schedule", null);
  });

  it("serves the sessions while schedule is on", async () => {
    expect(await fetchFeed(feedId, file)).toContain("BEGIN:VCALENDAR");
  });

  it("asks the gate for the feed's own academy, and only once the token matches", async () => {
    const asked: string[] = [];
    const record = async (tenantId: string) => {
      asked.push(tenantId);
    };
    expect(await renderFeedIcs(feedId, "wrong.ics", record)).toBeNull();
    expect(asked).toEqual([]);
    expect(await renderFeedIcs(feedId, file, record)).toContain("BEGIN:VCALENDAR");
    expect(asked).toEqual([w.tenantId]);
  });

  it("with a stored OFF for every academy: never refused, it still serves", async () => {
    await setEveryAcademy("schedule", false);
    try {
      await expect(scheduleGate(w.tenantId)).resolves.toBeUndefined();
      expect(await fetchFeed(feedId, file)).toContain("BEGIN:VCALENDAR");
    } finally {
      await setEveryAcademy("schedule", null);
    }
  });

  it("with config unreadable: never refused, it still serves", async () => {
    flagStoreUnreachableForTest(true);
    gate.reset();
    try {
      await expect(scheduleGate(w.tenantId)).resolves.toBeUndefined();
      expect(await fetchFeed(feedId, file)).toContain("BEGIN:VCALENDAR");
    } finally {
      flagStoreUnreachableForTest(false);
      gate.reset();
    }
  });
});
