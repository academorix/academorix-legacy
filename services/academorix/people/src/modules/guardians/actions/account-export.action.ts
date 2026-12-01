import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import type { Caller, Viewer } from "../../athletes/services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import {
  athleteExportOf,
  type AthleteDataExportWire,
} from "../../athletes/actions/data-export.action";
import { AthleteRow, GuardianLinkRow, GuardianRow } from "../../../database/entities/entities";
import { NO_SELF_ACCESS, ownLoginAgeReached } from "../../athletes/functions/self-access.function";
import { getOrm } from "../../../database/orm";
import { loadBundle } from "../../athletes/services/views.service";

/*
 * The account data export's part from people (spec 057 V.30): for one academy, what people holds
 * about a member — their own guardian contact record and, for each athlete they are (their own
 * record) or guard (an active link), the same document the academy's per-athlete export gives
 * (`athleteExportOf`). Called by identity only, for the member's own request; the tenant and
 * user come from identity's job (never a client). Each athlete exported is audited as
 * `record.exported`, so it shows in the family's access log like any other export.
 */

export interface AccountPeopleExportWire {
  guardian: { firstName: string; lastName: string; email: string; phone: string | null } | null;
  athletes: AthleteDataExportWire[];
}

export const accountExportInternal = api(
  { expose: false, method: "POST", path: "/internal/people/account-export" },
  async (req: {
    tenantId: string;
    userId: string;
    /** identity's export id: dedupes the audit entries when the job is redelivered. */
    exportId: string;
  }): Promise<AccountPeopleExportWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("user", req.userId);
      // The member themself, with no grants: documents read as the family sees them.
      const a: Caller = {
        ...authAs({ tenantID: req.tenantId, userID: req.userId, name: "Account data export" }),
        tenantID: req.tenantId,
      };
      const out = await withTenant(await getOrm(), a, async (em) => {
        const guardian = await em.findOne(GuardianRow, { userId: req.userId as never });
        const links = await em.find(GuardianLinkRow, {
          userId: req.userId as never,
          status: "active",
        });
        // An athlete who has left, or is under 13 (G-1), no longer reaches their record, in the export either.
        const linked = await em.findOne(AthleteRow, {
          userId: req.userId as never,
          status: { $nin: [...NO_SELF_ACCESS] },
        });
        const self = linked && ownLoginAgeReached(linked.dateOfBirth) ? linked : null;
        const ids = [
          ...new Set([...links.map((l) => l.athleteId as string), ...(self ? [self.id] : [])]),
        ];
        const v: Viewer = {
          a,
          childIds: new Set(links.map((l) => l.athleteId as string)),
          teamIds: new Set(),
          selfAthleteId: (self?.id as string | undefined) ?? null,
        };
        const b = ids.length ? await loadBundle(em, ids, { history: true }) : null;
        return {
          guardian: guardian
            ? {
                firstName: guardian.firstName,
                lastName: guardian.lastName,
                email: guardian.email,
                phone: guardian.phone ?? null,
              }
            : null,
          athletes: b
            ? ids
                .filter((id) => b.athletes.has(id))
                // The same relation `relationTo` gives: a guardian first, else the athlete.
                .map((id) => athleteExportOf(b, id, v, v.childIds.has(id) ? "guardian" : "self"))
            : [],
          scopes: b ? ids.map((id) => b.athletes.get(id)).filter((x) => !!x) : [],
        };
      });
      for (const athlete of out.scopes)
        await recordAudit(a, req.tenantId, {
          action: "record.exported",
          scopePath: athlete.scopePath,
          target: {
            type: "athlete",
            id: athlete.id,
            label: `${athlete.firstName} ${athlete.lastName}`.trim(),
            athleteId: athlete.id,
          },
          reason: "Account data export requested by the member",
          idempotencyKey: `account-export:${req.exportId}:${athlete.id}`,
        });
      return { guardian: out.guardian, athletes: out.athletes };
    }),
);
