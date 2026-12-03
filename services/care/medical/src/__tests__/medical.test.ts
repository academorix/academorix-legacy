import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { files, medical, safety, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { onFileUploaded } from "../../../../platform/files/src/modules/files/actions/scan.action";
import {
  setSessionTimes,
  soonSession,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { onMedicalAccessed } from "../../../safety/src/modules/read_model/actions/internal.action";
import { clearStaff } from "../../../safety/src/__tests__/testing";
import {
  careWorld,
  dutyCoach,
  code,
  type CareWorld,
} from "../../../safety/src/__tests__/test-world";
import { ClinicalRow } from "../database/entities/entities";
import { medicalAccessed } from "../infra/topics";
import { getOrm } from "../database/orm";
import { ROSTER_ROW_FIELDS } from "../modules/medical/functions/roster.function";
import { medicalReadReasonGate } from "../modules/medical/services/read-reason-flag.service";

/*
 * ACA-4005: `care.medicalReadReason` is guarded by default in every environment. This suite reads
 * as medical staff without a picked reason because it tests access and records, not the reason
 * gate, so it runs as an operator's stored OFF (the kill switch) would; read-reason-gate.test.ts
 * pins the guarded default and the reason itself.
 */
const realReadReasonFlag = medicalReadReasonGate.flag;
beforeAll(() => {
  medicalReadReasonGate.flag = async () => false;
});
afterAll(() => {
  medicalReadReasonGate.flag = realReadReasonFlag;
});

/* Ported from the retired fixture adapter's medical tests (+ safety's medical-card cases). */

let w: CareWorld;
let adam: string;
const card = {
  allergies: [
    { name: "Peanuts", severity: "anaphylaxis", action: "Adrenaline pen in the kit bag" },
  ],
  conditions: [{ name: "Asthma", notes: "Reliever before running" }],
  medications: ["Salbutamol"],
  emergencyContacts: [{ name: "Sara Parent", relationship: "Mother", phone: "+971 50 111 2222" }],
  bloodType: "O+",
};
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** A real, clean upload by `by` (the service checks purpose, uploader and scan). */
async function cleanUpload(by: AuthData, purpose: string): Promise<string> {
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "scan.png", mime: "image/png", sizeBytes: 5 },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime: "image/png",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

beforeAll(async () => {
  w = await careWorld("med");
  adam = w.u10.athletes[0]!;
});

describe("the medical card", () => {
  it("a guardian keeps it current; another family can't see it", async () => {
    const v = await medical.updateMedicalCard(
      { idempotencyKey: idem(), athleteId: adam, ...card, expectedVersion: 0 },
      { authData: w.guardian },
    );
    expect(v.access.basis).toBe("guardian");
    expect(v.canEdit).toBe(true);
    expect(v.card?.allergies[0]?.name).toBe("Peanuts");
    expect(
      await code(medical.medicalCard({ athleteId: adam }, { authData: w.otherGuardian })),
    ).toBe("not_found");
    expect(
      await code(
        medical.updateMedicalCard(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            ...card,
            emergencyContacts: [],
            expectedVersion: 1,
          },
          { authData: w.guardian },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("a coach sees it only inside the session window, and never another team's athlete", async () => {
    const locked = await medical.medicalCard({ athleteId: adam }, { authData: w.headCoach });
    expect(locked.access.allowed).toBe(false);
    expect(locked.card).toBeNull();
    const duty = await dutyCoach(w);
    const eventId = await soonSession(w, 20, { coachStaffIds: [duty.staffId] });
    const open = await medical.medicalCard({ athleteId: adam, eventId }, { authData: duty.auth });
    expect(open.access).toMatchObject({ allowed: true, basis: "on_duty", eventId });
    // D6: no Medical sharing decision yet (opt-in), so emergency information only.
    expect(open.card?.allergies[0]?.name).toBe("Peanuts");
    expect(open.card?.emergencyContacts[0]?.name).toBe("Sara Parent");
    // ACA-3195: the on-duty coach's screen shows the number masked; the call button dials `phone`.
    expect(open.card?.emergencyContacts[0]).toMatchObject({
      phone: "+971 50 111 2222",
      phoneMasked: "+971 50 ••• ••22",
    });
    expect(open.card?.conditions).toEqual([]);
    const u12Coach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    expect(await code(medical.medicalCard({ athleteId: adam }, { authData: u12Coach }))).toBe(
      "not_found",
    );
  });

  // ACA-2202 (threat model F-06): on duty means ASSIGNED to the session, not merely a coach of the
  // team. Every test takes its own coaches (`dutyCoach`), so nobody is booked twice in a setup.
  describe("on duty means assigned to the session", () => {
    const refused = (v: Awaited<ReturnType<typeof medical.medicalCard>>) => {
      expect(v.access.allowed).toBe(false);
      expect(v.card).toBeNull();
    };

    it("ACA-2202: a coach of the team who is NOT assigned to the session is refused (the old rule let every team coach in)", async () => {
      const assigned = await dutyCoach(w, "Assigned Coach");
      const unassigned = await dutyCoach(w, "Unassigned Coach");
      const eventId = await soonSession(w, 20, { coachStaffIds: [assigned.staffId] });
      refused(
        await medical.medicalCard({ athleteId: adam, eventId }, { authData: unassigned.auth }),
      );
      // The assigned one reads it, so the refusal is the assignment and nothing else.
      const ok = await medical.medicalCard(
        { athleteId: adam, eventId },
        { authData: assigned.auth },
      );
      expect(ok.access).toMatchObject({ allowed: true, basis: "on_duty", eventId });
    });

    it("a coach assigned to ANOTHER session of the team is not on duty for this one", async () => {
      const mine = await dutyCoach(w, "Coach of the first");
      const theirs = await dutyCoach(w, "Coach of the second");
      const first = await soonSession(w, 20, { coachStaffIds: [mine.staffId] });
      const second = await soonSession(w, 20, { coachStaffIds: [theirs.staffId] });
      expect(
        (await medical.medicalCard({ athleteId: adam, eventId: first }, { authData: mine.auth }))
          .access.allowed,
      ).toBe(true);
      refused(
        await medical.medicalCard({ athleteId: adam, eventId: second }, { authData: mine.auth }),
      );
      refused(
        await medical.medicalCard({ athleteId: adam, eventId: first }, { authData: theirs.auth }),
      );
    });

    it("an assigned coach is on duty only inside the window, 30 minutes either side", async () => {
      const c = await dutyCoach(w);
      const later = await soonSession(w, 300, { coachStaffIds: [c.staffId] });
      refused(await medical.medicalCard({ athleteId: adam, eventId: later }, { authData: c.auth }));
      const soon = await soonSession(w, 20, { coachStaffIds: [c.staffId] });
      expect(
        (await medical.medicalCard({ athleteId: adam, eventId: soon }, { authData: c.auth })).access
          .allowed,
      ).toBe(true);
    });

    it("an assigned coach is still on duty up to 30 minutes after the end, not later", async () => {
      const MIN = 60_000;
      const justEnded = await dutyCoach(w, "Coach of the one just ended");
      const longEnded = await dutyCoach(w, "Coach of the one ended long ago");
      const a = await soonSession(w, 20, { coachStaffIds: [justEnded.staffId] });
      const b = await soonSession(w, 20, { coachStaffIds: [longEnded.staffId] });
      // Ended 20 minutes ago: inside the after-window. Ended 40 minutes ago: outside it.
      await setSessionTimes(w, a, new Date(Date.now() - 80 * MIN), new Date(Date.now() - 20 * MIN));
      await setSessionTimes(
        w,
        b,
        new Date(Date.now() - 100 * MIN),
        new Date(Date.now() - 40 * MIN),
      );
      expect(
        (await medical.medicalCard({ athleteId: adam, eventId: a }, { authData: justEnded.auth }))
          .access.allowed,
      ).toBe(true);
      refused(
        await medical.medicalCard({ athleteId: adam, eventId: b }, { authData: longEnded.auth }),
      );
    });

    it("a cover coach OF THE TEAM (a U10 coach not on the session) added after kick-off (audited late assignment) is on duty from then on", async () => {
      const MIN = 60_000;
      const listed = await dutyCoach(w, "Listed Coach");
      // A coach of the athlete's own team (U10), not one of this session's coaches.
      const cover = await dutyCoach(w, "Cover Coach", w.u10);
      const eventId = await soonSession(w, 20, { coachStaffIds: [listed.staffId] });
      await setSessionTimes(
        w,
        eventId,
        new Date(Date.now() - 10 * MIN),
        new Date(Date.now() + 50 * MIN),
      );
      // The listed coach is ill; the cover runs the session but is not on it yet.
      refused(await medical.medicalCard({ athleteId: adam, eventId }, { authData: cover.auth }));
      await scheduling.assignSessionCoach(
        { idempotencyKey: idem(), eventId, staffId: cover.staffId },
        { authData: w.admin },
      );
      const ok = await medical.medicalCard({ athleteId: adam, eventId }, { authData: cover.auth });
      expect(ok.access).toMatchObject({ allowed: true, basis: "on_duty", eventId });
      expect(ok.card?.allergies[0]?.name).toBe("Peanuts");
    });

    it("ACA-2202: a cover coach of ANOTHER team (U12, no grant on U10) assigned to the athlete's session is on duty inside the window only; the read is audited and in the family's access log", async () => {
      const MIN = 60_000;
      const listed = await dutyCoach(w, "Listed U10 Coach");
      const outside = await dutyCoach(w, "Outside Cover Coach", w.u12);
      const eventId = await soonSession(w, 20, { coachStaffIds: [listed.staffId] });
      await setSessionTimes(
        w,
        eventId,
        new Date(Date.now() - 10 * MIN),
        new Date(Date.now() + 50 * MIN),
      );
      // Before the assignment they have no basis at all: not found, no existence leak.
      expect(
        await code(medical.medicalCard({ athleteId: adam, eventId }, { authData: outside.auth })),
      ).toBe("not_found");
      await scheduling.assignSessionCoach(
        { idempotencyKey: idem(), eventId, staffId: outside.staffId },
        { authData: w.admin },
      );

      const audits = vi.spyOn(auditRecorded, "publish");
      const accessed = vi.spyOn(medicalAccessed, "publish");
      try {
        const ok = await medical.medicalCard(
          { athleteId: adam, eventId },
          { authData: outside.auth },
        );
        expect(ok.access).toMatchObject({ allowed: true, basis: "on_duty", eventId });
        expect(ok.card?.allergies[0]?.name).toBe("Peanuts");
        // The profile path answers the same (emergency scope, inside the window).
        const profile = await medical.medicalProfile(
          { athleteId: adam, eventId },
          { authData: outside.auth },
        );
        expect(profile.access.scope).toBe("emergency");

        // Audited as record.viewed, on duty, for this session.
        const viewed = audits.mock.calls
          .map(([m]) => m)
          .filter(
            (m) =>
              m.action === "record.viewed" &&
              m.actor.userId === outside.auth.userID &&
              m.target.type === "medical_card",
          );
        expect(viewed).toHaveLength(1);
        expect(viewed[0]).toMatchObject({
          target: { id: adam, athleteId: adam, eventId },
          reason: "On duty for this session (emergency)",
        });

        // Handed to the family's access log; the guardian sees who read it, and for which session.
        const msgs = accessed.mock.calls
          .map(([m]) => m)
          .filter((m) => m.actorUserId === outside.auth.userID);
        expect(msgs.length).toBeGreaterThanOrEqual(1);
        expect(msgs[0]).toMatchObject({ athleteId: adam, eventId, tenantId: w.tenantId });
        await onMedicalAccessed(msgs[0]!);
        const log = await safety.accessLog({ athleteId: adam }, { authData: w.guardian });
        expect(
          log.entries.some(
            (e) =>
              e.resource === "medical_card" &&
              e.actorUserId === outside.auth.userID &&
              e.actorName === "Outside Cover Coach" &&
              e.eventId === eventId,
          ),
        ).toBe(true);
      } finally {
        audits.mockRestore();
        accessed.mockRestore();
      }

      // Outside the window (ended 40 minutes ago): still assigned, so told "not now", but refused.
      await setSessionTimes(
        w,
        eventId,
        new Date(Date.now() - 100 * MIN),
        new Date(Date.now() - 40 * MIN),
      );
      refused(await medical.medicalCard({ athleteId: adam, eventId }, { authData: outside.auth }));
      expect(
        await code(
          medical.medicalProfile({ athleteId: adam, eventId }, { authData: outside.auth }),
        ),
      ).toBe("not_found");
    });

    it("ACA-2202: the same kind of outside coach (U12), NOT assigned to the athlete's session, is refused", async () => {
      const listed = await dutyCoach(w, "Listed U10 Coach");
      const outside = await dutyCoach(w, "Outside Coach not on it", w.u12);
      const eventId = await soonSession(w, 20, { coachStaffIds: [listed.staffId] });
      // Their own U12 session at the same time is no basis for a U10 athlete's card.
      await soonSession(w, 20, { teamId: w.u12.id, coachStaffIds: [outside.staffId] });
      expect(
        await code(medical.medicalCard({ athleteId: adam, eventId }, { authData: outside.auth })),
      ).toBe("not_found");
      expect(await code(medical.medicalCard({ athleteId: adam }, { authData: outside.auth }))).toBe(
        "not_found",
      );
      expect(
        await code(
          medical.medicalProfile({ athleteId: adam, eventId }, { authData: outside.auth }),
        ),
      ).toBe("not_found");
      // The assigned coach of the same session reads it, so the refusal is the assignment.
      expect(
        (await medical.medicalCard({ athleteId: adam, eventId }, { authData: listed.auth })).access
          .allowed,
      ).toBe(true);
    });

    it("a coach assigned in ANOTHER academy gets nothing here", async () => {
      const other = await careWorld("medotheracad");
      const away = await dutyCoach(other, "Coach of the other academy");
      const theirSession = await soonSession(other, 20, { coachStaffIds: [away.staffId] });
      // Their own academy's athlete, in a session they are assigned to, is theirs ...
      expect(
        (
          await medical.medicalCard(
            { athleteId: other.u10.athletes[0]!, eventId: theirSession },
            { authData: away.auth },
          )
        ).access.allowed,
      ).toBe(true);
      // ... and this academy's athlete is not found for them, with their session or ours.
      expect(
        await code(
          medical.medicalCard({ athleteId: adam, eventId: theirSession }, { authData: away.auth }),
        ),
      ).toBe("not_found");
    });

    // ACA-2202 (read-4): assignment is the relation, never the permission. Owner and admin
    // reach "attendance.take" through "*" (so they open the session's safety view, intended) but
    // never the restricted medical.card.read; a front-desk grant holds neither. Assigned to the
    // session as its coach through the real path, none of them is on duty for the card.
    it("an owner, an admin and a front-desk grant holder assigned as the session's coach are never on duty for the card", async () => {
      const listed = await dutyCoach(w, "Listed U10 Coach");
      const eventId = await soonSession(w, 20, { coachStaffIds: [listed.staffId] });
      const o = { authData: w.owner };
      for (const role of ["owner", "admin", "front_desk"] as const) {
        const name = `Assigned ${role}`;
        const auth = authAs({ tenantID: w.tenantId, grants: [grant(role, w.rootPath)], name });
        const staffId = newPublicId("staff");
        await safety.syncStaff(
          { staffId, userId: auth.userID, name, title: role, teamIds: [w.u10.id] },
          o,
        );
        await clearStaff([staffId], o);
        const added = await scheduling.assignSessionCoach(
          { idempotencyKey: idem(), eventId, staffId },
          { authData: w.admin },
        );
        expect(added.coachStaffIds).toContain(staffId);

        // The medical card: no card, ever. Front desk has no basis at all (not found); owner and
        // admin hold medical.status.read (console staff, unrestricted), so they get the status
        // words and nothing of the card.
        const cardRead = await medical
          .medicalCard({ athleteId: adam, eventId }, { authData: auth })
          .then(
            (c) => ({ allowed: c.access.allowed, card: c.card, cardScope: c.cardScope }),
            (e: { code?: string }) => e.code,
          );
        const profileRead = await medical
          .medicalProfile({ athleteId: adam, eventId }, { authData: auth })
          .then(
            (x) => ({
              allowed: x.access.allowed,
              scope: x.access.scope,
              profile: x.profile,
              cardScope: x.cardScope,
            }),
            (e: { code?: string }) => e.code,
          );
        const expected =
          role === "front_desk"
            ? { card: "not_found", profile: "not_found" }
            : {
                card: { allowed: false, card: null, cardScope: "none" },
                profile: { allowed: false, scope: "status", profile: null, cardScope: "none" },
              };
        expect({ role, card: cardRead, profile: profileRead }).toEqual({ role, ...expected });

        // The session's safety view: they may open it (desk / "*"), but are not on duty.
        const v = await safety.sessionSafety({ eventId }, { authData: auth });
        expect(v.medical.allowed).toBe(false);
      }
      // The listed coach of the same session is on duty, so the refusals are the role, not the session.
      expect(
        (await medical.medicalCard({ athleteId: adam, eventId }, { authData: listed.auth })).access
          .allowed,
      ).toBe(true);
    });
  });

  it("D6: the on-duty coach sees emergency information always, the rest only with Medical sharing", async () => {
    const duty = await dutyCoach(w);
    const eventId = await soonSession(w, 20, { coachStaffIds: [duty.staffId] });
    const setSharing = (granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: adam, kind: "medical_sharing", granted },
        { authData: w.guardian },
      );
    const emergencyOnly = (v: Awaited<ReturnType<typeof medical.medicalCard>>) => {
      expect(v.access).toMatchObject({ allowed: true, basis: "on_duty" });
      expect(v.cardScope).toBe("emergency");
      // ACA-2151: the reason is the server basis alone; the held-back line is gone, clients word cardScope.
      expect(v.access.reason).toBe("On duty for this session");
      expect(v.card?.allergies.map((x) => x.name)).toEqual(["Peanuts"]);
      expect(v.card?.allergies[0]?.action).toBe("Adrenaline pen in the kit bag");
      expect(v.card?.emergencyContacts.map((x) => x.name)).toEqual(["Sara Parent"]);
      expect(v.card?.conditions).toEqual([]);
      expect(v.card?.medications).toEqual([]);
      expect(v.card?.bloodType).toBeNull();
    };

    // Refused: the card and the profile both hold the rest back.
    await setSharing(false);
    emergencyOnly(await medical.medicalCard({ athleteId: adam, eventId }, { authData: duty.auth }));
    const refusedProfile = await medical.medicalProfile(
      { athleteId: adam, eventId },
      { authData: duty.auth },
    );
    expect(refusedProfile.access.scope).toBe("emergency");
    expect(refusedProfile.cardScope).toBe("emergency");
    expect(refusedProfile.profile?.card.allergies[0]?.name).toBe("Peanuts");
    expect(refusedProfile.profile?.card.conditions).toEqual([]);
    expect(refusedProfile.profile?.card.medications).toEqual([]);
    expect(refusedProfile.profile?.card.bloodType).toBeNull();

    // Granted: the whole card inside the window, on both read paths.
    await setSharing(true);
    const granted = await medical.medicalCard(
      { athleteId: adam, eventId },
      { authData: duty.auth },
    );
    expect(granted.access.reason).not.toContain("Medical sharing");
    expect(granted.cardScope).toBe("full");
    expect(granted.card).toMatchObject({
      conditions: [{ name: "Asthma", notes: "Reliever before running" }],
      medications: ["Salbutamol"],
      bloodType: "O+",
    });
    const grantedProfile = await medical.medicalProfile(
      { athleteId: adam, eventId },
      { authData: duty.auth },
    );
    expect(grantedProfile.cardScope).toBe("full");
    expect(grantedProfile.profile?.card.conditions[0]?.name).toBe("Asthma");
    // ACA-3195: consent widens the card, never unmasks the numbers on the on-duty read.
    expect(grantedProfile.profile?.card.emergencyContacts[0]?.phoneMasked).toBe("+971 50 ••• ••22");
    expect(granted.card?.emergencyContacts[0]?.phoneMasked).toBe("+971 50 ••• ••22");
    expect(grantedProfile.profile?.immunisations).toEqual([]);
    expect(grantedProfile.profile?.clinicalNotes).toBe("");

    // The guardian always sees all of it, whatever the consent.
    await setSharing(false);
    const own = await medical.medicalCard({ athleteId: adam }, { authData: w.guardian });
    expect(own.cardScope).toBe("full");
    expect(own.card?.conditions[0]?.name).toBe("Asthma");
    // ACA-3195: the guardian's own read is never masked.
    expect(own.card?.emergencyContacts[0]?.phoneMasked).toBeUndefined();
  });
});

describe("profile, clinical notes and clearances", () => {
  it("medical staff edit the profile; clinical notes stay theirs alone", async () => {
    const p = await medical.updateMedicalProfile(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        immunisations: [{ name: "Tetanus", givenOn: "2022-01-10", dueOn: day(10) }],
        emergencyPlan: {
          summary: "Asthma — reliever in the bag",
          steps: ["Sit upright", "Two puffs"],
          hospital: null,
        },
        clinicalNotes: "Mild exercise-induced bronchospasm; review in spring.",
        expectedVersion: 0,
        // ACA-3500: the answer carries the profile only with a picked reason (`writeAnswer`).
        reasonKind: "clearance_review",
      },
      { authData: w.medic },
    );
    expect(p.view?.access).toMatchObject({ scope: "full", clinical: true });
    expect(p.view?.profile?.clinicalNotes).toMatch(/bronchospasm/);
    expect(p.view?.readReason).toBe("clearance_review");
    const g = await medical.medicalProfile({ athleteId: adam }, { authData: w.guardian });
    expect(g.access.scope).toBe("full");
    expect(g.profile?.clinicalNotes).toBe("");
    expect(g.profile?.immunisations).toHaveLength(1);
  });

  it("owner and admin see status words only — never the profile or clinical notes", async () => {
    for (const who of [w.owner, w.admin]) {
      const v = await medical.medicalProfile({ athleteId: adam }, { authData: who });
      expect(v.access).toMatchObject({ scope: "status", clinical: false });
      expect(v.profile).toBeNull();
      expect(
        await code(
          medical.updateMedicalProfile(
            {
              idempotencyKey: idem(),
              athleteId: adam,
              immunisations: [],
              emergencyPlan: null,
              clinicalNotes: "x",
              expectedVersion: 1,
            },
            { authData: who },
          ),
        ),
      ).toBe("permission_denied");
    }
    // Even a raw query inside the tenant can't read clinical notes without the clinical flag.
    const n = await withTenant(await getOrm(), w.owner, async (em) => ({
      raw: (await em.execute("SELECT count(*)::int AS n FROM clinical_notes"))[0]!.n as number,
      orm: await em.count(ClinicalRow, {}),
    }));
    expect(n).toEqual({ raw: 0, orm: 0 });
  });

  it("clearances feed eligibility; an injury makes the athlete unavailable until RTP", async () => {
    const m = { authData: w.medic };
    const pre = await medical.recordClearance(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "pre_participation",
        outcome: "cleared",
        issuedOn: day(-5),
        reference: "CL-1",
        reasonKind: "clearance_review",
      },
      m,
    );
    expect(pre.clearance).toBe("valid");
    expect(pre.view?.clearances[0]?.expiresOn).toBeTruthy();
    expect(pre.view?.clearances[0]?.id).toBe(pre.recordId);
    const hurt = await medical.recordInjury(
      { idempotencyKey: idem(), athleteId: adam, label: "Ankle", occurredOn: day(-1) },
      m,
    );
    // The acknowledgement never names the injury (the label is a diagnosis).
    expect(hurt.status).toEqual({ status: "injured", note: "Not cleared to play" });
    expect(hurt.view).toBeNull();
    const team = await medical.teamMedicalStatus({ teamId: w.u10.id }, { authData: w.headCoach });
    // A list never names the injury to a non-clinical viewer (the label is a diagnosis).
    expect(team.athletes.find((x) => x.athleteId === adam)?.status).toEqual({
      status: "injured",
      note: "Not cleared to play",
    });
    // R1 / Lukas's rule 4 (f4): nor to medical staff (`medical.profile.read`): status words only.
    const medicTeam = await medical.teamMedicalStatus({ teamId: w.u10.id }, m);
    expect(medicTeam.athletes.find((x) => x.athleteId === adam)?.status).toEqual({
      status: "injured",
      note: "Not cleared to play",
    });
    expect(JSON.stringify(medicTeam)).not.toMatch(/ankle/i);
    expect(
      await code(
        medical.recordClearance(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            kind: "return_to_play",
            outcome: "cleared",
            issuedOn: day(0),
          },
          m,
        ),
      ),
    ).toBe("invalid_argument"); // which injury?
    const back = await medical.recordClearance(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "return_to_play",
        outcome: "cleared",
        issuedOn: day(0),
        injuryId: hurt.recordId!,
        reasonKind: "injury_follow_up",
      },
      m,
    );
    expect(back.status.status).toBe("cleared");
    expect(back.view?.injuries[0]?.status).toBe("resolved");
    expect(
      await code(
        medical.recordClearance(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            kind: "pre_participation",
            outcome: "cleared",
            issuedOn: day(0),
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("permission_denied");
    // Status-level viewers see clearances without references.
    const owner = await medical.medicalProfile({ athleteId: adam }, { authData: w.owner });
    expect(owner.clearances.every((c) => c.reference === null)).toBe(true);
  });

  it("injury timeline: diagnosis and treatment stay clinical; restrictions are coach-safe", async () => {
    const m = { authData: w.medic };
    const hurt = await medical.recordInjury(
      { idempotencyKey: idem(), athleteId: adam, label: "Knee", occurredOn: day(-3) },
      m,
    );
    const injuryId = hurt.recordId!;
    const entry = (kind: string, body: string) => ({
      idempotencyKey: idem(),
      injuryId,
      kind,
      body,
      enteredOn: day(-1),
    });
    await medical.addInjuryEntry(entry("diagnosis", "Grade 1 MCL sprain"), m);
    const v = await medical.addInjuryEntry(
      { ...entry("restriction", "No contact drills"), reasonKind: "injury_follow_up" },
      m,
    );
    expect(v.view?.injuryEntries.map((e) => e.kind)).toEqual(["diagnosis", "restriction"]);
    expect(v.view?.injuryEntries.at(-1)?.id).toBe(v.recordId);

    const g = await medical.medicalProfile({ athleteId: adam }, { authData: w.guardian });
    expect(g.injuryEntries.map((e) => e.kind)).toEqual(["restriction"]);
    const o = await medical.medicalProfile({ athleteId: adam }, { authData: w.owner });
    expect(o.injuryEntries.map((e) => e.body)).toEqual(["No contact drills"]);

    expect(
      await code(medical.addInjuryEntry(entry("diagnosis", "x y"), { authData: w.owner })),
    ).toBe("permission_denied");
    expect(
      // Two days ahead: after the latest day anywhere (X11(a); tomorrow in UTC is already today
      // for an academy east of it).
      await code(medical.addInjuryEntry({ ...entry("progress", "ok"), enteredOn: day(2) }, m)),
    ).toBe("invalid_argument");
    // The database hides clinical kinds even from a raw in-tenant query.
    const raw = await withTenant(await getOrm(), w.owner, async (em) =>
      em.execute("SELECT kind FROM injury_entries"),
    );
    expect(raw.map((r) => r.kind)).toEqual(["restriction"]);
  });

  it("injury timeline: a scan / photo is the medic's own medical_media upload, read by medical staff only", async () => {
    const m = { authData: w.medic };
    const hurt = await medical.recordInjury(
      { idempotencyKey: idem(), athleteId: adam, label: "Wrist", occurredOn: day(-2) },
      m,
    );
    const injuryId = hurt.recordId!;
    const media = (fileId: string) => ({
      idempotencyKey: idem(),
      injuryId,
      kind: "media",
      body: "",
      fileId,
      enteredOn: day(-1),
    });

    // Another purpose (here a document) can't be put on the timeline.
    const doc = await cleanUpload(w.medic, "document");
    expect(await code(medical.addInjuryEntry(media(doc), m))).toBe("invalid_argument");
    // Nor someone else's upload, even of the right purpose.
    const theirs = await cleanUpload(w.owner, "medical_media");
    expect(await code(medical.addInjuryEntry(media(theirs), m))).toBe("not_found");

    const scan = await cleanUpload(w.medic, "medical_media");
    const v = await medical.addInjuryEntry({ ...media(scan), reasonKind: "injury_follow_up" }, m);
    expect(v.view?.injuryEntries.find((e) => e.kind === "media")?.fileId).toBe(scan);
    // The guardian's timeline never carries the clinical scan.
    const g = await medical.medicalProfile({ athleteId: adam }, { authData: w.guardian });
    expect(g.injuryEntries.some((e) => e.kind === "media")).toBe(false);

    // ACA-3992: once attached, the scan is signed only inside medical's own profile read (reason
    // gate, record.viewed, the family's Who viewed): never by the files service's generic route,
    // for another medic, the owner or the uploading medic.
    const otherMedic = authAs({
      tenantID: w.tenantId,
      grants: [grant("medical", w.rootPath)],
      name: "Omar Medic",
    });
    for (const who of [otherMedic, w.owner, w.medic])
      expect(await code(files.downloadUrl({ fileId: scan }, { authData: who }))).toBe("not_found");
    const read = await medical.medicalProfile(
      { athleteId: adam, reasonKind: "injury_follow_up" },
      { authData: otherMedic },
    );
    expect(read.readReason).toBe("injury_follow_up");
    expect(read.injuryEntries.find((e) => e.kind === "media")?.mediaUrl).toBeTruthy();
    // The owner (status scope) gets no media entry and no link, and no injury label.
    const owner = await medical.medicalProfile({ athleteId: adam }, { authData: w.owner });
    expect(owner.injuryEntries.some((e) => e.kind === "media" || e.mediaUrl !== null)).toBe(false);
    expect(JSON.stringify(owner)).not.toMatch(/wrist/i);
  });

  it("ACA-3992: a status-only reader's profile, the status words and the event carry no diagnosis", async () => {
    const m = { authData: w.medic };
    await medical.recordInjury(
      { idempotencyKey: idem(), athleteId: adam, label: "Fractured clavicle", occurredOn: day(-1) },
      m,
    );
    // Coaches and console staff (status scope): status words, neutral injury rows, no label.
    for (const who of [w.owner, w.headCoach]) {
      const v = await medical.medicalProfile({ athleteId: adam }, { authData: who });
      expect(v.status).toEqual({ status: "injured", note: "Not cleared to play" });
      expect(v.injuries.length).toBeGreaterThan(0);
      expect(JSON.stringify(v)).not.toMatch(/clavicle/i);
    }
    // The internal status words (Studio, rosters, scheduling, commerce) never name it either.
    const internal = await medical.statusFor({ athleteIds: [adam] }, { authData: w.owner });
    expect(JSON.stringify(internal)).not.toMatch(/clavicle/i);
    // Medical staff (with a reason) and the family still read the label.
    const medic = await medical.medicalProfile(
      { athleteId: adam, reasonKind: "injury_follow_up" },
      m,
    );
    expect(medic.injuries.some((i) => i.label === "Fractured clavicle")).toBe(true);
    const g = await medical.medicalProfile({ athleteId: adam }, { authData: w.guardian });
    expect(g.injuries.some((i) => i.label === "Fractured clavicle")).toBe(true);
  });

  it("rosters (R1): status words only, medical staff included; a coach sees only their teams", async () => {
    const r = await medical.medicalRoster({}, { authData: w.medic });
    expect(r.clinical).toBe(true);
    const c = await medical.medicalRoster({}, { authData: w.headCoach });
    expect(c.clinical).toBe(false);
    // CTO ruling R1 (3 Dec): no clinical field on the wire for anyone, a diagnosis included.
    const rows = [...r.rows, ...c.rows];
    for (const row of rows) expect(Object.keys(row).sort()).toEqual([...ROSTER_ROW_FIELDS].sort());
    expect(
      rows
        .filter((row) => row.status.status === "injured")
        .every((row) => row.status.note === "Not cleared to play"),
    ).toBe(true);
    // N6: each row carries the server's own recording rule (medical.clearance.manage in scope).
    expect(r.rows.every((x) => x.canManageClearances)).toBe(true);
    expect(c.rows.every((x) => !x.canManageClearances)).toBe(true);
    const own = await medical.medicalProfile({ athleteId: adam }, { authData: w.medic });
    expect(own.canManageClearances).toBe(true);
    expect(own).toHaveProperty("clearanceExpiresOn");
    expect(c.rows.map((x) => x.athleteId)).not.toContain(w.u12.athletes[0]);
    expect(
      await code(medical.teamMedicalStatus({ teamId: w.u12.id }, { authData: w.headCoach })),
    ).toBe("not_found");
  });

  it("R1: the roster carries no clinical value, so it is no record read for anyone", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    try {
      // Medical staff: status words only now (CTO ruling R1); detail opens per athlete with a reason.
      const r = await medical.medicalRoster({}, { authData: w.medic });
      expect(r.clinical).toBe(true);
      expect(
        audits.mock.calls.some(
          ([m]) => m.action === "record.viewed" && m.actor.userId === w.medic.userID,
        ),
      ).toBe(false);
      expect(accessed).not.toHaveBeenCalled();

      // A coach's roster: nothing is logged as a record read either.
      audits.mockClear();
      accessed.mockClear();
      await medical.medicalRoster({}, { authData: w.headCoach });
      expect(
        audits.mock.calls.some(
          ([m]) => m.action === "record.viewed" && m.actor.userId === w.headCoach.userID,
        ),
      ).toBe(false);
      expect(accessed).not.toHaveBeenCalled();
    } finally {
      audits.mockRestore();
      accessed.mockRestore();
    }
  });

  it("ACA-3500 f6: each list read leaves ONE internal audit entry, with the count and no athlete", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    const listReads = () =>
      audits.mock.calls.map(([m]) => m).filter((m) => m.action === "medical_status_list.viewed");
    const count = (m: { changes: { field: string; after?: unknown }[] }) =>
      m.changes.find((c) => c.field === "athletes")?.after;
    try {
      const r = await medical.medicalRoster({}, { authData: w.medic });
      expect(listReads()).toHaveLength(1);
      const [roster] = listReads();
      expect(roster!.actor.userId).toBe(w.medic.userID);
      expect(count(roster!)).toBe(r.rows.length);
      expect(roster!.target.athleteId).toBeNull();
      expect(roster!.changes.find((c) => c.field === "reach")?.after).toBe("all");
      // No name, no id list: none of the rows' athletes appears anywhere in the entry.
      const wire = JSON.stringify(roster);
      for (const row of r.rows) {
        expect(wire).not.toContain(row.athleteId);
        expect(wire).not.toContain(row.name);
      }
      // A status-words list is no record read: no record.viewed, no family line.
      expect(audits.mock.calls.some(([m]) => m.action === "record.viewed")).toBe(false);
      expect(accessed).not.toHaveBeenCalled();

      audits.mockClear();
      const team = await medical.teamMedicalStatus({ teamId: w.u10.id }, { authData: w.headCoach });
      expect(listReads()).toHaveLength(1);
      const [teamRead] = listReads();
      expect(teamRead!.actor.userId).toBe(w.headCoach.userID);
      expect(teamRead!.target).toMatchObject({ type: "team", id: w.u10.id, athleteId: null });
      expect(count(teamRead!)).toBe(team.athletes.length);
      for (const x of team.athletes) {
        expect(JSON.stringify(teamRead)).not.toContain(x.athleteId);
        expect(JSON.stringify(teamRead)).not.toContain(x.name);
      }
      expect(audits.mock.calls.some(([m]) => m.action === "record.viewed")).toBe(false);
      expect(accessed).not.toHaveBeenCalled();

      // A second read is a second entry (one per read, not one per opening).
      audits.mockClear();
      await medical.teamMedicalStatus({ teamId: w.u10.id }, { authData: w.headCoach });
      expect(listReads()).toHaveLength(1);
    } finally {
      audits.mockRestore();
      accessed.mockRestore();
    }
  });
});
