import {
  ACADEMORIX_SCOPE_TYPES,
  BUSINESS_TYPES,
  DATA_REGION_IDS,
  dataRegion as registryRegion,
  type DataRegion as RegistryRegion,
  type DataRegionId,
  scopeLabelFromName,
  type BusinessType,
} from "@academorix/domain";
import {
  fromPublicId,
  newPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { currentRegion } from "#lib/env-config";
import { coded, guard, withCode } from "#lib/errors";
import { brandColorOf } from "../../brand/functions/brand-color.function";
import {
  AccountRow,
  ScopeConfigRow,
  ScopeRow,
  TenantRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { countryTimezone } from "./console.action";
import { tenantByCustomHost } from "./domains.action";
import {
  primarySiteHost,
  siteHostNames,
  siteHostQuery,
  siteHostsDetail,
} from "../../site/services/site-host.service";
import { themeWire } from "../../theme/actions/theme.action";
import { readStoredTheme, readStoredThemes } from "../../theme/services/theme-store.service";
import type { TenantThemeInputWire } from "#lib/contracts/tenancy";
import { publishScope } from "../services/tree.service";
import { slugHeld } from "./workspace-slug.action";

/*
 * Internal endpoints (expose: false): callable only from other services in this app.
 */

interface ResolveScopeRequest {
  scopeId: string;
}
interface ResolvedScope {
  id: string;
  type: string;
  path: string;
  status: string;
}

/** A node of the caller's tenant (for services that denormalise scope_path). notFound across tenants. */
export const resolveScope = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/resolve-scope" },
  async (req: ResolveScopeRequest): Promise<ResolvedScope> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const n = await em.findOne(ScopeRow, { id: req.scopeId as never });
        if (!n || n.status === "archived")
          throw coded.notFound("tenancy_scope_not_found", "scope not found");
        return { id: n.id, type: n.type, path: n.path, status: n.status };
      });
    }),
);

/**
 * The caller's tenant root node (id + path). Event handlers that grant or post "on the
 * academy" (iam's guardian role, commerce's walk-in payer) resolve the root through this —
 * the tenant comes from AuthData, never from a body.
 */
export const rootScope = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/root-scope" },
  async (): Promise<ResolvedScope> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const n = await em.findOne(ScopeRow, { parentId: null });
        if (!n) throw coded.notFound("tenancy_tenant_root_not_found", "tenant root not found");
        return { id: n.id, type: n.type, path: n.path, status: n.status };
      });
    }),
);

/**
 * A node of the caller's tenant by its path, with its name and whether it is the academy root —
 * for services that name an audience by scope path (community). notFound across tenants and for
 * archived nodes; RLS confines the lookup to the caller's academy. A team node also answers its
 * `sportKey` (from the team's structure record) so an audience can show its sport.
 */
export const resolveScopePath = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/resolve-scope-path" },
  async (req: {
    path: string;
  }): Promise<ResolvedScope & { name: string; root: boolean; sportKey: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/.test(req.path) || req.path.length > 500)
        throw coded.invalidArgument("invalid_scope_path", "invalid scope path");
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const n = await em.findOne(ScopeRow, { path: req.path });
        if (!n || n.status === "archived")
          throw coded.notFound("tenancy_scope_not_found", "scope not found");
        let sportKey: string | null = null;
        if (n.type === "team") {
          // The team's scope node and its structure record share one uuid.
          const [row] = await em.execute<{ sport: string | null }[]>(
            `SELECT input->>'sportKey' AS sport FROM structure_teams
              WHERE tenant_id = ?::uuid AND input->>'teamId' = ?`,
            [fromPublicId("tenant", a.tenantID), toPublicId("team", fromPublicId("scope", n.id))],
          );
          sportKey = row?.sport || null;
        }
        return {
          id: n.id,
          type: n.type,
          path: n.path,
          status: n.status,
          name: n.name,
          root: n.parentId === null,
          sportKey,
        };
      });
    }),
);

export interface ScopeNodeWire {
  id: string;
  type: string;
  path: string;
  name: string;
  root: boolean;
  /** A team's sport (from its structure record); null for other nodes. */
  sportKey: string | null;
}

const SCOPE_PATH = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

/**
 * Active nodes of the caller's academy: those whose path is in `at`, and those at or under a path
 * in `under` — for community's spaces (ACA-881), which names the nodes a member can already see.
 * The caller passes the paths its own rule allows; RLS confines the read to the caller's academy,
 * so a foreign path simply matches nothing. Ordered by path, at most 500.
 */
export const scopeNodes = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/scope-nodes" },
  async (req: { at: string[]; under: string[] }): Promise<{ nodes: ScopeNodeWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const at = [...new Set(req.at)];
      const under = [...new Set(req.under)];
      if (at.length + under.length > 1000)
        throw coded.invalidArgument("invalid_scope_path", "too many scope paths");
      for (const p of [...at, ...under])
        if (!SCOPE_PATH.test(p) || p.length > 500)
          throw coded.invalidArgument("invalid_scope_path", "invalid scope path");
      if (!at.length && !under.length) return { nodes: [] };
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        // Paths are checked above (no comma can split one), so a joined list is safe to pass.
        const rows = await em.execute<
          { id: string; type: string; path: string; name: string; root: boolean }[]
        >(
          `SELECT id::text AS id, type, path::text AS path, name, parent_id IS NULL AS root
             FROM scopes
            WHERE tenant_id = ?::uuid AND status = 'active'
              AND (path::text = ANY(string_to_array(?, ','))
                   OR path <@ ANY(string_to_array(?, ',')::ltree[]))
            ORDER BY path
            LIMIT 500`,
          [tenantUuid, at.join(","), under.join(",")],
        );
        const teamIds = rows.filter((r) => r.type === "team").map((r) => toPublicId("team", r.id));
        const sports = teamIds.length
          ? await em.execute<{ team: string; sport: string | null }[]>(
              `SELECT input->>'teamId' AS team, input->>'sportKey' AS sport FROM structure_teams
                WHERE tenant_id = ?::uuid AND input->>'teamId' = ANY(string_to_array(?, ','))`,
              [tenantUuid, teamIds.join(",")],
            )
          : [];
        const sportOf = new Map(sports.map((s) => [s.team, s.sport || null]));
        return {
          nodes: rows.map((r) => ({
            id: toPublicId("scope", r.id),
            type: r.type,
            path: r.path,
            name: r.name,
            root: r.root,
            sportKey: r.type === "team" ? (sportOf.get(toPublicId("team", r.id)) ?? null) : null,
          })),
        };
      });
    }),
);

interface TenantSummariesRequest {
  ids: string[];
}
export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  brandColor: string;
  status: string;
  /** The language the academy works in (en | ar); null when never chosen. Email copy uses it. */
  defaultLocale: string | null;
  /** Spec 043: the academy's Tenant Theme Input (null = Academorix baseline). Email uses it. */
  theme: TenantThemeInputWire | null;
  /** A sandbox academy (tenancy/sandbox.ts): its external notifications reach staff only. */
  sandbox: boolean;
  /** Setup mode: not live yet, so external notifications reach staff only (readiness.ts). */
  setupMode: boolean;
  /** When the academy went live (left setup mode); null while in setup and for a sandbox. */
  liveAt: string | null;
  /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. */
  dataRegion: string;
  /**
   * The organization (`acc_…`) the academy belongs to: identity reads its single sign-on and
   * sign-in policy for outside assistants' connections (ACA-2715). Optional on the wire only so
   * older stand-ins keep their shape; this endpoint always sends it.
   */
  accountId?: string;
}

/** Public-facing summaries of academies (switcher, workspace hints). The registry is global. */
export const tenantSummaries = api(
  { expose: false, method: "POST", path: "/internal/tenancy/tenant-summaries" },
  async (req: TenantSummariesRequest): Promise<{ tenants: TenantSummary[] }> =>
    guard(async () => {
      if (req.ids.length === 0) return { tenants: [] };
      const orm = await getOrm();
      return withGlobal(orm, async (em) => {
        const rows = await em.find(TenantRow, { id: { $in: req.ids.slice(0, 200) as never[] } });
        const themes = await readStoredThemes(rows);
        return {
          tenants: rows.map((t) => ({
            id: t.id,
            name: t.name,
            slug: t.slug,
            logoUrl: t.logoUrl ?? null,
            brandColor: brandColorOf(t),
            status: t.status,
            defaultLocale: t.defaultLocale ?? null,
            theme: themeWire(themes.get(t.id)),
            sandbox: t.sandboxOf != null,
            setupMode: t.sandboxOf == null && t.liveAt == null,
            liveAt: t.liveAt?.toISOString() ?? null,
            dataRegion: t.dataRegion,
            accountId: t.accountId,
          })),
        };
      });
    }),
);

/** The academies a platform-wide notice goes to: every one that is not closing down or erased. */
const NOTICE_STATUSES = ["active", "setup", "suspended"];

/**
 * Internal (ACA-2919 kill switch): the academies a platform-wide notice to owners goes to, a page
 * at a time in id order (ids only). identity's incident pause tells every academy's owners; it
 * resolves the owners inside each academy itself. `after` is the last id of the previous page.
 */
export const academiesForNotice = api(
  { expose: false, method: "POST", path: "/internal/tenancy/academies-for-notice" },
  async (req: {
    after?: string | null;
    limit?: number;
  }): Promise<{ ids: string[]; next: string | null }> =>
    guard(async () => {
      const limit = Math.max(1, Math.min(500, Math.trunc(req.limit ?? 200)));
      const after = req.after && tryFromPublicId("tenant", req.after) ? req.after : null;
      return withGlobal(await getOrm(), async (em) => {
        const rows = await em.find(
          TenantRow,
          {
            status: { $in: NOTICE_STATUSES },
            ...(after ? { id: { $gt: after as never } } : {}),
          },
          { orderBy: { id: "asc" }, limit },
        );
        const ids = rows.map((r) => r.id as string);
        return { ids, next: rows.length === limit ? (ids[ids.length - 1] ?? null) : null };
      });
    }),
);

export interface AcademyProfileRequest {
  /** A workspace slug (a public hint, spec 042) … */
  slug?: string;
  /** … or a verified custom domain's hostname (a public hint, rows 20.15 / 20.27) … */
  host?: string;
  /** … or the session's membership-checked tenant (`ten_…`), never client input. */
  tenantId?: string;
  /**
   * … or a public website host (ADR-0021): `<slug>.<sites apex>` or a verified website custom
   * domain (site-host.ts). Unknown hosts answer null.
   */
  siteHost?: string;
}

export interface AcademyProfile {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  brandColor: string;
  defaultLocale: string | null;
  /** ISO 3166-1 alpha-2 country the academy registered in, or null. */
  country: string | null;
  reportingCurrency: string;
  /** `BusinessType` key; drives the member payload's default modules (row 2.49). */
  businessType: string;
  /**
   * The modules an operator added to the business type for this academy (ACA-2583, migration 70):
   * module keys, sorted. The member payload's modules follow the type plus these, as the server's
   * type rule does.
   */
  typeModulesAdded: string[];
  /** The academy theme (logo refs, colours …); null = the Academorix baseline. */
  theme: TenantThemeInputWire | null;
  /**
   * The academy's IANA time zone — its first region's, else its country's. Resolved for a
   * `tenantId` request (the member payload) only; a slug request answers null.
   */
  timezone: string | null;
  /** The sport keys the academy has switched on (registry keys; a website names them). */
  sports: string[];
}

/**
 * The academy fields remote config (spec 042) composes: the public branding by workspace slug
 * (sign-in pages) or by the session's tenant, plus the locale, currency, theme and zone the
 * member payload needs. Only `active` academies answer; anything else is `null` — no
 * existence leak.
 */
export const academyProfile = api(
  { expose: false, method: "POST", path: "/internal/tenancy/academy-profile" },
  async (req: AcademyProfileRequest): Promise<{ academy: AcademyProfile | null }> =>
    guard(async () => {
      // A public website host resolves to a slug or a tenant; the zone stays member payload only.
      const site = req.siteHost !== undefined ? await siteHostQuery(req.siteHost) : null;
      if (req.siteHost !== undefined && !site) return { academy: null };
      const slug = (site && "slug" in site ? site.slug : req.slug)?.trim().toLowerCase();
      const tenantId = site
        ? "tenantId" in site
          ? site.tenantId
          : undefined
        : slug
          ? undefined
          : (req.tenantId ?? (req.host ? await tenantByCustomHost(req.host) : null));
      if (!slug && !tenantId) return { academy: null };
      const orm = await getOrm();
      const t = await withGlobal(orm, async (em) => {
        if (!slug) return em.findOne(TenantRow, { id: tenantId as never, status: "active" });
        const bySlug = await em.findOne(TenantRow, { slug, status: "active" });
        if (bySlug || site) return bySlug;
        // A changed slug still leads here for 90 days (ADR 0014 §2): the answer carries the
        // new slug, and the console moves the browser to that host.
        return em.findOne(TenantRow, {
          previousSlug: slug,
          previousSlugUntil: { $gt: new Date() },
          status: "active",
        });
      });
      if (!t) return { academy: null };
      return {
        academy: {
          id: t.id,
          slug: t.slug,
          name: t.name,
          logoUrl: t.logoUrl ?? null,
          brandColor: brandColorOf(t),
          defaultLocale: t.defaultLocale ?? null,
          country: t.country ?? null,
          reportingCurrency: t.reportingCurrency,
          businessType: t.businessType,
          typeModulesAdded: [...new Set(t.typeModulesAdded)].sort(),
          theme: themeWire(await readStoredTheme(t.id, t.theme)),
          timezone: !site && req.tenantId ? await academyTimezone(orm, t.id, t.country) : null,
          sports: (Array.isArray(t.sports) ? t.sports : [])
            .filter((x) => x?.enabled && typeof x.sportKey === "string")
            .map((x) => x.sportKey)
            .slice(0, 20),
        },
      };
    }),
);

/**
 * The first-created region's zone (region ids are UUIDv7, so `region_id` order is creation order and
 * editing a region never moves it). Tenant-owned: RLS context plus an explicit tenant filter.
 */
async function academyTimezone(
  orm: Awaited<ReturnType<typeof getOrm>>,
  tenantId: string,
  country: string | null | undefined,
): Promise<string> {
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ timezone: string | null }[]>(
      `SELECT profile->>'timezone' AS timezone FROM structure_regions WHERE tenant_id = ?::uuid ORDER BY region_id LIMIT 1`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return rows[0]?.timezone || countryTimezone(country);
}

export interface ProvisionTenantRequest {
  /** Existing account, or null to create one named `accountName`. */
  accountId: string | null;
  accountName: string;
  slug: string;
  name: string;
  businessType: string;
  brandColor: string;
  reportingCurrency: string;
  sports: { sportKey: string; enabled: boolean }[];
  flags: Record<string, boolean>;
  scopeConfig: {
    enabled: string[];
    labels?: Record<string, { label?: string; pluralLabel?: string }>;
  };
  /** Root label; defaults to the slug. */
  rootLabel?: string;
  /** Self-serve sign-up: where the academy is based and the language it starts in. */
  country?: string | null;
  defaultLocale?: string | null;
  /** The App Store review academy only (`tenants.is_demo`; tenancy/review-run.ts). */
  isDemo?: boolean;
  /** Data residency (row 20.35, ADR 0046): this cell's region, the only one it accepts. */
  dataRegion?: DataRegion;
  /** A sandbox academy: the live academy it belongs to (tenancy/sandbox.ts). */
  sandboxOf?: string | null;
  /** Self-serve sign-up: start in setup mode — nothing reaches families until Go live. */
  setupMode?: boolean;
  /**
   * Self-serve sign-up: the data processing agreement the founder accepted for the academy
   * (`DPA_VERSION`) and their user id; recorded with the time on the academy record, in the same
   * insert. Omitted = none accepted (an academy we provision).
   */
  dpaAcceptance?: { version: string; acceptedBy: string };
}

/**
 * Data regions an academy can live in (row 20.35, ADR 0046): the region registry's ids
 * (`DATA_REGION_REGISTRY` in @academorix/domain; migration 43 keeps the column's CHECK equal).
 * A cell stores only its own region's academies: see `dataRegionProblem`.
 */
export type DataRegion = DataRegionId;
export const DATA_REGIONS: readonly DataRegion[] = DATA_REGION_IDS;

/**
 * Why `requested` can't be an academy's region in the cell serving `cell` (null = it can): an id
 * the registry doesn't hold is `unknown`; a region that isn't live, or another cell's region,
 * is `not_served` — a cell never stores another region's academy (ADR 0046 §2). Pure, so tests
 * can pass a two-region registry's entries.
 */
export function dataRegionProblem(
  requested: string,
  cell: RegistryRegion,
  lookup: (id: string) => RegistryRegion | undefined = registryRegion,
): "unknown" | "not_served" | null {
  const r = lookup(requested);
  if (!r) return "unknown";
  if (r.status !== "live" || r.id !== cell.id) return "not_served";
  return null;
}

/** `dataRegionProblem` as the coded error every entry point answers. */
export function assertDataRegionServed(requested: string | undefined): DataRegion {
  const cell = currentRegion();
  if (requested === undefined) return cell.id;
  const problem = dataRegionProblem(requested, cell);
  if (problem === "unknown")
    throw coded.invalidArgument("tenancy_unknown_data_region", "unknown data region");
  if (problem === "not_served")
    throw withCode(
      APIError.failedPrecondition("academies in that region can't be created here").withDetails({
        fields: [{ field: "dataRegion", message: "not_served" }],
      }),
      "tenancy_data_region_not_served",
    );
  return requested as DataRegion;
}

export interface ProvisionedTenant {
  accountId: string;
  tenantId: string;
  rootScopeId: string;
  rootPath: string;
}

/**
 * Create an academy: account (optional), tenant row, scope levels and the root node.
 * Internal only — signup / onboarding and the dev seed drive it.
 */
export const provisionTenant = api(
  { expose: false, method: "POST", path: "/internal/tenancy/provision" },
  async (req: ProvisionTenantRequest): Promise<ProvisionedTenant> =>
    guard(async () => {
      if (!BUSINESS_TYPES[req.businessType as BusinessType])
        throw coded.invalidArgument("tenancy_unknown_business_type", "unknown business type");
      if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(req.slug))
        throw coded.invalidArgument("tenancy_invalid_slug", "invalid slug");
      const region = assertDataRegionServed(req.dataRegion);
      const orm = await getOrm();
      const now = new Date();
      const { accountId, tenantId } = await withGlobal(orm, async (em) => {
        if (await slugHeld(em, req.slug))
          throw coded.alreadyExists("tenancy_slug_taken", "slug taken");
        let ownerAccountId = req.accountId;
        if (!ownerAccountId) {
          const acc = em.create(AccountRow, {
            id: newPublicId("account"),
            name: req.accountName,
            createdAt: now,
          });
          ownerAccountId = acc.id;
          await em.flush();
        } else if (!(await em.findOne(AccountRow, { id: ownerAccountId as never })))
          throw coded.notFound("tenancy_account_not_found", "account not found");
        const t = em.create(TenantRow, {
          id: newPublicId("tenant"),
          accountId: ownerAccountId as never,
          slug: req.slug,
          name: req.name,
          businessType: req.businessType,
          logoUrl: null,
          brandColor: req.brandColor,
          reportingCurrency: req.reportingCurrency,
          sports: req.sports,
          flags: req.flags,
          isDemo: req.isDemo ?? false,
          dataRegion: region,
          sandboxOf: (req.sandboxOf ?? null) as never,
          status: "active",
          liveAt: req.setupMode ? null : now,
          country: req.country ?? null,
          defaultLocale: req.defaultLocale ?? null,
          dpaVersionAccepted: req.dpaAcceptance?.version ?? null,
          dpaAcceptedAt: req.dpaAcceptance ? now : null,
          dpaAcceptedBy: req.dpaAcceptance?.acceptedBy ?? null,
          createdAt: now,
        });
        await em.flush();
        return { accountId: ownerAccountId, tenantId: t.id as string };
      });
      const root = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        em.create(ScopeConfigRow, {
          tenantId: tenantId as never,
          enabled: req.scopeConfig.enabled,
          labels: req.scopeConfig.labels ?? {},
          updatedAt: now,
        });
        const node = em.create(ScopeRow, {
          id: newPublicId("scope"),
          tenantId: tenantId as never,
          type: ACADEMORIX_SCOPE_TYPES.root.key,
          name: req.name,
          path: req.rootLabel ?? scopeLabelFromName(req.slug.replace(/-/g, "_")),
          parentId: null,
          status: "active",
          createdAt: now,
          updatedAt: now,
        });
        await em.flush();
        return node;
      });
      await publishScope(tenantId, root, "created");
      return { accountId, tenantId, rootScopeId: root.id, rootPath: root.path };
    }),
);

// Nodes left `provisioning` (a crash between create and activate) are finished by their
// `provision-scope-node` workflow run (workflows.ts, BL 14.15) — the engine's tick and cron in
// jobs.ts replaced the hand-written reconcile sweeper that used to live here.

/**
 * The hosts serving an academy's public website (ADR-0021): marketing purges their cached pages
 * when the site is published. `primary` is the one host search engines are told about (a
 * website custom domain once it is live, else the slug host). `tenantId` is the caller's session
 * tenant or the tenant a public host resolved to, never client input.
 */
export const academySiteHosts = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-hosts" },
  async (req: { tenantId: string }): Promise<{ hosts: string[]; primary: string | null }> =>
    guard(async () => {
      const hosts = await siteHostsDetail(req.tenantId);
      return { hosts: siteHostNames(hosts), primary: primarySiteHost(hosts) };
    }),
);
