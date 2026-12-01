import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development } from "~encore/clients";

import { idem } from "#lib/testing";
import { MetricReadingRow, SuggestionRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { devWorld, type DevWorld } from "../../../__tests__/test-world";

/*
 * Video measurements (phase 5a, ADR 0041): only confident numbers become `video.*` readings, once
 * per kick-off; three matches of top speed queue a coach-approved card suggestion on the
 * wearable evidence path; a consent withdrawal forgets the athlete's video readings.
 */

let w: DevWorld;
beforeAll(async () => {
  w = await devWorld("dvid");
});

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const readings = async (athleteId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(MetricReadingRow, { athleteId: athleteId as never, source: "video" }),
  );

const input = (athleteId: string, measuredAt: string, topSpeed: number, confidence = 0.9) => ({
  matchId: newPublicId("videoMatch"),
  sportKey: "football",
  teamId: w.u12.id,
  measuredAt,
  athletes: [
    {
      athleteId,
      metrics: [
        { metric: "top_speed_mps", value: topSpeed, confidence },
        { metric: "distance_m", value: 4200, confidence },
        { metric: "sprints", value: 3, confidence: 0.4 },
        { metric: "face_score", value: 1, confidence: 1 },
      ],
    },
  ],
});

describe("video measurements into development", () => {
  it("only confident, known metrics become readings, once per kick-off", async () => {
    const ath = w.u12.athletes[1]!;
    // The U12 coach (the team's own coach approves its matches).
    const as = { authData: w.otherCoach };
    const kickOff = daysAgo(9);
    const r = await development.recordVideoMeasurements(input(ath, kickOff, 7.1), as);
    expect(r.readings).toBe(2);
    const again = await development.recordVideoMeasurements(input(ath, kickOff, 7.1), as);
    expect(again.readings).toBe(0);
    const keys = (await readings(ath)).map((x) => x.metricKey).sort();
    expect(keys).toEqual(["video.distance_m", "video.top_speed_mps"]);
    // Below the family threshold nothing is recorded.
    const low = await development.recordVideoMeasurements(input(ath, daysAgo(8), 7.4, 0.5), as);
    expect(low.readings).toBe(0);
  });

  it("three matches of top speed queue a coach-approved suggestion with video evidence", async () => {
    const ath = w.u12.athletes[0]!;
    await development.saveAssessment(
      { idempotencyKey: idem(), enrollmentId: w.u12.enrollments[0]!, values: { pac: 50, sho: 45 } },
      { authData: w.owner },
    );
    const as = { authData: w.otherCoach };
    let suggestions = 0;
    for (const d of [21, 14, 7])
      suggestions += (await development.recordVideoMeasurements(input(ath, daysAgo(d), 8.6), as))
        .suggestions;
    expect(suggestions).toBeGreaterThan(0);
    const pending = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(SuggestionRow, { athleteId: ath as never, source: "video", status: "pending" }),
    );
    expect(pending.map((s) => s.attribute)).toContain("pac");
    expect(pending[0]!.basis).toMatch(/^Match video:/);
    // The card itself is unchanged until a coach approves (pre-fill only).
    const card = await development.playerCard(
      { enrollmentId: w.u12.enrollments[0]! },
      { authData: w.otherCoach },
    );
    expect(card.values.pac).toBe(50);

    // Withdrawal: video readings and pending video suggestions are forgotten.
    const f = await development.forgetVideoMeasurements({ tenantId: w.tenantId, athleteId: ath });
    expect(f.readings).toBe(6);
    expect(f.suggestions).toBeGreaterThan(0);
    expect(await readings(ath)).toHaveLength(0);
  });
});
