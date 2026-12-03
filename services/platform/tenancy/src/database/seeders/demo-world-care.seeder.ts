import {
  documents,
  files,
  medical,
  messaging,
  people,
  safety,
  scheduling,
  tenancy,
} from "~encore/clients";

import { blockRunner, type DemoAreaSeed } from "./demo-world-context.seeder";
import type { TeamSnapshotV1 } from "../../infra/topics";

/*
 * Demo world — care area (tenancy/demo-run.ts runs it for Elite after the tenancy seed).
 *
 * Special-category data, all invented. Every write goes through the owning service's real
 * endpoint as the person who would make it, under the real permission model (nothing here
 * widens a guard):
 *
 *   safety     ratio rules + pickup policy (owner) · staff credentials, one lapsed (owner) ·
 *              a pickup person + one-time code (Sara, guardian) used at the gate by the coach on
 *              duty (Lina) after she starts today's swim session · incidents with a return-to-
 *              play plan (the head coach) signed off by the guardian · consents (Sara) · a
 *              safeguarding concern raised by a coach (Daniel) and triaged by the DSL (Huda) ·
 *              an emergency broadcast, acknowledged by a guardian and closed · the access log
 *              (staff reads of an incident, the case, and medical reads via medical's event)
 *   medical    card (Sara), profiles + clinical notes, injuries (with a recovery timeline),
 *              clearances (Noor, medical)
 *   documents  Sara's e-signature on the photo-consent request
 *   files      file slots (metadata only — private demo writer; no bytes, never a URL)
 *   messaging  coach ↔ guardians thread (a hidden and a reported message) and a coach ↔
 *              athlete (15) thread with the guardian copied in (an edited answer, a reaction)
 *
 * Each block checks whether it is already there first and uses stable idempotency keys.
 */

const DAY = 86_400_000;
const OFFSET_MS = 4 * 3_600_000; // Asia/Dubai, no daylight saving

const localDate = (now: Date, days: number) =>
  new Date(now.getTime() + OFFSET_MS + days * DAY).toISOString().slice(0, 10);
/** A short drawn signature (SVG path) — the shape a signature pad sends. */
const SIGNATURE_PATH =
  "M 10 40 C 20 10, 35 10, 42 32 C 50 50, 60 58, 72 30 L 80 22 Q 92 14, 104 34 L 118 30";

/** Children of the demo accounts. */
const DEMO_FAMILY = new Set(["Adam", "Layla", "Yousef", "Zain", "Maya"]);

type Snapshot = TeamSnapshotV1;

export const seedCare: DemoAreaSeed = async (ctx) => {
  const { block, done, failures } = blockRunner(ctx, "care");
  // Reem, the academy's owner, does the academy-side writes (her name is on leads, broadcasts …).
  const owner = ctx.as("reem@elite.academy", [["owner", ctx.rootPath]]);
  const root = ctx.rootPath;

  // --- lookups ----------------------------------------------------------------------------------
  const { teams } = await tenancy.structureTeams(owner);
  const team = (name: string): Snapshot => {
    const t = teams.find((x) => x.name === name && x.status === "active");
    if (!t) throw new Error(`no active team "${name}"`);
    return t;
  };
  const { staff } = await tenancy.adminStaff(owner);
  const staffId = (email: string) => {
    const s = staff.find((x) => x.email.toLowerCase() === email);
    if (!s) throw new Error(`no staff record for ${email}`);
    return s.staff.id;
  };
  const rosterOf = async (name: string) =>
    (await people.teamRoster({ teamId: team(name).teamId }, owner)).roster;
  const user = (email: string) => {
    const id = ctx.userId(email);
    if (!id) throw new Error(`no ${email} account`);
    return id;
  };

  const u10 = await rosterOf("U10 Boys");
  const girls = await rosterOf("U12 Girls");
  const swim = await rosterOf("Advanced Swim Squad");
  const adam = u10.find((r) => r.firstName === "Adam" && r.lastName === "Al Mansoori");
  const layla = swim.find((r) => r.firstName === "Layla" && r.lastName === "Al Mansoori");
  const zain = swim.find((r) => r.firstName === "Zain" && r.lastName === "Rahman");
  /** U10 / U12 children outside the demo families (their scenes stay untouched). */
  const otherU10 = u10.filter((r) => !DEMO_FAMILY.has(r.firstName));
  const otherGirl = girls.filter((r) => !DEMO_FAMILY.has(r.firstName))[0];

  const sara = ctx.as("sara@elite.academy", [["guardian", root]]);
  const khalid = ctx.as("khalid@elite.academy", [["guardian", root]]);
  const omar = ctx.as("omar@elite.academy", [["head_coach", team("U10 Boys").scopePath]]);
  const lina = ctx.as("lina@elite.academy", [
    ["head_coach", team("Advanced Swim Squad").scopePath],
  ]);
  const daniel = ctx.as("daniel@elite.academy", [
    ["head_coach", team("U12 Girls").scopePath],
    ["coach", team("U10 Boys").scopePath],
  ]);
  const huda = ctx.as("huda@elite.academy", [["dsl", root]]);
  const noor = ctx.as("noor@elite.academy", [["medical", root]]);

  // --- 1. safety settings: ratio rules (→ scheduling's ratio rules) + pickup policy -----------
  await block("safety settings", async () => {
    await safety.saveRatioRules(
      {
        idempotencyKey: ctx.key("care-ratio"),
        rules: [
          { id: "rto_u8", label: "Under 8", underAge: 8, athletesPerStaff: 8, minStaff: 2 },
          { id: "rto_u12", label: "8–11", underAge: 12, athletesPerStaff: 10, minStaff: 1 },
          { id: "rto_u16", label: "12–15", underAge: 16, athletesPerStaff: 12, minStaff: 1 },
          { id: "rto_open", label: "16+", underAge: null, athletesPerStaff: 16, minStaff: 1 },
        ],
      },
      owner,
    );
    await safety.savePickupPolicy(
      {
        idempotencyKey: ctx.key("care-pickup-policy"),
        policy: {
          requireCodeForNonGuardians: true,
          codeTtlMinutes: 240,
          alertUserId: ctx.userId("huda@elite.academy") ?? null,
        },
      },
      owner,
    );
    return "ratio rules + pickup policy";
  });

  // --- 2. staff credentials (one lapsed) --------------------------------------------------------
  await block("credentials", async () => {
    const board = await safety.credentialBoard(owner);
    const has = (id: string) =>
      board.rows.some((r) => r.staffId === id && r.credentials.some((c) => c.status !== "missing"));
    const today = localDate(ctx.now, 0);
    const ago = (days: number) => localDate(ctx.now, -days);
    const ahead = (days: number) => localDate(ctx.now, days);
    const full = (firstAidExpires: string) => [
      {
        kind: "background_check",
        issuer: "Dubai Police — Good Conduct",
        ref: "4821",
        from: ago(300),
        to: ahead(430),
      },
      {
        kind: "licence",
        issuer: "UAE FA Grassroots C",
        ref: "7730",
        from: ago(500),
        to: ahead(600),
      },
      {
        kind: "first_aid",
        issuer: "Red Crescent First Aid",
        ref: "1195",
        from: ago(700),
        to: firstAidExpires,
      },
      {
        kind: "safeguarding_training",
        issuer: "Safeguarding Level 2",
        ref: "3302",
        from: ago(120),
        to: ahead(610),
      },
    ];
    // The academy's three coaches. Daniel's first aid runs out in three weeks ("expiring"), and
    // his safeguarding refresher lapsed three weeks ago — the one lapsed credential. It isn't one
    // of the credentials required to work with children, so he can still be assigned sessions.
    const PLAN: { email: string; creds: ReturnType<typeof full> }[] = [
      { email: "omar@elite.academy", creds: full(ahead(320)) },
      { email: "lina@elite.academy", creds: full(ahead(410)) },
      {
        email: "daniel@elite.academy",
        creds: full(ahead(21)).map((c) =>
          c.kind === "safeguarding_training" ? { ...c, from: ago(751), to: ago(21) } : c,
        ),
      },
    ];
    let saved = 0;
    for (const p of PLAN) {
      const id = staffId(p.email);
      if (has(id)) continue;
      for (const c of p.creds) {
        if (c.from > today) continue;
        await safety.saveCredential(
          {
            idempotencyKey: ctx.key("care-cred", p.email.split("@")[0]!, c.kind),
            staffId: id,
            kind: c.kind,
            issuer: c.issuer,
            referenceLast4: c.ref,
            issuedOn: c.from,
            expiresOn: c.to,
          },
          owner,
        );
        saved++;
      }
    }
    return `${saved} credentials`;
  });

  // --- 3. files: slots for a pickup photo and a guardian's scan (metadata only) --------------
  await block("files", async () => {
    const r = await files.seedDemoFiles({
      tenantId: ctx.tenantId,
      files: [
        {
          purpose: "pickup_photo",
          name: "mariam-al-mansoori.jpg",
          mime: "image/jpeg",
          sizeBytes: 184_320,
          uploadedBy: user("sara@elite.academy"),
        },
        {
          purpose: "document",
          name: "layla-swim-medical-form.pdf",
          mime: "application/pdf",
          sizeBytes: 248_311,
          uploadedBy: user("khalid@elite.academy"),
        },
      ],
    });
    return r.created ? `${r.created} file slots` : null;
  });

  // --- 4. the gate: start today's swim session, a pickup person, a code used by the coach ----
  await block("pickup", async () => {
    if (!layla) throw new Error("Layla isn't on the swim squad");
    const overview = await safety.pickupOverview({ athleteId: layla.athleteId }, sara);
    if (overview.history.length) return null;
    const swimTeam = team("Advanced Swim Squad");
    const { items } = await scheduling.events(
      {
        from: new Date(ctx.now.getTime() - 3 * 3_600_000).toISOString(),
        to: new Date(ctx.now.getTime() + 8 * 3_600_000).toISOString(),
        teamId: swimTeam.teamId,
      },
      owner,
    );
    const session = items.map((x) => x.event).find((e) => e.status === "scheduled");
    if (!session) throw new Error("no swim session today");

    // Lina starts the session (needs her credentials, and the ratio) — a session start.
    const state = await safety.sessionSafety({ eventId: session.id }, lina);
    if (!state.started) {
      const here = swim.slice(0, 4).map((r) => r.athleteId);
      if (!here.includes(layla.athleteId)) here.push(layla.athleteId);
      await safety.advanceSession(
        {
          idempotencyKey: ctx.key("care-stage", "checked-in"),
          eventId: session.id,
          athleteIds: here,
          stage: "checked_in",
        },
        lina,
      );
      await safety.advanceSession(
        {
          idempotencyKey: ctx.key("care-stage", "running"),
          eventId: session.id,
          athleteIds: here,
          stage: "running",
        },
        lina,
      );
    }

    // Sara adds Layla's aunt to the pickup list and issues her a one-time code.
    const aunt =
      overview.people.find((p) => p.name === "Mariam Al Mansoori") ??
      (await safety.savePickupPerson(
        {
          idempotencyKey: ctx.key("care-pickup-person", "aunt"),
          athleteId: layla.athleteId,
          name: "Mariam Al Mansoori",
          relationship: "relative",
          phone: "+971 50 418 2290",
          // The seeded slot has no bytes (status pending): attaching it is refused (ACA-229).
          photoRef: null,
          validFrom: localDate(ctx.now, -1),
          validUntil: null,
          days: null,
        },
        sara,
      ));
    const code = await safety.issuePickupCode(
      {
        idempotencyKey: ctx.key("care-pickup-code", "aunt"),
        athleteId: layla.athleteId,
        authorisationId: aunt.id,
      },
      sara,
    );
    // The digits exist only on the issuing response; the coach types them at the gate.
    const out = await safety.verifyPickup(
      {
        idempotencyKey: ctx.key("care-pickup-verify", "aunt"),
        eventId: session.id,
        athleteId: layla.athleteId,
        presented: { kind: "code", code: code.code },
      },
      lina,
    );
    return `session started, pickup ${out.outcome}`;
  });

  // --- 5. incidents + return-to-play --------------------------------------------------------
  let concussionIncident: string | null = null;
  const concussed = otherU10[0];
  await block("incidents", async () => {
    if (!concussed || !adam) throw new Error("no U10 athletes for incidents");
    const { incidents } = await safety.adminIncidents(owner);
    // Any concussion report: the U10 roster order can change between runs (transfers).
    const existing = incidents.find((i) => i.suspectedConcussion);
    if (existing) {
      concussionIncident = existing.id;
      return null;
    }
    const occurred = new Date(ctx.now.getTime() - 5 * DAY);
    occurred.setUTCHours(13, 40, 0, 0); // 17:40 in Dubai
    const head = await safety.reportIncident(
      {
        idempotencyKey: ctx.key("care-incident", "concussion"),
        athleteId: concussed.athleteId,
        eventId: null,
        kind: "injury",
        occurredAt: occurred.toISOString(),
        location: "Downtown Sports Park, Pitch 1",
        bodyPart: "Head",
        description:
          "Clash of heads while contesting a header in the small-sided game. Dazed for a minute, no loss of consciousness.",
        firstAidGiven:
          "Removed from play, cold compress, observed for 30 minutes; parent collected.",
        suspectedConcussion: true,
        outcome: "Sent home with the concussion advice sheet; graduated return-to-play started.",
      },
      omar,
    );
    concussionIncident = head.id;
    await safety.advanceRtp(
      { idempotencyKey: ctx.key("care-rtp", "stage-1"), incidentId: head.id },
      omar,
    );
    await safety.recordRtpClearance(
      {
        idempotencyKey: ctx.key("care-rtp-clearance"),
        incidentId: head.id,
        clinician: "Dr. Leila Nasser, Mediclinic Al Wasl",
        reference: "MC-RTP-20419",
      },
      owner,
    );
    // A minor one for Adam, signed off by his mum.
    const occurredMinor = new Date(ctx.now.getTime() - 2 * DAY);
    occurredMinor.setUTCHours(13, 15, 0, 0);
    const graze = await safety.reportIncident(
      {
        idempotencyKey: ctx.key("care-incident", "graze"),
        athleteId: adam.athleteId,
        eventId: null,
        kind: "injury",
        occurredAt: occurredMinor.toISOString(),
        location: "Downtown Sports Park, Pitch 2",
        bodyPart: "Left knee",
        description: "Slipped during the passing drill and grazed his left knee on the turf.",
        firstAidGiven: "Cleaned and covered with a plaster.",
        suspectedConcussion: false,
        outcome: "Carried on training after a short break.",
      },
      omar,
    );
    await safety.signOffIncident(
      {
        idempotencyKey: ctx.key("care-incident-signoff", "graze"),
        incidentId: graze.id,
        agreed: true,
        comment: "Thanks for letting us know — he's fine.",
      },
      sara,
    );
    // Staff opening the report lands in the family's "who viewed" log.
    await safety.incident({ id: head.id }, daniel);
    return "2 incidents (RTP + sign-off)";
  });

  // --- 6. consents ---------------------------------------------------------------------------
  await block("consents", async () => {
    if (!adam || !layla) throw new Error("no demo children");
    const SETS: [string, string, boolean, string | null][] = [
      [adam.athleteId, "photo", true, null],
      [
        adam.athleteId,
        "medical_sharing",
        true,
        "Share with the on-duty coach and the academy nurse.",
      ],
      [layla.athleteId, "photo", true, null],
      [layla.athleteId, "video", false, "No video on social channels, please."],
      [layla.athleteId, "marketing", false, null],
    ];
    for (const [athleteId, kind, granted, note] of SETS)
      await safety.setConsent(
        {
          idempotencyKey: ctx.key("care-consent", athleteId.slice(-8), kind),
          athleteId,
          kind,
          granted,
          note,
        },
        sara,
      );
    return "consents";
  });

  // --- 7. a safeguarding concern: raised by a coach, triaged by the DSL ----------------------
  await block("safeguarding", async () => {
    if (!otherGirl) throw new Error("no U12 athlete for the concern");
    const queue = await safety.safeguardingCases(huda);
    const mine = [...queue.queue, ...queue.closed].find((c) => c.category === "welfare");
    let caseId = mine?.id ?? null;
    if (!caseId) {
      await safety.raiseConcern(
        {
          idempotencyKey: ctx.key("care-concern", "welfare"),
          athleteId: otherGirl.athleteId,
          category: "welfare",
          severity: "medium",
          summary:
            "Has arrived without lunch or water at the last three sessions and seemed very tired; mentioned looking after younger siblings in the evenings.",
        },
        daniel,
      );
      const again = await safety.safeguardingCases(huda);
      caseId = again.queue.find((c) => c.category === "welfare")?.id ?? null;
      if (!caseId) throw new Error("the raised case isn't in the DSL queue");
      await safety.updateSafeguardingCase(
        {
          idempotencyKey: ctx.key("care-case", "triage"),
          caseId,
          status: "triage",
          note: "Read the coach's account. Will speak to mum at Thursday pickup, no immediate risk.",
          assignTo: ctx.userId("huda@elite.academy") ?? null,
        },
        huda,
      );
    }
    // The DSL opening the case is logged (kept out of the family's view).
    await safety.safeguardingCase({ id: caseId }, huda);
    return mine ? null : "safeguarding case (triage)";
  });

  // --- 8. an emergency broadcast: acknowledged, then closed ----------------------------------
  await block("emergency", async () => {
    const { broadcasts } = await safety.emergencyBroadcasts(owner);
    if (broadcasts.length) return null;
    const { items } = await scheduling.events(
      {
        from: ctx.now.toISOString(),
        to: new Date(ctx.now.getTime() + 3 * DAY).toISOString(),
        teamId: team("U10 Boys").teamId,
      },
      owner,
    );
    const next = items
      .map((x) => x.event)
      .filter((e) => e.status === "scheduled")
      .slice(0, 1);
    if (!next.length) throw new Error("no upcoming U10 session to alert");
    const b = await safety.sendEmergencyBroadcast(
      {
        idempotencyKey: ctx.key("care-emergency", "heat"),
        kind: "weather",
        title: "Heat advisory — session moved indoors",
        message:
          "The heat index is above the safe limit. Today's U10 session moves to the indoor hall at the same time. Bring water.",
        eventIds: next.map((e) => e.id),
        cancelSessions: false,
      },
      owner,
    );
    // The hand-off runs in a job after the send answers (ACA-2190): wait until the demo's few
    // recipients were handed off, or the acknowledgement and the close would find an unsent alert.
    for (let i = 0; i < 60; i++) {
      const now = await safety.emergencyBroadcast({ id: b.id }, owner);
      if (now.handoffCompletedAt) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    await safety
      .acknowledgeEmergency(
        {
          idempotencyKey: ctx.key("care-emergency-ack", "sara"),
          broadcastId: b.id,
          status: "safe",
          note: "Got it, see you there.",
        },
        sara,
      )
      .catch(() => undefined); // Sara is a recipient only while Adam is on that session's roster.
    await safety.closeEmergencyBroadcast(
      { idempotencyKey: ctx.key("care-emergency-close", "heat"), id: b.id },
      owner,
    );
    return "emergency broadcast";
  });

  // --- 9. medical: card (guardian), profiles + clinical notes, injuries, clearances --------
  await block("medical", async () => {
    if (!adam || !layla) throw new Error("no demo children");
    const view = await medical.medicalProfile(
      { athleteId: adam.athleteId, reasonCode: "clearance_review" },
      noor,
    );
    if (view.profile?.immunisations.length) return null;

    // Saves name the version they replace (0 on a fresh record): read it, never assume it.
    const adamCard = await medical.medicalCard({ athleteId: adam.athleteId }, sara);
    await medical.updateMedicalCard(
      {
        idempotencyKey: ctx.key("care-card", "adam"),
        athleteId: adam.athleteId,
        expectedVersion: adamCard.card?.version ?? 0,
        allergies: [
          {
            name: "Peanuts",
            severity: "severe",
            action: "Antihistamine; adrenaline pen in his kit bag.",
          },
        ],
        conditions: [{ name: "Mild asthma", notes: "Blue inhaler before intense running." }],
        medications: ["Salbutamol inhaler (as needed)"],
        emergencyContacts: [
          { name: "Sara Al Mansoori", relationship: "Mother", phone: "+971 50 111 2233" },
          { name: "Khalid Al Mansoori", relationship: "Father", phone: "+971 50 444 5566" },
        ],
        bloodType: "O+",
      },
      sara,
    );

    const profile = async (athleteId: string, key: string, notes: string, withCard: boolean) => {
      const loaded = (
        await medical.medicalProfile({ athleteId, reasonCode: "clearance_review" }, noor)
      ).profile;
      return medical.updateMedicalProfile(
        {
          idempotencyKey: ctx.key("care-profile", key),
          athleteId,
          expectedVersion: loaded?.version ?? 0,
          ...(withCard
            ? {
                expectedCardVersion: loaded?.cardVersion ?? 0,
                card: {
                  allergies: [],
                  conditions: [],
                  medications: [],
                  emergencyContacts: [
                    { name: "Sara Al Mansoori", relationship: "Mother", phone: "+971 50 111 2233" },
                  ],
                  bloodType: "A+",
                },
              }
            : {}),
          immunisations: [
            {
              name: "Tetanus booster",
              givenOn: localDate(ctx.now, -400),
              dueOn: localDate(ctx.now, 3250),
            },
            { name: "Influenza", givenOn: localDate(ctx.now, -330), dueOn: localDate(ctx.now, 25) },
          ],
          emergencyPlan: {
            summary:
              key === "adam"
                ? "Asthma attack or allergic reaction"
                : "Exercise-induced breathlessness",
            steps:
              key === "adam"
                ? [
                    "Stop activity, sit him upright.",
                    "Two puffs of the blue inhaler; repeat after 5 minutes if needed.",
                    "Signs of anaphylaxis: adrenaline pen, call 999, then a guardian.",
                  ]
                : [
                    "Stop activity and rest poolside.",
                    "Call a guardian if it doesn't settle in 10 minutes.",
                  ],
            hospital: "Mediclinic City Hospital",
          },
          clinicalNotes: notes,
        },
        noor,
      );
    };
    await profile(
      adam.athleteId,
      "adam",
      "Asthma well controlled. Reviewed inhaler technique with mum. Peanut allergy confirmed by allergist (2024).",
      false,
    );
    await profile(
      layla.athleteId,
      "layla",
      "Pre-season screening normal. Occasional shoulder tightness after long sets — monitor load.",
      true,
    );

    // Pre-participation clearances for the swimmers' screening.
    for (const r of [layla, zain].filter((x): x is NonNullable<typeof x> => !!x))
      await medical.recordClearance(
        {
          idempotencyKey: ctx.key("care-clearance-pre", r.athleteId.slice(-8)),
          athleteId: r.athleteId,
          kind: "pre_participation",
          outcome: "cleared",
          restrictions: null,
          issuedOn: localDate(ctx.now, -40),
          expiresOn: localDate(ctx.now, 325),
          reference: "PPE-2026-0" + (r === layla ? "14" : "15"),
        },
        noor,
      );

    // The concussion (open — the return-to-play plan is in progress).
    if (concussed)
      await medical.recordInjury(
        {
          idempotencyKey: ctx.key("care-injury", "concussion"),
          athleteId: concussed.athleteId,
          label: "Head — suspected concussion",
          occurredOn: localDate(ctx.now, -5),
          incidentId: concussionIncident,
        },
        noor,
      );
    // An ankle sprain, back with restrictions.
    if (otherGirl) {
      const v = await medical.recordInjury(
        {
          idempotencyKey: ctx.key("care-injury", "ankle"),
          athleteId: otherGirl.athleteId,
          label: "Left ankle sprain",
          occurredOn: localDate(ctx.now, -18),
          incidentId: null,
        },
        noor,
      );
      // ACA-3500: the write answers an acknowledgement; its `recordId` is the injury (same on a re-run).
      const open = v.recordId ? { id: v.recordId } : null;
      if (open)
        await medical.recordClearance(
          {
            idempotencyKey: ctx.key("care-clearance-rtp", "ankle"),
            athleteId: otherGirl.athleteId,
            kind: "return_to_play",
            outcome: "cleared_with_restrictions",
            restrictions: "Strapping on; no full-contact tackling drills for one more week.",
            issuedOn: localDate(ctx.now, -1),
            expiresOn: null,
            reference: "PHYSIO-8812",
            injuryId: open.id,
          },
          noor,
        );
    }
    return "medical card, 2 profiles, 2 injuries, 3 clearances";
  });

  // --- 9b. the ankle sprain's recovery timeline (Noor): a treatment note, a coach-safe update ---
  await block("injury timeline", async () => {
    const rows = new Map(
      (await medical.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (rows.get("injury_entries") || !otherGirl) return null;
    const view = await medical.medicalProfile(
      { athleteId: otherGirl.athleteId, reasonCode: "injury_follow_up" },
      noor,
    );
    const ankle = view.injuries.find((i) => i.label === "Left ankle sprain");
    if (!ankle) throw new Error("the ankle sprain is missing (the medical block records it)");
    const entries = [
      {
        kind: "treatment",
        body: "Grade 1 lateral sprain. RICE for 72 h, then balance and band work three times a week.",
        on: -16,
      },
      {
        kind: "progress",
        body: "Pain-free jogging and cutting; strapped for contact drills this week.",
        on: -2,
      },
    ];
    for (const e of entries)
      await medical.addInjuryEntry(
        {
          idempotencyKey: ctx.key("care-injury-entry", ankle.id, e.kind),
          injuryId: ankle.id,
          kind: e.kind,
          body: e.body,
          fileId: null,
          enteredOn: localDate(ctx.now, e.on),
        },
        noor,
      );
    return "2 injury timeline entries";
  });

  // --- 10. documents: Sara signs the photo-consent request ----------------------------------
  await block("signature", async () => {
    if (!adam) throw new Error("no demo child");
    const mine = await documents.signatureRequests({}, sara);
    if (mine.requests.some((r) => r.effectiveStatus === "signed")) return null;
    let request = mine.requests.find((r) => r.effectiveStatus === "pending");
    if (!request) {
      // The seeded request went to another family: send the same form to Adam's guardians.
      const { templates } = await documents.documentTemplates({}, owner);
      const photo = templates.find((t) => t.title === "Photo and video consent");
      if (!photo) throw new Error("no photo-consent template");
      // documents learns Adam's guardians from people's events: until they land the send skips
      // him ("No guardian on record"), so send again (a fresh key per try; a second request is
      // refused as "Already waiting") until Sara has hers. Bounded: 30 tries, 2 s apart.
      let last = "";
      for (let i = 0; i < 30 && !request; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, 2_000));
        const res = await documents.sendForSignature(
          {
            idempotencyKey: ctx.key("care-sig-request", `adam-${i}`),
            templateId: photo.id,
            athleteIds: [adam.athleteId],
            dueOn: localDate(ctx.now, 14),
          },
          owner,
        );
        const mineNow = (await documents.signatureRequests({}, sara)).requests;
        request = mineNow.find((r) => r.effectiveStatus === "pending");
        if (!request && res.skipped.some((x) => x.reason === "Already waiting for a signature")) {
          // An open request for Adam went out before Sara's guardian link reached documents
          // (it names only the other signers): withdraw it so the next try reaches her.
          const open = (
            await documents.signatureRequests(
              { templateId: photo.id, athleteId: adam.athleteId },
              owner,
            )
          ).requests.filter(
            (r) =>
              r.effectiveStatus === "pending" && !r.signerUserIds.includes(sara.authData.userID),
          );
          for (const r of open)
            await documents.cancelSignatureRequest(
              { idempotencyKey: ctx.key("care-sig-cancel", r.id), requestId: r.id },
              owner,
            );
        }
        last = `sent to ${res.sent.map((r) => r.signerUserIds.join("+")).join(",") || "none"}; skipped: ${res.skipped.map((x) => x.reason).join(",") || "none"}; Sara has: ${mineNow.map((r) => r.effectiveStatus).join(",") || "none"}`;
      }
      if (!request) throw new Error(`no pending signature request for Sara (${last})`);
    }
    if (!request) throw new Error("no pending signature request for Sara");
    await documents.signDocument(
      {
        idempotencyKey: ctx.key("care-sign", request.id),
        requestId: request.id,
        typedName: "Sara Al Mansoori",
        drawnSvgPath: SIGNATURE_PATH,
        agreed: true,
        deviceHint: "demo-iphone-safari",
      },
      sara,
    );
    return "e-signature";
  });

  // --- 11. messaging --------------------------------------------------------------------------
  await block("messaging", async () => {
    if (!adam) throw new Error("no demo child");
    const inbox = await messaging.messageInbox({}, daniel);
    const subject = "Adam — passport photo for the tournament";
    if (!inbox.threads.some((t) => t.subject === subject)) {
      const t = await messaging.startThread(
        {
          idempotencyKey: ctx.key("care-thread", "adam"),
          subject,
          userIds: [user("sara@elite.academy"), user("khalid@elite.academy")],
          athleteId: adam.athleteId,
          body: "Hi both — the league needs a passport-style photo of Adam by Thursday for his player card.",
        },
        daniel,
      );
      const reply = await messaging.sendMessage(
        {
          idempotencyKey: ctx.key("care-msg", "adam-reply"),
          threadId: t.id,
          body: "Thanks coach, I'll upload one tonight.",
        },
        sara,
      );
      const offPlatform = await messaging.sendMessage(
        {
          idempotencyKey: ctx.key("care-msg", "adam-whatsapp"),
          threadId: t.id,
          body: "Easier if you just send it to my personal WhatsApp — +971 50 000 0000.",
        },
        daniel,
      );
      // Sara tidies her own view; Khalid reports the off-platform request to the DSL.
      await messaging.hideMessage(
        { idempotencyKey: ctx.key("care-hide", "adam-reply"), messageId: reply.id },
        sara,
      );
      await messaging.reportMessage(
        {
          idempotencyKey: ctx.key("care-report", "adam-whatsapp"),
          messageId: offPlatform.id,
          note: "The coach asked us to move to his personal WhatsApp — is that allowed?",
          athleteId: adam.athleteId,
        },
        khalid,
      );
    }

    return "coach ↔ guardians thread";
  });

  // Coach ↔ athlete (15): the guardian is copied in automatically.
  await block("messaging (athlete)", async () => {
    if (zain) {
      const linaInbox = await messaging.messageInbox({}, lina);
      const subject2 = "Regional gala — 200m freestyle";
      const zainUser = ctx.userId("zain@student.elite.academy");
      if (zainUser && !linaInbox.threads.some((t) => t.subject === subject2)) {
        // Contacts come from read models that events fill: retry "person not found" for up to a
        // minute (a loaded CI runner delivered them after the earlier 20 s window).
        const start = () =>
          messaging.startThread(
            {
              idempotencyKey: ctx.key("care-thread", "zain"),
              subject: subject2,
              userIds: [zainUser],
              athleteId: zain.athleteId,
              body: "Zain, you're entered in the 200m free at the regional gala. Taper starts Monday.",
            },
            lina,
          );
        let t2 = await start().catch((e) => e);
        for (let i = 0; i < 30 && t2 instanceof Error; i++) {
          await new Promise((r) => setTimeout(r, 2_000));
          t2 = await start().catch((e) => e);
        }
        if (t2 instanceof Error) throw t2;
        await messaging.sendMessage(
          {
            idempotencyKey: ctx.key("care-msg", "zain-reply"),
            threadId: t2.id,
            body: "Great, thanks coach! Should I skip Wednesday dryland?",
          },
          ctx.as("zain@student.elite.academy", [
            ["athlete", team("Advanced Swim Squad").scopePath],
          ]),
        );
      }
    }
    return zain ? "coach ↔ athlete thread" : null;
  });

  // Lina answers Zain, fixes a typo inside the edit window (the original is kept), Zain reacts.
  await block("messaging (edit, reaction)", async () => {
    const rows = new Map(
      (await messaging.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (rows.get("message_edits") && rows.get("message_reactions")) return null;
    const thread = (await messaging.messageInbox({}, lina)).threads.find(
      (t) => t.subject === "Regional gala — 200m freestyle",
    );
    if (!thread) throw new Error("the coach ↔ athlete thread is missing");
    const answer = await messaging.sendMessage(
      {
        idempotencyKey: ctx.key("care-msg", "zain-answer"),
        threadId: thread.id,
        body: "Yes, skip Wednesday dryland and rest. See you Thurday at 6.",
      },
      lina,
    );
    await messaging.editMessage(
      {
        idempotencyKey: ctx.key("care-edit", "zain-answer"),
        messageId: answer.id,
        body: "Yes, skip Wednesday dryland and rest. See you Thursday at 6.",
      },
      lina,
    );
    await messaging.reactToMessage(
      {
        idempotencyKey: ctx.key("care-react", "zain-answer"),
        messageId: answer.id,
        emoji: "👍",
        on: true,
      },
      ctx.as("zain@student.elite.academy", [["athlete", team("Advanced Swim Squad").scopePath]]),
    );
    return "1 edited message, 1 reaction";
  });

  // Khalid opens the coach's thread (read marks: the first time he read each message).
  await block("messaging (read marks)", async () => {
    const rows = new Map(
      (await messaging.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (rows.get("message_reads")) return null;
    const thread = (await messaging.messageInbox({}, khalid)).threads.find(
      (t) => t.subject === "Adam — passport photo for the tournament",
    );
    if (!thread) throw new Error("the coach ↔ guardians thread is missing");
    await messaging.messageThread({ threadId: thread.id }, khalid);
    return "read marks";
  });

  if (failures.length) throw new Error(failures.join("; "));
  return `care: ${done.join(", ") || "already seeded"}`;
};
