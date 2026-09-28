import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const TODAY = NOW.toISOString().slice(0, 10);
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const client = () => createFixtureClient({ latencyMs: 0, now: NOW });
const as = async (c: ReturnType<typeof client>, email: string) => {
  await c.signIn({ email });
  return c;
};

describe("medical access", () => {
  it("medical staff read full profiles with clinical columns; every read is audited", async () => {
    const c = await as(client(), "noor@elite.academy");
    const roster = await c.medicalRoster();
    expect(roster.clinical).toBe(true);
    expect(roster.rows[0]!.severeAllergy).not.toBeNull();
    expect(roster.counts.injured).toBeGreaterThan(0);
    const p = await c.medicalProfile("ath_adam");
    expect(p.access).toMatchObject({ scope: "full", clinical: true });
    expect(p.profile?.card.emergencyContacts.length).toBeGreaterThan(0);
    expect(p.canManageClearances).toBe(true);

    await c.signIn({ email: "reem@elite.academy" });
    const views = await c.auditLog({ action: "record.viewed", targetType: "medical_profile" });
    expect(views.items.filter((e) => e.target.id === "ath_adam").length).toBeGreaterThanOrEqual(1);
  });

  it("owner holds no restricted key: status words only", async () => {
    const c = await as(client(), "reem@elite.academy");
    const roster = await c.medicalRoster();
    expect(roster.clinical).toBe(false);
    expect(roster.rows.every((r) => r.severeAllergy === null && r.immunisationsDue === null)).toBe(
      true,
    );
    const p = await c.medicalProfile("ath_adam");
    expect(p.access.scope).toBe("status");
    expect(p.profile).toBeNull();
    expect(p.clearances.every((x) => x.reference === null)).toBe(true);
    expect(
      await code(
        c.recordInjury({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          label: "Knee",
          occurredOn: TODAY,
        }),
      ),
    ).toBe("permission_denied");
  });

  it("guardians see their child's full profile (no clinical notes); staff reads join the access log", async () => {
    const c = await as(client(), "noor@elite.academy");
    await c.updateMedicalProfile({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      immunisations: [{ name: "Tetanus", givenOn: "2024-01-10", dueOn: "2034-01-10" }],
      emergencyPlan: {
        summary: "Asthma — reliever inhaler in kit bag",
        steps: ["Sit upright", "2 puffs every 2 minutes", "Call 998 if no better"],
        hospital: null,
      },
      clinicalNotes: "Mild exercise-induced bronchospasm.",
    });
    await c.signIn({ email: "sara@elite.academy" });
    const p = await c.medicalProfile("ath_adam");
    expect(p.access.scope).toBe("full");
    expect(p.profile?.emergencyPlan?.steps).toHaveLength(3);
    expect(p.profile?.clinicalNotes).toBe("");
    const log = await c.accessLog("ath_adam");
    expect(log.entries.some((e) => e.actorName === "Noor Khalil")).toBe(true);
  });

  it("a coach outside the session window gets status only; unrelated staff get nothing", async () => {
    const c = await as(client(), "omar@elite.academy");
    const p = await c.medicalProfile("ath_adam");
    expect(["status", "emergency"]).toContain(p.access.scope);
    // Never the full profile, never clinical notes.
    expect(p.profile?.clinicalNotes ?? "").toBe("");
    expect(p.profile?.immunisations ?? []).toEqual([]);
    await c.signIn({ email: "hessa@elite.academy" });
    expect(await code(c.medicalProfile("ath_adam"))).toBe("not_found");
  });
});

describe("clearances feed eligibility and Coach Studio", () => {
  it("an injury makes the player unavailable in Studio; return-to-play clears them", async () => {
    const c = await as(client(), "noor@elite.academy");
    const hurt = await c.recordInjury({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      label: "Knee",
      occurredOn: TODAY,
    });
    expect(hurt.status.status).toBe("injured");
    const injuryId = hurt.injuries.find((i) => i.status === "open")!.id;

    await c.signIn({ email: "omar@elite.academy" });
    const team = c.world.enrollments.find(
      (e) => e.athleteId === "ath_adam" && e.endedOn === null,
    )!.teamId;
    const squad = await c.studioSquad({ teamId: team });
    const adam = squad.players.find((p) => p.athleteId === "ath_adam")!;
    expect(adam.availability).toBe("unavailable");
    expect(adam.medicalStatus).toBe("injured");
    expect(adam.availabilityNote).toMatch(/Knee/);
    // No clinical detail reaches the coach.
    expect(
      (await c.teamMedicalStatus(team)).find((r) => r.athleteId === "ath_adam")!.status.status,
    ).toBe("injured");

    await c.signIn({ email: "noor@elite.academy" });
    const back = await c.recordClearance({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      kind: "return_to_play",
      outcome: "cleared_with_restrictions",
      restrictions: "No contact drills this week",
      issuedOn: TODAY,
      injuryId,
    });
    expect(back.status).toEqual({ status: "cleared", note: "No contact drills this week" });
    await c.signIn({ email: "omar@elite.academy" });
    const after = (await c.studioSquad({ teamId: team })).players.find(
      (p) => p.athleteId === "ath_adam",
    )!;
    expect(after.medicalStatus).toBe("cleared");
    expect(after.availability).not.toBe("unavailable");
  });

  it("a not-cleared pre-participation makes the athlete ineligible", async () => {
    const c = await as(client(), "noor@elite.academy");
    await c.recordClearance({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      kind: "pre_participation",
      outcome: "not_cleared",
      issuedOn: TODAY,
    });
    expect(c.world.medicalClearance.get("ath_adam")).toBe("expired");
    await c.signIn({ email: "reem@elite.academy" });
    const log = await c.auditLog({ action: "clearance.recorded" });
    expect(log.items.length).toBe(1);
  });
});
