import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { safety } from "~encore/clients";

import { guard } from "../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { guestLegacyRows, linkLegacyRows } from "./consent-legacy-rows";
import { minimiseGuestVisits } from "./guest-visit-minimise";
import { basisOf, isMirroredKind, mirrorDecision } from "./consent-mirror";
import { publishAthleteUpdated } from "../services/core.service";
import { GuardianLinkRow, GuardianRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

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
 * - a tick with no recorder (an old row with no log, or a log with no `by`) → `paper_legacy` too,
 *   with no attester named: it is never anyone's own decision and never dropped;
 * - a guest visit's desk ticks (photo, emergency treatment) → `paper_legacy` (`legacy_guest`).
 *
 * people `photo` maps to Consent Centre `photo` only (never `video`), `medical` to
 * `emergency_treatment`, `transport` to `transport`: nothing is widened. The link columns stay as
 * read-only history. Idempotent: safety keys each decision (`sourceRef`), the mirror keeps only
 * safety's resolved answer (never a raw row, D1/D2), and an academy is marked done only when safety
 * took every row.
 *
 * The answer per child and kind is merged protectively across guardians, exactly as the Consent
 * Centre reads it (`standingDecision`): a legacy staff yes never stands while any guardian's own
 * decision or any no is on record, so one guardian's own "no" beats a later desk yes on another
 * guardian's link (the old rule needed every link to say yes).
 */

const TENANTS_PER_RUN = 50;
const CHUNK = 500;
/** The most rows `safety.importLegacyConsents` takes in one call. */
const IMPORT_MAX = 1000;

/**
 * D-C (ACA-2584): the rows in chunks of about `size`, ordered by athlete and cut only between
 * athletes. safety resolves and announces each athlete's answer from the rows it holds after each
 * call, so an athlete split across two calls would be announced (and mirrored) once from part of
 * their history: a desk yes in the first chunk before the guardian's own no in the second. An
 * athlete with more rows than one call takes (`max`) is the only one ever split. Pure; exported
 * for tests.
 */
export function chunksByAthlete<R extends { athleteId: string }>(
  rows: readonly R[],
  size: number = CHUNK,
  max: number = IMPORT_MAX,
): R[][] {
  const groups = new Map<string, R[]>();
  for (const r of rows) {
    const g = groups.get(r.athleteId) ?? [];
    g.push(r);
    groups.set(r.athleteId, g);
  }
  const out: R[][] = [];
  let cur: R[] = [];
  for (const id of [...groups.keys()].sort()) {
    const g = groups.get(id) ?? [];
    if (cur.length > 0 && cur.length + g.length > size) {
      out.push(cur);
      cur = [];
    }
    if (g.length > max) {
      for (let i = 0; i < g.length; i += max) out.push(g.slice(i, i + max));
      continue;
    }
    cur.push(...g);
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

// The pure rules live in consent-legacy-rows.ts (people's readers use them before the hand-over).
export {
  guestLegacyRows,
  latestLegacy,
  linkLegacyRows,
  UNATTRIBUTED_NAME,
  type LegacyRow,
} from "./consent-legacy-rows";

/** Hand one academy's legacy decisions over. Exported for tests. */
export async function exportTenantConsents(
  tenantId: string,
): Promise<{ rows: number; imported: number; done: boolean }> {
  const orm = await getOrm();
  /** The guests whose desk ticks this run hands over (ACA-3017: cleared once the hand-over is done). */
  const guestAthleteIds: string[] = [];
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
    guestAthleteIds.push(...guests.map((g) => toPublicId("athlete", g.athlete_id)));
    return [
      ...links.flatMap((l) =>
        linkLegacyRows({
          athleteId: l.athleteId,
          userId: l.userId,
          guardianName: names.get(l.userId) ?? "A guardian",
          consents: l.consents,
          consentLog: l.consentLog,
          linkedAt: l.createdAt.toISOString(),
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
  // D1/D2: people never mirrors its own raw rows. safety takes them (idempotent per row), merges
  // them with the decisions it already has (a guardian's own no in the Consent Centre wins, R1)
  // and answers with the RESOLVED answer per athlete and kind (re-ask and grace included, R5);
  // only that is mirrored. A re-run gets the same answer back (a lapsed yes stays a no, a yes in
  // its grace keeps its end), so it writes nothing. Until then readers fall back to the frozen
  // links read the same way, never in force for development (`snapshotPhotoConsent`).
  const authData = authAs({ tenantID: tenantId, name: "Consent hand-over" });
  let imported = 0;
  let missing = 0;
  const changed = new Set<string>();
  for (const chunk of chunksByAthlete(rows)) {
    const out = await safety.importLegacyConsents({ rows: chunk }, { authData });
    imported += out.imported;
    missing += out.missingAthletes;
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      for (const st of out.states) {
        if (!isMirroredKind(st.kind) || st.at === null) continue;
        const wrote = await mirrorDecision(em, tenantId, st.athleteId, st.kind, {
          granted: st.inForce,
          inForceUntil: st.inForceUntil,
          basis: basisOf(st.basis),
          decidedAt: st.at,
          decisionsThrough: st.decisionsThrough ?? st.at,
          resolvedAt: st.resolvedAt,
          byUser: st.byUser,
          unattributed: st.unattributed,
          pendingPaper: st.pendingPaper,
        });
        if (wrote) changed.add(st.athleteId);
      }
    });
  }
  for (const athleteId of changed) await publishAthleteUpdated(tenantId, athleteId);
  // An athlete safety doesn't know yet (its sync is behind) is tried again on the next run.
  const done = missing === 0;
  // The academy is marked once and the first mark stands. A re-run (an overlapping cron run, a
  // retry after a crash between the import and the mark, a re-run the D2 rule says writes
  // nothing) never fails on it: a plain insert hit the primary key and made every later hand-over
  // of an academy that was already marked throw (r7, ACA-2630).
  if (done)
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `INSERT INTO consent_legacy_exports (tenant_id, exported_at, row_count)
         VALUES (?, now(), ?)
         ON CONFLICT (tenant_id) DO NOTHING`,
        [fromPublicId("tenant", tenantId), rows.length],
      ),
    );
  else warn("legacy consent hand-over waits for safety", { tenantId, missing, rows: rows.length });
  // ACA-3017 (flag care.consentDataMinimum): the hand-over is the record now; people keeps no
  // second copy of a guardian's answer on the guest visit. A failure here never undoes the
  // hand-over (it is marked): the ticks stay where they were, which is today's state.
  if (done)
    await minimiseGuestVisits(tenantId, guestAthleteIds).catch((e: unknown) =>
      warn("guest-visit tick clearing failed", {
        tenantId,
        errorClass: e instanceof Error ? e.constructor.name : typeof e,
      }),
    );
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
