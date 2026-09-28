import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

// A Wednesday afternoon (same anchor as client.test.ts).
const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const client = (now = NOW) => createFixtureClient({ latencyMs: 0, now });
const as = async (c: ReturnType<typeof client>, email: string) => {
  await c.signIn({ email });
  return c;
};
/** A U10 session later today (the fixture world guarantees one for coaches). */
const u10Today = (c: ReturnType<typeof client>) =>
  c.world.events.find(
    (e) =>
      e.teamId === "tea_u10" &&
      e.status === "scheduled" &&
      e.startsAt.slice(0, 10) === NOW.toISOString().slice(0, 10) &&
      e.endsAt > NOW.toISOString(),
  )!;

describe("safe pickup", () => {
  it("shows the family their pickup list, codes and history — and nobody else's", async () => {
    const c = await as(client(), "sara@elite.academy");
    const p = await c.pickupOverview("ath_adam");
    expect(p.people.map((x) => x.name)).toEqual(
      expect.arrayContaining(["Sara Al Mansoori", "Yusuf Al Mansoori"]),
    );
    expect(p.codes.find((x) => x.code === "482913")?.state).toBe("live");
    expect(p.history[0]?.collectorName).toBe("Yusuf Al Mansoori");
    expect(await code(c.pickupOverview("ath_zain"))).toBe("not_found");
  });

  it("adds and revokes a pickup person; revoking cancels their live codes", async () => {
    const c = await as(client(), "sara@elite.academy");
    expect(
      await code(
        c.savePickupPerson({
          idempotencyKey: key(),
          athleteId: "ath_adam",
          name: "X",
          relationship: "nanny",
          phone: null,
          photoRef: null,
          validFrom: "2026-09-01",
          validUntil: null,
          days: null,
        }),
      ),
    ).toBe("invalid_argument");
    const nanny = await c.savePickupPerson({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      name: "Maria Santos",
      relationship: "nanny",
      phone: "+971 50 999 8888",
      photoRef: "pickup-photos/new.jpg",
      validFrom: "2026-09-01",
      validUntil: null,
      days: null,
    });
    expect(nanny.state).toBe("active");
    const issued = await c.issuePickupCode({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      authorisationId: nanny.id,
    });
    expect(issued).toMatchObject({ state: "live", forName: "Maria Santos" });
    expect(issued.code).toMatch(/^\d{6}$/);
    await c.revokePickupPerson({ idempotencyKey: key(), id: nanny.id });
    const after = await c.pickupOverview("ath_adam");
    expect(after.people.some((x) => x.id === nanny.id)).toBe(false);
    expect(after.codes.find((x) => x.code === issued.code)?.state).toBe("cancelled");
  });

  it("releases on a live code, marks the tracker picked up and tells the guardians", async () => {
    const c = await as(client(), "omar@elite.academy");
    const ev = u10Today(c);
    const r = await c.verifyPickup({
      idempotencyKey: key(),
      eventId: ev.id,
      presented: { kind: "code", code: "482 913" },
    });
    expect(r).toMatchObject({ outcome: "released", athleteId: "ath_adam", alerted: false });
    expect(r.collector?.name).toBe("Yusuf Al Mansoori");
    // Single use.
    const again = await c.verifyPickup({
      idempotencyKey: key(),
      eventId: ev.id,
      athleteId: "ath_adam",
      presented: { kind: "code", code: "482913" },
    });
    expect(again.outcome).toBe("blocked");
    await as(c, "sara@elite.academy");
    const inbox = await c.notifications({ category: "safeguarding" });
    expect(inbox.items.some((n) => n.title === "Adam was picked up")).toBe(true);
  });

  it("blocks an unknown person and alerts the lead and the guardians", async () => {
    const c = await as(client(), "omar@elite.academy");
    const ev = u10Today(c);
    const r = await c.verifyPickup({
      idempotencyKey: key(),
      eventId: ev.id,
      athleteId: "ath_adam",
      presented: { kind: "unknown", description: "Man in a red cap" },
    });
    expect(r).toMatchObject({ outcome: "blocked", alerted: true });
    await as(c, "reem@elite.academy");
    expect(
      (await c.notifications({ category: "safeguarding" })).items.some(
        (n) => n.title === "Pickup blocked — check now",
      ),
    ).toBe(true);
    expect((await c.adminPickupEvents())[0]).toMatchObject({
      outcome: "blocked",
      collectorName: "Man in a red cap",
    });
  });

  it("won't let a coach verify pickups for a session that isn't theirs", async () => {
    const c = await as(client(), "lina@elite.academy");
    expect(
      await code(
        c.verifyPickup({
          idempotencyKey: key(),
          eventId: u10Today(c).id,
          presented: { kind: "code", code: "482913" },
        }),
      ),
    ).toBe("not_found");
  });
});

describe("session tracker and ratio guard", () => {
  it("moves the tracker forward and blocks a below-ratio start", async () => {
    const c = await as(client(), "omar@elite.academy");
    const ev = u10Today(c);
    const s = await c.sessionSafety(ev.id);
    expect(s.staff.every((x) => x.verified)).toBe(true);
    const after = await c.advanceSession({
      idempotencyKey: key(),
      eventId: ev.id,
      athleteIds: ["ath_adam"],
      stage: "checked_in",
    });
    expect(after.roster.find((r) => r.athleteId === "ath_adam")?.stage).toBe("checked_in");
    await as(c, "sara@elite.academy");
    const t = await c.sessionTracker("ath_adam");
    expect(t.session?.id).toBe(ev.id);
    expect(t.steps.map((x) => x.state)).toEqual([
      "skipped",
      "current",
      "upcoming",
      "upcoming",
      "upcoming",
    ]);

    // Tighten the ratio so U10 needs more staff than it has.
    await as(c, "reem@elite.academy");
    const settings = await c.safetySettings();
    await c.saveRatioRules({
      idempotencyKey: key(),
      rules: settings.ratioRules.map((r) =>
        r.id === "rto_u12" ? { ...r, athletesPerStaff: 2 } : r,
      ),
    });
    await as(c, "omar@elite.academy");
    expect((await c.sessionSafety(ev.id)).canStart).toBe(false);
    expect(
      await code(
        c.advanceSession({
          idempotencyKey: key(),
          eventId: ev.id,
          athleteIds: [],
          stage: "running",
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("blocks a coach whose background check expired from running sessions", async () => {
    const c = await as(client(), "lina@elite.academy");
    const ev = c.world.events.find((e) => e.teamId === "tea_swim" && e.endsAt > NOW.toISOString())!;
    const s = await c.sessionSafety(ev.id);
    expect(s.staff[0]?.verified).toBe(false);
    expect(s.ratio.ok).toBe(false);
    expect(
      await code(
        c.advanceSession({
          idempotencyKey: key(),
          eventId: ev.id,
          athleteIds: [],
          stage: "checked_in",
        }),
      ),
    ).toBe("failed_precondition");
  });
});

describe("consents, access log and medical card", () => {
  it("records consent changes with history, opt-in by default", async () => {
    const c = await as(client(), "khalid@elite.academy");
    const before = await c.consentCenter("ath_layla");
    expect(before.current.photo.granted).toBe(false);
    const after = await c.setConsent({
      idempotencyKey: key(),
      athleteId: "ath_layla",
      kind: "photo",
      granted: true,
      note: "OK for the gala",
    });
    expect(after.current.photo).toMatchObject({ granted: true, byName: "Khalid Al Mansoori" });
    expect(after.history[0]).toMatchObject({
      kind: "photo",
      granted: true,
      note: "OK for the gala",
    });
    expect(await code(c.consentCenter("ath_zain"))).toBe("not_found");
  });

  it("keeps the medical card locked outside the on-duty window and logs every open", async () => {
    const c = await as(client(), "omar@elite.academy");
    const locked = await c.medicalCard("ath_adam");
    expect(locked.card).toBeNull();
    expect(locked.access.allowed).toBe(false);
    expect(await code(c.medicalCard("ath_layla"))).toBe("not_found");

    const ev = u10Today(c);
    const inWindow = client(new Date(new Date(ev.startsAt).getTime() + 10 * 60_000));
    await as(inWindow, "omar@elite.academy");
    const open = await inWindow.medicalCard("ath_adam");
    expect(open.access).toMatchObject({ allowed: true, basis: "on_duty" });
    expect(open.card?.conditions[0]?.name).toBe("Mild asthma");
    await as(inWindow, "sara@elite.academy");
    const log = await inWindow.accessLog("ath_adam");
    expect(log.entries[0]).toMatchObject({ actorName: "Omar Haddad", resource: "medical_card" });
  });

  it("lets the guardian see and edit their child's card", async () => {
    const c = await as(client(), "sara@elite.academy");
    const v = await c.medicalCard("ath_layla");
    expect(v).toMatchObject({ canEdit: true, access: { basis: "guardian" } });
    expect(
      await code(
        c.updateMedicalCard({
          idempotencyKey: key(),
          athleteId: "ath_layla",
          allergies: [],
          conditions: [],
          medications: [],
          emergencyContacts: [],
          bloodType: null,
        }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("incidents and safeguarding", () => {
  it("sends an incident to the guardian for sign-off and starts return-to-play on a concussion", async () => {
    const c = await as(client(), "omar@elite.academy");
    const i = await c.reportIncident({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      eventId: null,
      kind: "injury",
      occurredAt: new Date(NOW.getTime() - 3_600_000).toISOString(),
      location: "Pitch 1",
      bodyPart: "Head",
      description: "Clash of heads going for a header at a corner.",
      firstAidGiven: "Ice, SCAT5 screen",
      suspectedConcussion: true,
      outcome: "Collected by mother",
    });
    expect(i.status).toBe("awaiting_sign_off");
    expect(i.rtp?.status.current).toBe("rest");
    await as(c, "khalid@elite.academy");
    expect(
      await code(
        c.signOffIncident({ idempotencyKey: key(), incidentId: i.id, agreed: false, comment: "" }),
      ),
    ).toBe("failed_precondition");
    const signed = await c.signOffIncident({
      idempotencyKey: key(),
      incidentId: i.id,
      agreed: true,
      comment: null,
    });
    expect(signed.status).toBe("signed_off");
  });

  it("routes a concern to the DSL, and keeps the case log restricted", async () => {
    const c = await as(client(), "omar@elite.academy");
    const r = await c.raiseConcern({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      category: "welfare",
      severity: "high",
      summary: "Seemed frightened when his pickup was late again.",
    });
    expect(r.routedTo).toBe("Reem Aziz");
    expect(await code(c.safeguardingCases())).toBe("permission_denied");
    await as(c, "hessa@elite.academy");
    expect(await code(c.safeguardingCases())).toBe("permission_denied");
    await as(c, "reem@elite.academy");
    const q = await c.safeguardingCases();
    expect(q.queue[0]?.severity).toBe("high");
    const mine = q.queue.find((x) => x.athleteId === "ath_adam")!;
    expect(
      await code(
        c.updateSafeguardingCase({
          idempotencyKey: key(),
          caseId: mine.id,
          status: "closed",
          note: "x",
        }),
      ),
    ).toBe("failed_precondition");
    const triaged = await c.updateSafeguardingCase({
      idempotencyKey: key(),
      caseId: mine.id,
      status: "triage",
      note: "Calling the family.",
    });
    expect(triaged.status).toBe("triage");
    // The DSL's read is logged — but never shown to the family.
    await as(c, "sara@elite.academy");
    expect(
      (await c.accessLog("ath_adam")).entries.some((e) => e.resource === "safeguarding_case"),
    ).toBe(false);
  });
});

describe("credentials and emergency broadcast", () => {
  it("shows the credentials board with the expired coach blocked", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const b = await c.credentialBoard();
    expect(b.rows.find((r) => r.staffId === "stf_lina")?.assignmentBlocked).toMatch(
      /background check expired/,
    );
    expect(b.rows.find((r) => r.staffId === "stf_omar")?.verified).toBe(true);
    expect(
      await code(
        c.saveCredential({
          idempotencyKey: key(),
          staffId: "stf_lina",
          kind: "background_check",
          issuer: "Dubai Police",
          referenceLast4: "0001",
          issuedOn: "2026-09-20",
          expiresOn: "2028-09-20",
        }),
      ),
    ).toBe("permission_denied");
    await as(c, "reem@elite.academy");
    const row = await c.saveCredential({
      idempotencyKey: key(),
      staffId: "stf_lina",
      kind: "background_check",
      issuer: "Dubai Police",
      referenceLast4: "0001",
      issuedOn: "2026-09-20",
      expiresOn: "2028-09-20",
    });
    expect(row.verified).toBe(true);
  });

  it("broadcasts an alert, collects acknowledgements and shows the roll-call", async () => {
    const c = await as(client(), "reem@elite.academy");
    const cands = await c.emergencyCandidates();
    const u10 = cands.find((x) => x.session.teamName === "U10 Boys")!;
    expect(u10.recipients).toBeGreaterThan(2);
    expect(
      await code(
        c.sendEmergencyBroadcast({
          idempotencyKey: key(),
          kind: "lightning",
          title: "Lightning",
          message: "short",
          eventIds: [u10.session.id],
          cancelSessions: false,
        }),
      ),
    ).toBe("invalid_argument");
    const b = await c.sendEmergencyBroadcast({
      idempotencyKey: key(),
      kind: "lightning",
      title: "Lightning — everyone indoors",
      message: "Lightning within 10 km. Sessions paused; athletes are in the clubhouse.",
      eventIds: [u10.session.id],
      cancelSessions: true,
    });
    expect(b.rollCall).toMatchObject({ acknowledged: 0, total: u10.recipients });
    expect(c.world.events.find((e) => e.id === u10.session.id)?.status).toBe("cancelled");
    await as(c, "sara@elite.academy");
    const alert = (await c.myEmergencyAlerts()).find((a) => a.id === b.id)!;
    expect(alert.myAck).toBeNull();
    await c.acknowledgeEmergency({ idempotencyKey: key(), broadcastId: b.id, status: "safe" });
    await as(c, "omar@elite.academy");
    const view = await c.emergencyBroadcast(b.id);
    expect(view.recipients.find((r) => r.userId === "usr_sara")?.ack?.status).toBe("safe");
    expect(view.rollCall.acknowledged).toBeGreaterThanOrEqual(1);
  });

  it("shows each child's graduated autonomy on the family overview", async () => {
    const c = await as(client(), "sara@elite.academy");
    const f = await c.familySafety();
    const adam = f.children.find((x) => x.athleteId === "ath_adam")!;
    const layla = f.children.find((x) => x.athleteId === "ath_layla")!;
    expect(adam.autonomy.level).toBe("guardian_managed");
    expect(layla.autonomy.level).toBe(layla.age >= 13 ? "sees_progress" : "guardian_managed");
    expect(layla.inTeamPhotos).toBe(false);
    expect(adam.incidentsAwaitingSignOff).toBe(1);
  });
});
