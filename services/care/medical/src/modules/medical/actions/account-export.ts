import { fromPublicId, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { api } from "encore.dev/api";
import { safety } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { recordAudit } from "../functions/audit-publish";
import { CardRow, ProfileRow, type Card } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { CardFieldsWire } from "../functions/wire";

/*
 * The account data export's part from medical (spec 057 V.30): for one academy, the medical card
 * and profile (immunisations, emergency plan) of each athlete the member guards, and of the
 * member's own athlete record. Never clinical notes, injuries or clearances: those are staff
 * records (the clinical notes table sits behind a restrictive RLS policy this path never opens).
 * Called by identity's export job only, for the member's own request; tenant and user come from
 * the job (never a client). Athlete links come from safety's care read model (`guardedBy`), so a
 * guardian whose link ended gets nothing. Every athlete exported is audited as `record.exported`,
 * so it shows in the family's access log, deduped by identity's export id on redelivery.
 */

type Profile = InferEntity<typeof ProfileRow>;

export interface AccountMedicalExportWire {
  athletes: {
    athleteId: string;
    athleteName: string;
    /** "self" for the member's own athlete record, otherwise "guardian". */
    relation: "self" | "guardian";
    card: (CardFieldsWire & { updatedAt: string }) | null;
    profile: {
      immunisations: unknown[];
      emergencyPlan: unknown | null;
      updatedAt: string;
    } | null;
  }[];
}

export const accountExportInternal = api(
  { expose: false, method: "POST", path: "/internal/medical/account-export" },
  async (req: {
    tenantId: string;
    userId: string;
    /** identity's export id: dedupes the audit entries when the job is redelivered. */
    exportId: string;
  }): Promise<AccountMedicalExportWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("user", req.userId);
      // The member themself, with no grants: no staff permission is ever used here.
      const a = {
        ...authAs({ tenantID: req.tenantId, userID: req.userId, name: "Account data export" }),
        tenantID: req.tenantId,
      };
      const ctx = await safety.careContext({ guardedBy: req.userId }, { authData: a });
      const mine = ctx.athletes.filter(
        (x) => x.guardianUserIds.includes(req.userId) || x.athleteUserId === req.userId,
      );
      const ids = mine.map((x) => x.id);
      const out = ids.length
        ? await withTenant(await getOrm(), a, async (em) => {
            const where = { athleteId: { $in: ids as never[] } };
            const cards = new Map(
              (await em.find(CardRow, where)).map((c) => [c.athleteId as string, c]),
            );
            const profiles = new Map(
              (await em.find(ProfileRow, where)).map((x) => [x.athleteId as string, x]),
            );
            return { cards, profiles };
          })
        : { cards: new Map<string, Card>(), profiles: new Map<string, Profile>() };
      for (const x of mine)
        await recordAudit(a, req.tenantId, {
          action: "record.exported",
          scopePath: x.scopePath,
          target: {
            type: "medical_profile",
            id: x.id,
            label: x.firstName,
            athleteId: x.id,
          },
          reason: "Account data export requested by the member",
          idempotencyKey: `account-export:${req.exportId}:${x.id}`,
          dedupeKey: `account-export:${req.exportId}:medical:${x.id}`,
        });
      return {
        athletes: mine.map((x) => {
          const c = out.cards.get(x.id);
          const p = out.profiles.get(x.id);
          return {
            athleteId: x.id,
            athleteName: `${x.firstName} ${x.lastName}`.trim(),
            relation: x.guardianUserIds.includes(req.userId)
              ? ("guardian" as const)
              : ("self" as const),
            card: c
              ? {
                  allergies: c.allergies as never,
                  conditions: c.conditions as never,
                  medications: [...c.medications],
                  emergencyContacts: c.emergencyContacts as never,
                  bloodType: c.bloodType ?? null,
                  updatedAt: new Date(c.updatedAt).toISOString(),
                }
              : null,
            profile: p
              ? {
                  immunisations: [...p.immunisations],
                  emergencyPlan: p.emergencyPlan ?? null,
                  updatedAt: new Date(p.updatedAt).toISOString(),
                }
              : null,
          };
        }),
      };
    }),
);
