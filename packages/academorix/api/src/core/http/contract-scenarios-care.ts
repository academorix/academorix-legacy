import type { Id } from "@academorix/domain";

import { newIdempotencyKey } from "../idempotency";
import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for the care lane (routes-care.ts): the medical card and profile, clinical
 * writes, safeguarding cases, staff credentials, one resolution case and an athlete's attendance
 * report. Spread into `SCENARIOS` (contract-scenarios.ts); recorded by
 * `SMOKE_SCENARIOS=coach-care-concern,owner-care,medical-care,family-medical smoke:http --record`,
 * replayed by `contract.test.ts`. Ids come from earlier reads.
 *
 * Writes are re-runnable and leave the world as they found it: the coach's concern is a new
 * case each run (the DSL rota — Reem in the dev seed, a separate `dsl` grant — reads it next);
 * the credential save re-saves a first-aid certificate; the guardian writes the card back
 * (adding themself as the emergency contact on a card that has none); medical staff record an injury and clear it in the same run (return to play).
 * No special-category value is invented here beyond those fake fixture values.
 */

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const CARE_SCENARIOS: readonly Scenario[] = [
  {
    // Before owner-care, so the DSL's queue has a case to open.
    name: "coach-care-concern",
    persona: "coach",
    async run(api, clock) {
      await api.me();
      const events = await api.events({
        view: "coach",
        from: new Date(clock.now - 7 * DAY).toISOString(),
        to: new Date(clock.now + 14 * DAY).toISOString(),
      });
      const team = await api.teamMedicalStatus(events[0]!.event.teamId!);
      return {
        raiseConcern: await api.raiseConcern({
          idempotencyKey: newIdempotencyKey(),
          athleteId: team[0]!.athleteId,
          category: "welfare",
          severity: "low",
          summary: "Seemed withdrawn at training and skipped the water break twice.",
        }),
      };
    },
  },
  {
    name: "family-medical",
    persona: "family",
    async run(api) {
      await api.me();
      const family = await api.familySafety();
      const athleteId = family.children[0]!.athleteId;
      const card = await api.medicalCard(athleteId);
      const c = card.card;
      // A case of their own to read back (a new one each run; owner-care reads it as staff).
      const opened = await api.openCase({
        idempotencyKey: newIdempotencyKey(),
        category: "billing",
        subject: "Receipt for the spring term",
        description: "Please send the receipt for the spring term membership again.",
      });
      return {
        medicalCard: card,
        medicalProfile: await api.medicalProfile(athleteId),
        ...(c && card.canEdit
          ? {
              updateMedicalCard: await api.updateMedicalCard({
                idempotencyKey: newIdempotencyKey(),
                athleteId,
                allergies: c.allergies,
                conditions: c.conditions,
                medications: c.medications,
                // The card needs one contact; a fresh backend card has none — the guardian (fake).
                emergencyContacts: c.emergencyContacts.length
                  ? c.emergencyContacts
                  : [
                      {
                        name: "Khalid Al Mansoori",
                        relationship: "Father",
                        phone: "+971 50 765 4321",
                      },
                    ],
                bloodType: c.bloodType,
                expectedVersion: c.version ?? 0,
              }),
            }
          : {}),
        resolutionCase: await api.resolutionCase(opened.id),
      };
    },
  },
  {
    name: "owner-care",
    persona: "owner",
    async run(api, clock) {
      await api.me();
      const queue = await api.safeguardingCases();
      const first = queue.queue[0] ?? queue.closed[0];
      const board = await api.credentialBoard();
      const staffRow = board.rows[0];
      const roster = await api.medicalRoster();
      const athleteId = roster.rows[0]!.athleteId;
      const cases = await api.adminCases();
      return {
        safeguardingCases: queue,
        ...(first
          ? {
              safeguardingCase: await api.safeguardingCase(first.id),
              updateSafeguardingCase: await api.updateSafeguardingCase({
                idempotencyKey: newIdempotencyKey(),
                caseId: first.id,
                note: "Spoke with the coach; monitoring at the next two sessions.",
              }),
            }
          : {}),
        credentialBoard: board,
        ...(staffRow
          ? {
              saveCredential: await api.saveCredential({
                idempotencyKey: newIdempotencyKey(),
                staffId: staffRow.staffId,
                kind: "first_aid",
                issuer: "Red Crescent",
                referenceLast4: "A1B2",
                issuedOn: isoDay(clock.now - 30 * DAY),
                expiresOn: isoDay(clock.now + 700 * DAY),
              }),
            }
          : {}),
        athleteAttendance: await api.athleteAttendance(athleteId, { period: "12w" }),
        ...(cases[0] ? { resolutionCase: await api.resolutionCase(cases[0].id) } : {}),
      };
    },
  },
  {
    name: "medical-care",
    persona: "medical",
    async run(api, clock) {
      await api.me();
      const roster = await api.medicalRoster();
      const athleteId = roster.rows[0]!.athleteId;
      const profile = await api.medicalProfile(athleteId, { reasonKind: "clearance_review" });
      const p = profile.profile;
      const saved = p
        ? await api.updateMedicalProfile({
            idempotencyKey: newIdempotencyKey(),
            athleteId,
            immunisations: p.immunisations,
            emergencyPlan: p.emergencyPlan,
            clinicalNotes: p.clinicalNotes,
            expectedVersion: p.version ?? 0,
          })
        : null;
      const label = "Ankle";
      const injured = await api.recordInjury({
        idempotencyKey: newIdempotencyKey(),
        athleteId,
        label,
        occurredOn: isoDay(clock.now - 2 * DAY),
      });
      // ACA-3500: a write answers an acknowledgement; its `recordId` is the injury it made.
      const open = injured.recordId ? { id: injured.recordId as Id<"injury"> } : null;
      return {
        medicalProfile: profile,
        ...(saved ? { updateMedicalProfile: saved } : {}),
        recordInjury: injured,
        ...(open
          ? {
              recordClearance: await api.recordClearance({
                idempotencyKey: newIdempotencyKey(),
                athleteId,
                kind: "return_to_play",
                outcome: "cleared",
                issuedOn: isoDay(clock.now - DAY),
                injuryId: open.id,
              }),
            }
          : {}),
      };
    },
  },
];
