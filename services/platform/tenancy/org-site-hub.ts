import {
  academiesInReach,
  cityByName,
  orgCan,
  orgHubMode,
  orgHubSaveProblems,
  suggestOrgHubSlug,
  type OrgHubAcademyChoice,
  type OrgHubSaveInput,
  type OrgHubSettingsWire,
  type OrgRole,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { marketing } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { hit } from "../../lib/rate-limit";
import { hubAccountByHost, liveHubHost } from "./domain-lookup";
import { parseSiteHost, primarySiteHost, siteHostsDetail } from "./site-host";
import { recordAudit } from "./audit-publish";
import { idempotencyStore, signupCounters } from "./cache";
import { AccountMemberRow, AccountRow, TenantRow, type AccountMember } from "./entities";
import { actingIn, rootPathOf } from "./org-access";
import { getOrm } from "./orm";
import { academySlugHeld, lockSlugNamespace, otherOrganizationSlugHeld } from "./workspace-slug";

/*
 * The organisation hub page (sites revamp, board SiteOrgHub; @academorix/domain site-org.ts).
 *
 *   GET  /organizations/:id/website-hub          the settings panel (any organisation role)
 *   PUT  /organizations/:id/website-hub          save it (owner / admin; validated, idempotent,
 *                                                rate-limited, audited with ids only)
 *   POST /internal/tenancy/org-hub-for-host      marketing's /sites/resolve: the published hub of
 *                                                a slug host, or null
 *   POST /internal/tenancy/org-hub-facts         a listed academy's sports and branch towns
 *
 * Storage: `org_site_hubs` (migration 58), account-owned under RLS like business_entities. The
 * caller's organisation role comes from `account_members` by their own user id, never from input;
 * the row is read and written acting in ONE academy of the organisation (RLS through that
 * academy's account: an account-wide policy for the organisation's own row, and no policy across
 * organisations except two read-only lookups). A published hub's row is readable by address only
 * inside a transaction that sets `app.hub_lookup` (the public read); the address of any hub,
 * saved or published, only inside one that sets `app.hub_slug_lookup` (`slugHeld`, the shared
 * address namespace).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const NOT_FOUND = "organization not found";

/** Per member and organisation: saves are rare; this only stops a runaway client. */
const SAVE_RULE = { bucket: "org-site-hub-save", max: 30, windowMs: 600_000 };

interface HubRow {
  slug: string;
  enabled: boolean;
  academy_ids: string[];
  published_at: Date | null;
  /** The academy the row is stamped with (`ten_…`): the one its domain rows live in. */
  stamp: string | null;
}

/** The caller's membership of an organisation, or `not_found` (no existence leak). */
export async function membership(
  a: AuthData,
  accountId: string,
): Promise<{ org: { id: string; name: string }; me: AccountMember }> {
  const out = await withGlobal(await getOrm(), async (em) => {
    let org;
    try {
      org = await em.findOne(AccountRow, { id: accountId as never });
    } catch {
      return null; // a malformed id is an unknown organisation
    }
    if (!org) return null;
    const me = await em.findOne(AccountMemberRow, {
      accountId: accountId as never,
      userId: a.userID,
    });
    return me ? { org: { id: org.id as string, name: org.name }, me } : null;
  });
  if (!out) throw coded.notFound("tenancy_not_found", NOT_FOUND);
  return out;
}

/** The organisation's active academies, by name. */
export async function academiesOf(accountId: string): Promise<{ id: string; name: string }[]> {
  return withGlobal(await getOrm(), async (em) =>
    (
      await em.find(
        TenantRow,
        { accountId: accountId as never, status: "active" },
        { orderBy: { name: "asc" }, fields: ["id", "name"] },
      )
    ).map((t) => ({ id: t.id as string, name: t.name })),
  );
}

const reachOf = (me: AccountMember, all: string[]): Set<string> =>
  new Set(
    academiesInReach(
      { role: me.role as OrgRole, academyIds: me.academyIds ? [...me.academyIds] : null },
      all,
    ),
  );

async function readHub(em: EntityManager, accountId: string): Promise<HubRow | null> {
  const [r] = await em.execute<HubRow[]>(
    `SELECT slug, enabled, academy_ids::text[] AS academy_ids, published_at, tenant_id::text AS stamp
       FROM org_site_hubs WHERE account_id = ?::uuid`,
    [fromPublicId("account", accountId)],
  );
  return r
    ? {
        ...r,
        academy_ids: (r.academy_ids ?? []).map((u) => toPublicId("tenant", u)),
        stamp: r.stamp ? toPublicId("tenant", r.stamp) : null,
      }
    : null;
}

const hubHost = (slug: string): string | null => {
  const { apex } = envConfig().sites;
  return apex && slug ? `${slug}.${apex}` : null;
};

/** Each academy's primary site host and whether its website is published (marketing). */
async function choicesFor(
  academies: { id: string; name: string }[],
  listed: readonly string[],
): Promise<OrgHubAcademyChoice[]> {
  if (!academies.length) return [];
  const { states } = await marketing.siteHubStates({ tenantIds: academies.map((a) => a.id) });
  const published = new Set(states.filter((s) => s.published).map((s) => s.tenantId));
  const out: OrgHubAcademyChoice[] = [];
  for (const a of academies) {
    out.push({
      tenantId: a.id,
      name: a.name,
      host: primarySiteHost(await siteHostsDetail(a.id)),
      published: published.has(a.id),
      listed: listed.includes(a.id),
    });
  }
  return out;
}

async function settingsWire(
  org: { id: string; name: string },
  me: AccountMember,
  hub: HubRow | null,
): Promise<OrgHubSettingsWire> {
  const all = await academiesOf(org.id);
  const reach = reachOf(
    me,
    all.map((a) => a.id),
  );
  const listed = hub?.academy_ids ?? [];
  const academies = await choicesFor(
    all.filter((a) => reach.has(a.id)),
    listed,
  );
  const live = academies.filter((a) => a.listed && a.published);
  const slug = hub?.slug ?? suggestOrgHubSlug(org.name);
  const mode = hub?.enabled ? orgHubMode(live.length) : "none";
  return {
    organization: org,
    enabled: hub?.enabled ?? false,
    slug,
    host: hubHost(slug),
    apex: envConfig().sites.apex,
    publishedAt: hub?.published_at ? new Date(hub.published_at).toISOString() : null,
    academies,
    mode,
    forwardsTo: mode === "forward" ? (live[0]?.host ?? null) : null,
    canEdit: orgCan(me.role as OrgRole, "rename"),
  };
}

/**
 * `GET /organizations/:id/website-hub` — the organisation website panel: the hub's address and
 * switch, and every academy in the caller's reach with whether its website is published.
 */
export const orgSiteHub = api(
  { expose: true, auth: true, method: "GET", path: "/organizations/:id/website-hub" },
  async ({ id }: { id: string }): Promise<OrgHubSettingsWire> =>
    guard(async () => {
      const a = caller();
      const { org, me } = await membership(a, id);
      if (!orgCan(me.role as OrgRole, "view"))
        throw coded.permissionDenied(
          "tenancy_permission_denied",
          "you can't open this organization",
        );
      const [first] = await academiesOf(id);
      const hub = first
        ? await withTenant(await getOrm(), actingIn(a, first.id), (em) => readHub(em, id))
        : null;
      return settingsWire(org, me, hub);
    }),
);

const PROBLEM_MESSAGES: Record<string, string> = {
  slug_invalid: "use 4 to 32 lowercase letters, numbers and single hyphens, starting with a letter",
  slug_reserved: "that address is reserved, choose another",
  too_many_academies: "a hub lists up to 24 academies",
  duplicate_academy: "each academy can be listed once",
  unknown_academy: "an academy isn't one of this organization's",
  academy_not_published: "only academies with a published website can be listed",
  nothing_published: "none of your academies has a published website yet",
};

/**
 * `PUT /organizations/:id/website-hub` — save the hub (owner / admin). The address must be free
 * in the shared namespace (no academy workspace, no other hub); only academies in the caller's
 * reach with a published website can be listed. Audited on every academy of the organisation,
 * with ids and the switch only.
 */
export const saveOrgSiteHub = api(
  { expose: true, auth: true, method: "PUT", path: "/organizations/:id/website-hub" },
  async (req: Idem & { id: string } & OrgHubSaveInput): Promise<OrgHubSettingsWire> =>
    guard(async () => {
      const a = caller();
      const { org, me } = await membership(a, req.id);
      if (!orgCan(me.role as OrgRole, "rename"))
        throw coded.permissionDenied(
          "tenancy_permission_denied",
          "your role in this organization can't do that — ask an owner",
        );
      await hit(signupCounters, SAVE_RULE, `${req.id}:${a.userID}`);
      const input: OrgHubSaveInput = {
        enabled: req.enabled === true,
        slug: String(req.slug ?? "")
          .trim()
          .toLowerCase(),
        academyIds: Array.isArray(req.academyIds) ? req.academyIds.map(String) : [],
      };
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `saveOrgSiteHub:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const all = await academiesOf(req.id);
          if (!all.length)
            throw coded.failedPrecondition(
              "tenancy_failed_precondition",
              "this organization has no academy yet",
            );
          const reach = reachOf(
            me,
            all.map((x) => x.id),
          );
          const known = await choicesFor(
            all.filter((x) => reach.has(x.id)),
            [],
          );
          const problems = orgHubSaveProblems(input, known);
          if (problems.length)
            throw coded.invalidArgument(
              problems.some((p) => p.startsWith("slug_"))
                ? "tenancy_invalid_slug"
                : "tenancy_invalid_argument",
              PROBLEM_MESSAGES[problems[0]!] ?? "check the hub settings",
            );
          const orm = await getOrm();
          // The row keeps the academy it was stamped with while that academy is still in the
          // organisation: the hub's own domain rows live there (their policy is per academy), so a
          // new stamp would strand them and could leave two "main" addresses (SI25).
          const existing = await withTenant(orm, actingIn(a, all[0]!.id), (em) =>
            readHub(em, req.id),
          );
          const stampId =
            existing?.stamp && all.some((x) => x.id === existing.stamp)
              ? existing.stamp
              : all[0]!.id;
          const actor = actingIn(a, stampId);
          const now = new Date();
          const { prev: before, listed } = await withTenant(orm, actor, async (em) => {
            // The namespace is shared with academy workspaces and organizations (`<slug>.<apex>`).
            // The check and the write run in one transaction under the namespace lock (as an
            // academy's or an organization's address change do): an academy's current slug, an old
            // one inside its 90-day window, or another organization's address holds it (SI15).
            await lockSlugNamespace(em);
            if (
              (await academySlugHeld(em, input.slug, undefined, now, {
                ignoreOrganizations: true,
              })) ||
              (await otherOrganizationSlugHeld(
                em,
                input.slug,
                fromPublicId("account", req.id),
                now,
              ))
            )
              throw coded.alreadyExists(
                "tenancy_slug_taken",
                "that address is taken, choose another",
              );
            const prev = await readHub(em, req.id);
            // A member who reaches only some academies replaces only their part of the list: the
            // academies outside their reach that were listed stay listed (they cannot see them).
            const outside = (prev?.academy_ids ?? []).filter(
              (id) => !reach.has(id) && !input.academyIds.includes(id),
            );
            const listed = [...input.academyIds, ...outside];
            try {
              await em.execute(
                `INSERT INTO org_site_hubs
                   (account_id, tenant_id, slug, enabled, academy_ids, published_at, updated_by, updated_at)
                 VALUES (?::uuid, ?::uuid, ?, ?, ?::uuid[], ?, ?, ?)
                 ON CONFLICT (account_id) DO UPDATE SET
                   tenant_id = EXCLUDED.tenant_id, slug = EXCLUDED.slug, enabled = EXCLUDED.enabled,
                   academy_ids = EXCLUDED.academy_ids,
                   published_at = COALESCE(org_site_hubs.published_at, EXCLUDED.published_at),
                   updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
                [
                  fromPublicId("account", req.id),
                  fromPublicId("tenant", stampId),
                  input.slug,
                  input.enabled,
                  `{${listed.map((t) => fromPublicId("tenant", t)).join(",")}}`,
                  input.enabled ? now : null,
                  a.userID,
                  now,
                ],
              );
            } catch (e) {
              // Another organisation's hub holds the address (its row is invisible here).
              if (
                (e as { code?: string }).code === "23505" ||
                /org_site_hubs_slug_idx/.test(String(e))
              )
                throw coded.alreadyExists(
                  "tenancy_slug_taken",
                  "that address is taken, choose another",
                );
              throw e;
            }
            return { prev, listed };
          });
          const changes = [
            {
              field: "enabled",
              before: before?.enabled ?? false,
              after: input.enabled,
              class: "public",
            },
            { field: "slug", before: before?.slug ?? null, after: input.slug, class: "public" },
            {
              field: "academyIds",
              before: before?.academy_ids ?? [],
              after: listed,
              class: "internal",
            },
          ].filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
          if (changes.length)
            for (const t of all)
              await recordAudit(actingIn(a, t.id), t.id, {
                action: "settings.updated",
                scopePath: await rootPathOf(t.id),
                target: { type: "settings", id: req.id, label: "Organisation website" },
                changes,
                idempotencyKey: `${req.idempotencyKey}:${t.id}`,
              });
          const hub = await withTenant(orm, actor, (em) => readHub(em, req.id));
          return settingsWire(org, me, hub);
        },
      );
    }),
);

// --- the public read (marketing's /sites/resolve) ---------------------------------------------

export interface OrgHubForHostWire {
  hub: {
    accountId: string;
    name: string;
    slug: string;
    host: string;
    /** Listed academies (`ten_…`), in the saved order, still active and in the organisation. */
    academyIds: string[];
  } | null;
}

/**
 * The published hub a slug host names, or null. Internal: marketing passes the request host
 * (never a tenant); the row is read by address under `app.hub_lookup` (published rows only).
 */
export const orgHubForHost = api(
  { expose: false, method: "POST", path: "/internal/tenancy/org-hub-for-host" },
  async (req: { host: string }): Promise<OrgHubForHostWire> =>
    guard(async () => {
      const { apex, formerApexes } = envConfig().sites;
      const parsed = parseSiteHost(String(req.host ?? ""), apex, formerApexes);
      if (!parsed) return { hub: null };
      // A slug host names the hub by address; an own domain by its verified hub row.
      const account = "slug" in parsed ? null : await hubAccountByHost(parsed.hostname);
      if (!("slug" in parsed) && !account) return { hub: null };
      const orm = await getOrm();
      const row = await withGlobal(orm, async (em) => {
        await em.execute(`SELECT set_config('app.hub_lookup', 'on', true)`);
        const [r] = await em.execute<{ account_id: string; slug: string; academy_ids: string[] }[]>(
          `SELECT account_id::text AS account_id, slug, academy_ids::text[] AS academy_ids
             FROM org_site_hubs WHERE ${account ? "account_id = ?::uuid" : "slug = ?"} AND enabled
             LIMIT 1`,
          [account ?? ("slug" in parsed ? parsed.slug : "")],
        );
        return r ?? null;
      });
      if (!row) return { hub: null };
      const accountId = toPublicId("account", row.account_id);
      const org = await withGlobal(orm, (em) => em.findOne(AccountRow, { id: accountId as never }));
      if (!org) return { hub: null };
      const active = new Set((await academiesOf(accountId)).map((t) => t.id));
      const academyIds = (row.academy_ids ?? [])
        .map((u) => toPublicId("tenant", u))
        .filter((t) => active.has(t));
      return {
        hub: {
          accountId,
          name: org.name,
          slug: row.slug,
          // Its live own domain is the canonical address once it serves; else `<slug>.<apex>`.
          host: (await liveHubHost(row.account_id)) ?? hubHost(row.slug) ?? String(req.host),
          academyIds,
        },
      };
    }),
);

/**
 * A listed academy's card facts: the towns (city registry ids) of the branches its published site
 * chose, deduplicated, in order, how many of those branches are still active, and the academy's
 * sports (registry keys it switched on). Internal: marketing passes the academy the hub lists and
 * the branch refs of its published document. Only a town the registry knows is returned (never
 * free text written for staff).
 */
export const orgHubFacts = api(
  { expose: false, method: "POST", path: "/internal/tenancy/org-hub-facts" },
  async (req: {
    tenantId: string;
    refs: string[];
  }): Promise<{ count: number; cities: string[]; sports: string[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const tenant = await withGlobal(orm, (em) =>
        em.findOne(TenantRow, { id: req.tenantId as never }, { fields: ["country", "sports"] }),
      );
      const sports = (tenant?.sports ?? []).filter((x) => x.enabled).map((x) => x.sportKey);
      const ids = req.refs.slice(0, 50).flatMap((r) => {
        try {
          return [fromPublicId("scope", r)];
        } catch {
          return [];
        }
      });
      if (!ids.length) return { count: 0, cities: [], sports };
      return withTenant(orm, { tenantID: req.tenantId }, async (em) => {
        const rows = await em.execute<{ city: string | null }[]>(
          `SELECT n.profile->>'city' AS city
             FROM structure_nodes n JOIN scopes s ON s.id = n.scope_id
            WHERE n.tenant_id = ?::uuid AND n.kind = 'branch' AND n.scope_id = ANY(?::uuid[])
              AND s.status <> 'archived'
            ORDER BY array_position(?::uuid[], n.scope_id)`,
          [fromPublicId("tenant", req.tenantId), `{${ids.join(",")}}`, `{${ids.join(",")}}`],
        );
        const cities: string[] = [];
        for (const r of rows) {
          const c = cityByName(tenant?.country ?? null, r.city);
          if (c && !cities.includes(c.id)) cities.push(c.id);
        }
        return { count: rows.length, cities, sports };
      });
    }),
);
