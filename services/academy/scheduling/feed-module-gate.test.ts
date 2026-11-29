import type { ModuleKey } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, scheduling } from "~encore/clients";

import { gateTestOperator, globalModuleOverride, idem } from "../../lib/testing";
import { limitedFeedIcs, renderFeedIcs } from "./feeds";
import { gate } from "./gate";
import { oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * The public calendar feed follows `schedule` (ACA-2630, verifier D2). Nobody is signed in, so
 * once the token resolves the feed to its academy, that academy answers the gate. Switched off
 * for every academy (an operator's global override, the one switch of a core module), a valid
 * link answers the same 404 as a revoked one; back on, it serves the sessions again.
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

  it("switched off for every academy: refused with module_off, answered as a 404; back on, it serves", async () => {
    await setEveryAcademy("schedule", false);
    try {
      await expect(renderFeedIcs(feedId, file, scheduleGate)).rejects.toMatchObject({
        code: "failed_precondition",
        message: expect.stringMatching(/The schedule module isn't switched on/),
      });
      expect(await fetchFeed(feedId, file)).toBeNull();
    } finally {
      await setEveryAcademy("schedule", null);
    }
    expect(await fetchFeed(feedId, file)).toContain("BEGIN:VCALENDAR");
  });
});
