import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/*
 * Internal reads for spec 048 (marketing) and the SMS channel (notifications). Tenant from
 * AuthData only; callers are other services in their own request flow.
 *
 * Recipients are guardians and athletes aged 18 or more — never a minor (3.2): a user who is
 * the login of an athlete under 18 is excluded whatever the filters say. The CRM opt-out
 * (`marketingBlocker`, 6.9) is a lead with the same email whose marketing consent was recorded
 * as "no". Names are first names only; no date of birth, no child's name leaves this file.
 */

export interface MarketingRecipientWire {
  userId: string;
  persona: "guardian" | "adult_athlete";
  firstName: string;
  /** en | ar — the guardian's chosen language here; null when never chosen. */
  language: string | null;
  /** A team the recipient (or their child) plays in — for the `team_name` field. */
  teamName: string | null;
  /** Why no promotional message may reach this person (CRM opt-out), or null. */
  marketingBlocker: string | null;
  hasPhone: boolean;
}

interface RecipientFilterWire {
  scopeIds: string[];
  teamIds: string[];
  sportKeys: string[];
  personas: string[];
  /** A household single send: only these users. */
  userIds?: string[];
}

const MAX_RECIPIENTS = 5000;

const uuidArray = (ids: string[]) => `{${ids.join(",")}}`;

export const marketingRecipients = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/marketing-recipients" },
  async (req: RecipientFilterWire): Promise<{ recipients: MarketingRecipientWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const teamIds = req.teamIds.map((t) => fromPublicId("team", t));
      const scopeIds = req.scopeIds.map((s) => fromPublicId("scope", s));
      const userIds = (req.userIds ?? []).slice(0, 500).map((u) => fromPublicId("user", u));
      const filtered = teamIds.length + scopeIds.length + req.sportKeys.length > 0;
      const wantGuardians = req.personas.length === 0 || req.personas.includes("guardian");
      const wantAdults = req.personas.length === 0 || req.personas.includes("adult_athlete");
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<
          {
            user_id: string;
            persona: "guardian" | "adult_athlete";
            first_name: string;
            language: string | null;
            team_name: string | null;
            blocked: boolean;
            has_phone: boolean;
          }[]
        >(
          `WITH cutoff AS (SELECT (current_date - interval '18 years')::date AS d),
           matched AS (
             SELECT a.id, a.user_id, a.first_name, a.date_of_birth, MIN(t.name) AS team_name
               FROM athletes a
               LEFT JOIN enrollments e ON e.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND e.athlete_id = a.id AND e.ended_on IS NULL
               LEFT JOIN team_refs t ON t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND t.id = e.team_id
              WHERE a.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND a.status = 'active'
                AND (NOT ?::boolean
                     OR (e.team_id = ANY(?::uuid[]))
                     OR (t.branch_scope_id = ANY(?::uuid[]))
                     OR (e.sport_key = ANY(?::text[])))
              GROUP BY a.id
           ),
           minors AS (
             SELECT a.user_id FROM athletes a, cutoff
              WHERE a.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND a.user_id IS NOT NULL AND a.date_of_birth > cutoff.d
           ),
           guardians_in AS (
             SELECT DISTINCT ON (g.user_id) g.user_id, g.first_name, g.email, g.phone,
                    gl.communication->>'language' AS language, m.team_name
               FROM matched m
               JOIN guardian_links gl ON gl.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND gl.athlete_id = m.id AND gl.status = 'active'
               JOIN guardians g ON g.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND g.user_id = gl.user_id
              WHERE ?::boolean
              ORDER BY g.user_id, gl.updated_at DESC
           ),
           adults_in AS (
             SELECT m.user_id, m.first_name, m.team_name
               FROM matched m, cutoff
              WHERE ?::boolean AND m.user_id IS NOT NULL AND m.date_of_birth <= cutoff.d
           ),
           everyone AS (
             SELECT user_id, 'guardian' AS persona, first_name, language, team_name,
                    email, (phone IS NOT NULL AND phone <> '') AS has_phone
               FROM guardians_in
             UNION ALL
             SELECT ad.user_id, 'adult_athlete', ad.first_name, NULL, ad.team_name, NULL,
                    EXISTS (SELECT 1 FROM guardians g WHERE g.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND g.user_id = ad.user_id AND g.phone <> '')
               FROM adults_in ad
              WHERE ad.user_id NOT IN (SELECT user_id FROM guardians_in)
           )
           SELECT DISTINCT ON (ev.user_id)
                  ev.user_id::text AS user_id, ev.persona, ev.first_name, ev.language, ev.team_name,
                  EXISTS (
                    SELECT 1 FROM leads l
                     WHERE l.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND ev.email IS NOT NULL
                       AND lower(l.contact->>'email') = lower(ev.email)
                       AND l.consent->>'recordedAt' IS NOT NULL
                       AND COALESCE((l.consent->>'marketing')::boolean, false) = false
                  ) AS blocked,
                  ev.has_phone
             FROM everyone ev
            WHERE ev.user_id NOT IN (SELECT user_id FROM minors)
              AND (cardinality(?::uuid[]) = 0 OR ev.user_id = ANY(?::uuid[]))
            ORDER BY ev.user_id
            LIMIT ${MAX_RECIPIENTS}`,
          [
            filtered,
            uuidArray(teamIds),
            uuidArray(scopeIds),
            `{${req.sportKeys.map((k) => `"${k.replace(/["\\]/g, "")}"`).join(",")}}`,
            wantGuardians,
            wantAdults,
            uuidArray(userIds),
            uuidArray(userIds),
          ],
        ),
      );
      return {
        recipients: rows.map((r) => ({
          userId: toPublicId("user", r.user_id),
          persona: r.persona,
          firstName: r.first_name,
          language: r.language,
          teamName: r.team_name,
          marketingBlocker: r.blocked ? "Opted out of marketing" : null,
          hasPhone: r.has_phone,
        })),
      };
    }),
);

/**
 * Internal (notifications' SMS channel): each user's mobile number in this academy, read at
 * send time and never stored by the caller. Guardians' contact numbers only.
 */
export const contactPhones = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/people/contact-phones",
    sensitive: true,
  },
  async (req: { userIds: string[] }): Promise<{ phones: { userId: string; phone: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.userIds)].slice(0, 500).map((id) => fromPublicId("user", id));
      if (ids.length === 0) return { phones: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ user_id: string; phone: string }[]>(
          `SELECT user_id::text AS user_id, phone FROM guardians
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND user_id = ANY(?::uuid[]) AND phone IS NOT NULL AND phone <> ''`,
          [uuidArray(ids)],
        ),
      );
      return {
        phones: rows.map((r) => ({
          userId: toPublicId("user", r.user_id),
          phone: r.phone.replace(/[\s()-]/g, ""),
        })),
      };
    }),
);

export interface MarketingAudienceOptionsWire {
  branches: { id: string; name: string }[];
  teams: { id: string; name: string; branchName: string; sportKey: string }[];
  sportKeys: string[];
}

/** Internal (marketing's audience builder): active teams, their branches and sports. */
export const marketingAudienceOptions = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/people/marketing-audience-options",
  },
  async (): Promise<MarketingAudienceOptionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<
          {
            id: string;
            name: string;
            branch_scope_id: string;
            branch_name: string;
            sport_key: string;
          }[]
        >(
          `SELECT id::text AS id, name, branch_scope_id::text AS branch_scope_id, branch_name, sport_key
             FROM team_refs WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND status = 'active' ORDER BY branch_name, name`,
        ),
      );
      const branches = new Map<string, string>();
      for (const r of rows) branches.set(toPublicId("scope", r.branch_scope_id), r.branch_name);
      return {
        branches: [...branches].map(([id, name]) => ({ id, name })),
        teams: rows.map((r) => ({
          id: toPublicId("team", r.id),
          name: r.name,
          branchName: r.branch_name,
          sportKey: r.sport_key,
        })),
        sportKeys: [...new Set(rows.map((r) => r.sport_key))].sort(),
      };
    }),
);
