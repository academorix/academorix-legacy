import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { safety } from "~encore/clients";

import { guard } from "../../lib/errors";
import { authAs } from "../../lib/synthetic-auth";
import { auditRead, decide, profileView } from "./api";
import { medicalAccessed } from "./events";
import type {
  CardFieldsWire,
  ClearanceViewWire,
  EmergencyPlanWire,
  ImmunisationWire,
  InjuryEntryWire,
  InjuryWire,
  MedicalProfileAccessWire,
  StatusWire,
} from "./wire";

/*
 * The account data export's part from medical (spec 057 V.30) — special category. For one
 * academy, the medical profile of each child the member guards (or their own, as an adult
 * athlete) exactly as the family may see it: card, immunisations, emergency plan, status,
 * clearances and injuries — never clinical notes (`medicalProfileAccess` gives guardians
 * `clinical: false`; the field is also dropped here). Anyone else asked for (a child they no
 * longer guard) is skipped. Every read is audited as `record.viewed` and reaches the family's
 * "who viewed my child's data" log, so a co-guardian sees the export. Called by identity's
 * export job only; tenant and user come from that job, the athlete ids from people's export.
 */

export interface AccountMedicalAthleteWire {
  athleteId: string;
  athleteName: string;
  access: MedicalProfileAccessWire;
  /** The family's view: never clinical notes. */
  profile: {
    card: CardFieldsWire;
    immunisations: ImmunisationWire[];
    emergencyPlan: EmergencyPlanWire | null;
  } | null;
  status: StatusWire;
  clearance: string;
  clearances: ClearanceViewWire[];
  injuries: InjuryWire[];
  injuryEntries: InjuryEntryWire[];
}

export interface AccountMedicalExportWire {
  athletes: AccountMedicalAthleteWire[];
}

export const accountExportInternal = api(
  { expose: false, method: "POST", path: "/internal/medical/account-export" },
  async (req: {
    tenantId: string;
    userId: string;
    exportId: string;
    /** ath_… the member guards or is (from people's export); at most 100. */
    athleteIds: string[];
  }): Promise<AccountMedicalExportWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("user", req.userId);
      const ids = [...new Set(req.athleteIds)].slice(0, 100);
      for (const id of ids) fromPublicId("athlete", id);
      if (!ids.length) return { athletes: [] };
      const a = {
        ...authAs({ tenantID: req.tenantId, userID: req.userId, name: "Account data export" }),
        tenantID: req.tenantId,
      };
      const ctx = await safety.careContext({ athleteIds: ids }, { authData: a });
      const out: AccountMedicalAthleteWire[] = [];
      for (const x of ctx.athletes) {
        const guardian = x.guardianUserIds.includes(req.userId);
        if (!guardian && x.athleteUserId !== req.userId) continue;
        const access = await decide(a, x, {});
        if (access.scope !== "full") continue;
        await auditRead(a, x, access, "medical_profile", "Account data export");
        await medicalAccessed.publish({
          version: 1,
          dedupeKey: `account-export:${req.exportId}:${x.id}`,
          tenantId: req.tenantId,
          athleteId: x.id,
          actorUserId: req.userId,
          actorName: ctx.people.find((p) => p.userId === req.userId)?.name ?? "A family member",
          actorRole: guardian ? "guardian" : "athlete",
          reason: "Account data export",
          eventId: null,
          occurredAt: new Date().toISOString(),
        });
        const {
          profile,
          canEditProfile: _e,
          canManageClearances: _m,
          ...rest
        } = await profileView(a, x, access);
        out.push({
          ...rest,
          profile: profile
            ? {
                card: profile.card,
                immunisations: profile.immunisations,
                emergencyPlan: profile.emergencyPlan,
              }
            : null,
        });
      }
      return { athletes: out };
    }),
);
