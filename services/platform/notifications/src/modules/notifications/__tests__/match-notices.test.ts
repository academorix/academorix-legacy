import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { onMatchEvents } from "../listeners/match-notices.listener";

/*
 * Match Day alerts: who gets what is tested purely in the domain (match/notices.test.ts: no
 * child's name to other families or staff, the named alert to the scorer's guardians and the
 * scorer themself only, injuries to medical staff + guardians, quiet hours and digests). The push
 * words per recipient: push-text.test.ts, push-channel-text.test.ts. Here: the flag-off path does
 * nothing.
 */

const msg = (kind: "goal" | "full_time" | "injury_flag" | "note") => ({
  version: 1 as const,
  dedupeKey: `${kind}:mle_x`,
  tenantId: newPublicId("tenant"),
  fixtureId: newPublicId("fixture"),
  teamId: newPublicId("team"),
  scopePath: "root",
  eventId: newPublicId("matchEvent"),
  kind,
  side: kind === "goal" ? ("ours" as const) : null,
  athleteId: newPublicId("athlete"),
  occurredAt: new Date().toISOString(),
});

describe("match alerts — flags off", () => {
  it("match.goalPush off: no goal or full-time alert (nothing is read or sent)", async () => {
    expect(await onMatchEvents(msg("goal"))).toBe(0);
    expect(await onMatchEvents(msg("full_time"))).toBe(0);
  });
  it("match.live off: no injury notice; other kinds never notify", async () => {
    expect(await onMatchEvents(msg("injury_flag"))).toBe(0);
    expect(await onMatchEvents(msg("note"))).toBe(0);
  });
});
