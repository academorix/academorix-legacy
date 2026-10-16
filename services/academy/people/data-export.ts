import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { loadViewer, visibleAthlete } from "./access";
import { recordAudit } from "./audit-publish";
import { getOrm } from "./orm";
import {
  athleteWire,
  consentSummary,
  documentViews,
  enrollmentWire,
  guardianViews,
  loadBundle,
  teamRefWire,
  timelineOf,
} from "./views";
import type {
  AthleteWire,
  ConsentSummaryWire,
  DocumentViewWire,
  EnrollmentWire,
  GuardianViewWire,
  TeamRefWire,
  TimelineEntryWire,
} from "./wire";

/*
 * Settings → Data & privacy → Data export (BL 2.6 DSAR, S.11): everything people holds about one
 * athlete, as one JSON document the academy hands to the person who asked — the record (with
 * medical notes), every enrollment past and present, guardians with their contact details and
 * custody notes, consents, document records (numbers masked, as on every read) and the history.
 * The academy's data controller decides (`settings.tenant.edit` on the academy); each export is
 * audited as `record.exported` and shows in the family's access log. It keeps working while the
 * academy is read-only, closing included (docs/policies/tenant-erasure.md).
 */

export interface AthleteDataExportWire {
  generatedAt: string;
  athlete: AthleteWire;
  enrollments: (EnrollmentWire & { team: TeamRefWire })[];
  guardians: GuardianViewWire[];
  consents: ConsentSummaryWire;
  documents: DocumentViewWire[];
  timeline: TimelineEntryWire[];
}

/** `POST /people/athletes/:id/data-export` */
export const athleteDataExport = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/people/athletes/:id/data-export",
    // READ_ONLY_EXEMPT (lib/read-only.ts): an export writes nothing but its audit record, and a
    // closing academy must keep it available for its whole grace period (tenant-erasure policy).
    tags: ["read-only-exempt"],
  },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<AthleteDataExportWire> =>
    guard(async () => {
      const a = tenantCaller();
      const root = a.grantedPaths[0]?.split(".")[0] ?? null;
      requirePermission(a, "settings.tenant.edit", root);
      const out = await withTenant(await getOrm(), a, async (em) => {
        const v = await loadViewer(em, a);
        const { athlete } = await visibleAthlete(em, v, req.id);
        const b = await loadBundle(em, [athlete.id], { history: true });
        return {
          scopePath: athlete.scopePath,
          name: `${athlete.firstName} ${athlete.lastName}`.trim(),
          wire: {
            generatedAt: new Date().toISOString(),
            athlete: athleteWire(athlete),
            enrollments: b.enrollments
              .filter((e) => e.athleteId === athlete.id)
              .map((e) => ({
                ...enrollmentWire(e),
                team: teamRefWire(b.teams.get(e.teamId), e.teamId),
              })),
            guardians: guardianViews(b, athlete.id),
            consents: consentSummary(b, athlete.id),
            documents: documentViews(b, athlete.id, v),
            timeline: timelineOf(b, athlete.id),
          },
        };
      });
      await recordAudit(a, a.tenantID, {
        action: "record.exported",
        scopePath: out.scopePath,
        target: { type: "athlete", id: req.id, label: out.name, athleteId: req.id },
        reason: "Data subject access request",
        idempotencyKey: req.idempotencyKey,
      });
      return out.wire;
    }),
);
