import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";
import { safety } from "~encore/clients";

import { TOMBSTONE_UUID } from "#lib/tenant-erasure";
import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { publishStatus } from "../actions/api.action";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8; owner decision 21 Nov 2026,
 * ACA-2018), in every academy that holds medical rows for them. The split is by whose data it is:
 *
 *   THE ERASED USER IS A GUARDIAN (or any user who is not the athlete)
 *     KEPT       the child's medical card and profile (immunisations, emergency plan), the first-
 *                sign-in prompt, clinical notes, injuries, injury timeline, clearances: they are
 *                the child's data and the academy's duty of care.
 *     ANONYMISED the guardian's own user id on kept rows: `cards.updated_by`,
 *                `profiles.updated_by`, `card_prompts.answered_by` → the tombstone id.
 *
 *   THE ERASED USER IS AN ADULT ATHLETE (the athlete themself, 18 or over)
 *     ERASED     their medical card (allergies, conditions, medication, blood type, emergency
 *                contacts), their profile (immunisations, emergency plan) and the card prompt.
 *     KEPT       clinical notes, injuries (+ their timeline) and clearances, under a recorded
 *                legal hold (`LEGAL_HOLD_CLINICAL`): the audit event carries the reason, the
 *                athlete ids and row counts, never a value. The restrictive clinical RLS
 *                policies stay as they are; counting held rows opens them for reads only, in
 *                the same way `withClinical` does.
 *     A minor athlete with their own login is treated as a guardian's child: the card is kept.
 *
 * Authorship of clinical records (`clinical_notes.updated_by`, `injuries.recorded_by`,
 * `injury_entries.recorded_by`, `clearances.issued_by` / `issued_by_name`) is part of the held
 * clinical record, written by medical staff only, and is not rewritten here (clearances are
 * append-only by trigger).
 *
 * Who is the athlete and who is a guardian: medical stores no user links, so it asks safety's
 * read model (`memberErasureLinks`: the athlete's login mirror, remembered after safety's own
 * unlink by `erased_login_user_id`, and the guardian links). Only the user id comes from the
 * message. Academies are the union of those links and `medical_tenants_of_user()` (migration 7:
 * tenant ids only, bypass transaction-local, as people's migration 19).
 *
 * One transaction per academy, inside `withTenant` (RLS ENABLE + FORCE) and with an explicit
 * `tenant_id` on every statement. Idempotent: a redelivery deletes and updates nothing (every
 * statement is guarded by "not erased yet"). Where something changed or a hold stands, one
 * `medical_member.erased` audit event (ids and counts only, stable dedupeKey) is published
 * inside the academy's transaction, before it commits: a failed publish rolls the change back for
 * the redelivery. After the commit the athlete's status is republished (the alert flag drops with
 * the card); a failure there throws and the redelivery repeats it.
 */
export const LEGAL_HOLD_CLINICAL =
  "clinical records kept under legal hold after the athlete's account erasure (owner decision, ACA-2018)";

/** From this age the athlete themself decides (and is erased); below it the guardians' child. */
const ADULT_AGE = 18;

export interface MedicalErasureResult {
  tenants: number;
  rows: number;
}

export async function onAccountErased(msg: AccountErasedV1): Promise<MedicalErasureResult> {
  if (msg.version !== 1) return { tenants: 0, rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();

  const links = new Map(
    (await safety.memberErasureLinks({ userId: msg.userId })).tenants.map((x) => [x.tenantId, x]),
  );
  const own = await withGlobal(orm, (em) =>
    em.execute<{ medical_tenants_of_user: string }[]>(`SELECT medical_tenants_of_user(?::uuid)`, [
      u,
    ]),
  );
  const tenantIds = new Set([
    ...links.keys(),
    ...own.map((r) => toPublicId("tenant", r.medical_tenants_of_user)),
  ]);

  let tenants = 0;
  let rows = 0;
  for (const tenantID of tenantIds) {
    const adults = (links.get(tenantID)?.selfAthletes ?? [])
      .filter((a) => a.age >= ADULT_AGE)
      .map((a) => a.athleteId);
    try {
      const changed = await withTenant(orm, { tenantID }, async (em) => {
        const t = fromPublicId("tenant", tenantID);
        const n = async (sql: string, params: unknown[]): Promise<number> =>
          (
            await em.execute<{ n: number }[]>(
              `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
              params,
            )
          )[0]?.n ?? 0;
        const count = async (sql: string, params: unknown[]): Promise<number> =>
          (await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n ${sql}`, params))[0]?.n ??
          0;

        // The athlete themself, an adult: their card, profile and prompt go.
        const ids = adults.map((a) => fromPublicId("athlete", a));
        const inIds = ids.map(() => "?::uuid").join(", ");
        const cards = ids.length
          ? await n(`DELETE FROM cards WHERE tenant_id = ?::uuid AND athlete_id IN (${inIds})`, [
              t,
              ...ids,
            ])
          : 0;
        const profiles = ids.length
          ? await n(`DELETE FROM profiles WHERE tenant_id = ?::uuid AND athlete_id IN (${inIds})`, [
              t,
              ...ids,
            ])
          : 0;
        const prompts = ids.length
          ? await n(
              `DELETE FROM card_prompts WHERE tenant_id = ?::uuid AND athlete_id IN (${inIds})`,
              [t, ...ids],
            )
          : 0;

        // Whoever they are, the erased user's own id on the card side goes (kept rows lose it).
        const tomb = TOMBSTONE_UUID.sql;
        const cardAuthors = await n(
          `UPDATE cards SET updated_by = ${tomb} WHERE tenant_id = ?::uuid AND updated_by = ?::uuid`,
          [t, u],
        );
        const profileAuthors = await n(
          `UPDATE profiles SET updated_by = ${tomb} WHERE tenant_id = ?::uuid AND updated_by = ?::uuid`,
          [t, u],
        );
        const promptAnswers = await n(
          `UPDATE card_prompts SET answered_by = ${tomb} WHERE tenant_id = ?::uuid AND answered_by = ?::uuid`,
          [t, u],
        );

        // The clinical records stay: counts only, for the audit of the hold. The clinical
        // setting is transaction-local and only opens these reads; the policies stay restrictive.
        const held = { notes: 0, injuries: 0, entries: 0, clearances: 0 };
        if (ids.length) {
          await em.execute("select set_config('app.medical_clinical', 'on', true)");
          held.notes = await count(
            `FROM clinical_notes WHERE tenant_id = ?::uuid AND athlete_id IN (${inIds})`,
            [t, ...ids],
          );
          held.injuries = await count(
            `FROM injuries WHERE tenant_id = ?::uuid AND athlete_id IN (${inIds})`,
            [t, ...ids],
          );
          held.entries = await count(
            `FROM injury_entries WHERE tenant_id = ?::uuid AND injury_id IN
               (SELECT id FROM injuries WHERE tenant_id = ?::uuid AND athlete_id IN (${inIds}))`,
            [t, t, ...ids],
          );
          held.clearances = await count(
            `FROM clearances WHERE tenant_id = ?::uuid AND athlete_id IN (${inIds})`,
            [t, ...ids],
          );
        }
        const holding = held.notes + held.injuries + held.entries + held.clearances;
        const total = cards + profiles + prompts + cardAuthors + profileAuthors + promptAnswers;

        if (total > 0 || holding > 0)
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "medical_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: [
              { field: "cardsErased", after: cards, class: "internal" },
              { field: "profilesErased", after: profiles, class: "internal" },
              { field: "cardPromptsErased", after: prompts, class: "internal" },
              { field: "cardAuthorsAnonymised", after: cardAuthors, class: "internal" },
              { field: "profileAuthorsAnonymised", after: profileAuthors, class: "internal" },
              { field: "promptAnswersAnonymised", after: promptAnswers, class: "internal" },
              ...(holding > 0
                ? [
                    { field: "heldAthleteIds", after: adults, class: "internal" },
                    { field: "heldClinicalNotes", after: held.notes, class: "internal" },
                    { field: "heldInjuries", after: held.injuries, class: "internal" },
                    { field: "heldInjuryEntries", after: held.entries, class: "internal" },
                    { field: "heldClearances", after: held.clearances, class: "internal" },
                  ]
                : []),
            ],
            reason:
              holding > 0 ? LEGAL_HOLD_CLINICAL : "Account erased: the member's own ids removed",
            dedupeKey: `medical.erased:${tenantID}:${msg.userId}`,
          });
        return total;
      });
      rows += changed;
      tenants += 1;
      // The card is gone: the athlete's alert flag drops (status words only leave medical).
      for (const athleteId of adults) await publishStatus(tenantID, athleteId, "card");
    } catch (e) {
      logError("medical member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { tenants, rows };
}

export const _accountErased = new Subscription(accountErased, "medical-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("medical-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
