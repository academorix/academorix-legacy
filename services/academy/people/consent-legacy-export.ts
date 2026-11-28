import { CONSENT_KINDS, type ConsentBasis } from "@academorix/domain";
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { safety } from "~encore/clients";

import { guard } from "../../lib/errors";
import { authAs } from "../../lib/synthetic-auth";
import { CENTRE_KIND, mirrorDecision, type MirroredKind } from "./consent-mirror";
import { publishAthleteUpdated } from "./core";
import { ConsentLegacyExportRow, GuardianLinkRow, GuardianRow } from "./entities";
import { getOrm } from "./orm";

/*
 * ACA-2584 (CTO ruling, FIG-88): one source of truth for photo consent (the Consent Centre), and
 * the duplicate migrated without losing history and without inventing a guardian signer.
 *
 * Once per academy this hands people's old consent decisions to the Consent Centre
 * (`safety.importLegacyConsents`) and mirrors them here:
 *
 * - a decision the linked guardian recorded themself → `person` (theirs, at its original time);
 * - a decision anyone else recorded (staff on the guardian's behalf, the register flow, the
 *   guardian import) → `paper_legacy`: "paper form on file — legacy, no form attached", the
 *   recorder as the attester, flagged for the guardian to confirm or withdraw;
 * - a guest visit's desk ticks (photo, emergency treatment) → `paper_legacy` (`legacy_guest`).
 *
 * people `photo` maps to Consent Centre `photo` only (never `video`), `medical` to
 * `emergency_treatment`, `transport` to `transport`: nothing is widened. The link columns stay as
 * read-only history. Idempotent: safety keys each decision (`sourceRef`), the mirror keeps the
 * newer decision, and an academy is marked done only when safety took every row.
 */

const TENANTS_PER_RUN = 50;
const CHUNK = 500;

export interface LegacyRow {
  sourceRef: string;
  athleteId: string;
  kind: MirroredKind;
  granted: boolean;
  at: string;
  byUserId: string;
  byName: string;
  basis: "person" | "paper_legacy";
  source: "legacy_people_link" | "legacy_guest";
}

type StoredLog = Record<string, { by?: string | null; at?: string | null; byName?: string | null }>;

/**
 * The legacy rows of one guardian link (pure): only kinds with a recorded decision, the guardian's
 * own as `person`, anyone else's as `paper_legacy`. A decision with no recorder is left out: it
 * can't be attributed, and it is never given to the guardian.
 */
export function linkLegacyRows(link: {
  athleteId: string;
  userId: string;
  guardianName: string;
  consents: Record<string, boolean>;
  consentLog: StoredLog;
}): LegacyRow[] {
  return CONSENT_KINDS.flatMap((k) => {
    const log = link.consentLog[k];
    if (!log?.at || !log.by) return [];
    const own = log.by === link.userId;
    return [
      {
        sourceRef: `link:${link.athleteId}:${link.userId}:${k}:${log.at}`,
        athleteId: link.athleteId,
        kind: CENTRE_KIND[k],
        granted: link.consents[k] === true,
        at: log.at,
        byUserId: log.by,
        byName: log.byName ?? (own ? link.guardianName : "Academy staff"),
        basis: own ? ("person" as const) : ("paper_legacy" as const),
        source: "legacy_people_link" as const,
      },
    ];
  });
}

/** A guest visit's desk ticks (pure): always staff, so always `paper_legacy`. */
export function guestLegacyRows(g: {
  athleteId: string;
  createdBy: string;
  createdAt: string;
  photo: boolean;
  medical: boolean;
}): LegacyRow[] {
  const row = (kind: MirroredKind): LegacyRow => ({
    sourceRef: `guest:${g.athleteId}:${kind}`,
    athleteId: g.athleteId,
    kind,
    granted: true,
    at: g.createdAt,
    byUserId: g.createdBy,
    byName: "Academy staff",
    basis: "paper_legacy",
    source: "legacy_guest",
  });
  return [...(g.photo ? [row("photo")] : []), ...(g.medical ? [row("emergency_treatment")] : [])];
}

/** The current answer per athlete and kind among legacy rows (pure): the latest wins. */
export function latestLegacy(rows: readonly LegacyRow[]): LegacyRow[] {
  const best = new Map<string, LegacyRow>();
  for (const r of rows) {
    const key = `${r.athleteId}:${r.kind}`;
    const cur = best.get(key);
    if (!cur || r.at >= cur.at) best.set(key, r);
  }
  return [...best.values()];
}

/** Hand one academy's legacy decisions over. Exported for tests. */
export async function exportTenantConsents(
  tenantId: string,
): Promise<{ rows: number; imported: number; done: boolean }> {
  const orm = await getOrm();
  const rows = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const links = await em.find(GuardianLinkRow, {});
    const names = new Map(
      (
        await em.find(GuardianRow, {
          userId: { $in: [...new Set(links.map((l) => l.userId))] },
        })
      ).map((g) => [g.userId, `${g.firstName} ${g.lastName}`.trim()]),
    );
    const guests = await em.execute<
      {
        athlete_id: string;
        created_by: string;
        created_at: Date;
        consent_photo: boolean;
        consent_medical: boolean;
      }[]
    >(
      `SELECT athlete_id::text AS athlete_id, created_by::text AS created_by, created_at,
              consent_photo, consent_medical
         FROM guest_visits
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND (consent_photo OR consent_medical)`,
    );
    return [
      ...links.flatMap((l) =>
        linkLegacyRows({
          athleteId: l.athleteId,
          userId: l.userId,
          guardianName: names.get(l.userId) ?? "A guardian",
          consents: l.consents,
          consentLog: l.consentLog,
        }),
      ),
      ...guests.flatMap((g) =>
        guestLegacyRows({
          athleteId: toPublicId("athlete", g.athlete_id),
          createdBy: toPublicId("user", g.created_by),
          createdAt: new Date(g.created_at).toISOString(),
          photo: g.consent_photo,
          medical: g.consent_medical,
        }),
      ),
    ];
  });
  // The mirror first, so people's readers show the honest basis at once.
  const current = latestLegacy(rows);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    for (const r of current)
      await mirrorDecision(em, tenantId, r.athleteId, r.kind, {
        granted: r.granted,
        basis: r.basis satisfies ConsentBasis,
        decidedAt: r.at,
        byUser: r.basis === "person" ? r.byUserId : null,
      });
  });
  for (const athleteId of new Set(current.map((r) => r.athleteId)))
    await publishAthleteUpdated(tenantId, athleteId);
  const authData = authAs({ tenantID: tenantId, name: "Consent hand-over" });
  let imported = 0;
  let missing = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const out = await safety.importLegacyConsents({ rows: rows.slice(i, i + CHUNK) }, { authData });
    imported += out.imported;
    missing += out.missingAthletes;
  }
  // An athlete safety doesn't know yet (its sync is behind) is tried again on the next run.
  const done = missing === 0;
  if (done)
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      em.create(ConsentLegacyExportRow, {
        tenantId,
        exportedAt: new Date(),
        rowCount: rows.length,
      });
      await em.flush();
    });
  else warn("legacy consent hand-over waits for safety", { tenantId, missing, rows: rows.length });
  return { rows: rows.length, imported, done };
}

/** Internal: the cron's endpoint (academies whose old decisions are not handed over yet). */
export const exportLegacyConsents = api(
  { expose: false, method: "POST", path: "/internal/people/consent-legacy-export" },
  async (): Promise<{ tenants: number; failed: number }> =>
    guard(async () => {
      const tenants = await withGlobal(await getOrm(), (em) =>
        em.execute<{ consent_legacy_export_tenants: string }[]>(
          `SELECT consent_legacy_export_tenants(?::int)`,
          [TENANTS_PER_RUN],
        ),
      );
      let failed = 0;
      for (const t of tenants) {
        const tenantId = toPublicId("tenant", t.consent_legacy_export_tenants);
        try {
          await exportTenantConsents(tenantId);
        } catch (e) {
          failed++;
          // Ids and the error class only: never a name or a consent value.
          error("legacy consent hand-over failed", {
            tenantId,
            errorClass: e instanceof Error ? e.constructor.name : typeof e,
          });
        }
      }
      return { tenants: tenants.length, failed };
    }),
);

export const _consentLegacyExport = new CronJob("people-consent-legacy-export", {
  title: "Hand staff-recorded consents to the Consent Centre as legacy paper records (once each)",
  every: "5m",
  endpoint: exportLegacyConsents,
});
