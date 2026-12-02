import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { identity } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { currentRegion } from "#lib/env-config";
import { guard } from "#lib/errors";
import { requireEnrolledSecondFactor } from "#lib/step-up";
import {
  loadViewer,
  visibleAthlete,
  type Viewer,
  type ViewerKind,
} from "../services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";
import {
  enrollmentWire,
  loadBundle,
  teamRefWire,
  type Bundle,
  timelineOf,
  viewerParts,
} from "../services/views.service";
import type {
  AthleteWire,
  ConsentSummaryWire,
  DocumentViewWire,
  EnrollmentWire,
  GuardianViewWire,
  TeamRefWire,
  TimelineEntryWire,
} from "../../people/functions/wire.function";

/*
 * Settings → Data & privacy → Data export (BL 2.6 DSAR, S.11): everything people holds about one
 * athlete, as one JSON document the academy hands to the person who asked — the record (with
 * medical notes), every enrollment past and present, guardians with their contact details and
 * custody notes, consents, document records (numbers masked, as on every read) and the history.
 * The academy's data controller decides (`settings.tenant.edit` on the academy); each export is
 * audited as `record.exported` and shows in the family's access log.
 */

export interface AthleteDataExportWire {
  generatedAt: string;
  /** Where the academy holds this data (ADR 0046): this cell's region id, e.g. `uae`. */
  dataRegion: string;
  athlete: AthleteWire;
  enrollments: (EnrollmentWire & { team: TeamRefWire })[];
  guardians: GuardianViewWire[];
  consents: ConsentSummaryWire;
  documents: DocumentViewWire[];
  timeline: TimelineEntryWire[];
}

/** One athlete's export from a loaded bundle (also the account export's per-child part). */
export function athleteExportOf(
  b: Bundle,
  athleteId: string,
  v: Viewer,
  /** Whose export it is: the academy's (`staff`, complete) or a member's own request. */
  kind: ViewerKind = "staff",
): AthleteDataExportWire {
  const parts = viewerParts(b, athleteId, kind, v, new Date(), true);
  return {
    generatedAt: new Date().toISOString(),
    // A cell holds only its own region's academies (ADR 0046), so this is the academy's region.
    dataRegion: currentRegion().id,
    athlete: parts.athlete,
    enrollments: b.enrollments
      .filter((e) => e.athleteId === athleteId)
      .map((e) => ({ ...enrollmentWire(e), team: teamRefWire(b.teams.get(e.teamId), e.teamId) })),
    guardians: parts.guardians,
    consents: parts.consents,
    documents: parts.documents,
    timeline: timelineOf(b, athleteId, { withoutReasons: kind === "self" }),
  };
}

/** `POST /people/athletes/:id/data-export` */
export const athleteDataExport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/athletes/:id/data-export",
  },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<AthleteDataExportWire> =>
    guard(async () => {
      const a = tenantCaller();
      const root = a.grantedPaths[0]?.split(".")[0] ?? null;
      requirePermission(a, "settings.tenant.edit", root);
      // Row 20.7: an export needs a passkey or two-step verification on the account.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      const out = await withTenant(await getOrm(), a, async (em) => {
        const v = await loadViewer(em, a);
        const { athlete } = await visibleAthlete(em, v, req.id);
        const b = await loadBundle(em, [athlete.id], { history: true });
        return {
          scopePath: athlete.scopePath,
          name: `${athlete.firstName} ${athlete.lastName}`.trim(),
          wire: athleteExportOf(b, athlete.id, v),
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
