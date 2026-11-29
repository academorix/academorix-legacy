import {
  ARCHIVE_REASON_REQUIRED,
  isArchivable,
  newIdempotencyKey,
  type AcademorixClient,
  type AdminAthleteQuery,
  type BusinessEntityInput,
  type BusinessEntityPatch,
  type SettingsValues,
} from "@academorix/api";
import type {
  BusinessEntityId,
  Id,
  InvoiceStatus,
  MembershipStatus,
  SportKey,
} from "@academorix/domain";
import type {
  BaseRecord,
  CrudFilter,
  CrudSort,
  CustomParams,
  DataProvider,
  GetListResponse,
  LogicalFilter,
  MetaQuery,
  Pagination,
} from "@refinedev/core";

import { activeScope } from "@/components/tenancy/tenancy";

import { mapped } from "./http-error";
import { filterRowsToScope, scopeIndex } from "./scope-filter";
import { SCHEDULE_ROUTES } from "./schedule-routes";
import type {
  AgeRuleVariables,
  BranchRecord,
  BranchVariables,
  SeasonStatusVariables,
  SeasonVariables,
  SportVariables,
  WindowVariables,
} from "./records";

/*
 * Refine's DataProvider over `AcademorixClient` — the one client the app already talks
 * to (the Encore API). Not a JSON/simple-rest provider: each resource maps
 * onto the typed client method that serves it. The API returns whole read models, so
 * filters the API doesn't take are applied here, as are sort and paging.
 *
 * Writes carry an idempotency key: `meta.idempotencyKey` when the caller holds one for
 * the intent (a form keeps one per open so a retry replays), a fresh key otherwise.
 */

type Rows = readonly BaseRecord[];
type Key = string;

interface ResourceHandler {
  list?: (api: AcademorixClient, filters: CrudFilter[], meta?: MetaQuery) => Promise<ListResult>;
  one?: (api: AcademorixClient, id: string, meta?: MetaQuery) => Promise<BaseRecord>;
  create?: (api: AcademorixClient, vars: never, key: Key, meta?: MetaQuery) => Promise<BaseRecord>;
  update?: (
    api: AcademorixClient,
    id: string,
    vars: never,
    key: Key,
    meta?: MetaQuery,
  ) => Promise<BaseRecord>;
}

interface ListResult {
  rows: Rows;
  /** Filters the handler already applied server-side (by field). */
  consumed?: readonly string[];
  /** Read-model extras returned next to the rows (e.g. `canManage`). */
  extra?: Record<string, unknown>;
}

const eqValue = (filters: CrudFilter[], field: string): string | undefined => {
  const f = filters.find(
    (x): x is LogicalFilter => "field" in x && x.field === field && x.operator === "eq",
  );
  return f?.value === undefined || f.value === null || f.value === "" ? undefined : String(f.value);
};

const withId = <T extends object>(row: T, id: string) => ({ ...row, id });

function flattenBranches(
  s: Awaited<ReturnType<AcademorixClient["adminStructure"]>>,
): BranchRecord[] {
  return s.organizations.flatMap((o) =>
    o.branches.map((b) => ({
      ...b,
      id: b.branch.scopeId,
      organizationName: o.organization.name,
      structure: s,
    })),
  );
}

const HANDLERS: Readonly<Record<string, ResourceHandler>> = {
  athletes: {
    async list(api, filters) {
      const q: AdminAthleteQuery = {
        q: eqValue(filters, "q"),
        teamId: eqValue(filters, "teamId") as Id<"team"> | undefined,
        membership: eqValue(filters, "membership") as MembershipStatus | undefined,
      };
      const rows = await api.adminAthletes(q);
      return {
        rows: rows.map((r) => withId(r, r.athlete.id)),
        consumed: ["q", "teamId", "membership"],
      };
    },
    one: (api, id) => api.athlete(id as Id<"athlete">),
  },
  teams: {
    async list(api) {
      return { rows: (await api.adminTeams()).map((r) => withId(r, r.team.id)) };
    },
    one: (api, id) => api.team(id as Id<"team">),
  },
  staff: {
    async list(api) {
      return { rows: (await api.adminStaff()).map((r) => withId(r, r.staff.id)) };
    },
  },
  invoices: {
    async list(api, filters) {
      const status = eqValue(filters, "status") as InvoiceStatus | undefined;
      // The desk (payments.record_desk, no finance.manage) may list one payer's invoices only.
      const payerUserId = eqValue(filters, "payerUserId") as Id<"user"> | undefined;
      return {
        rows: await api.adminInvoices(status || payerUserId ? { status, payerUserId } : undefined),
        consumed: ["status", "payerUserId"],
      };
    },
    one: (api, id) => api.invoice(id as Id<"invoice">),
  },
  seasons: {
    async list(api) {
      const s = await api.adminSeasons();
      return {
        rows: s.seasons.map((r) => withId(r, r.season.id)),
        extra: { organizations: s.organizations, canManage: s.canManage },
      };
    },
    one: async (api, id) => withId(await api.adminSeason(id as Id<"season">), id),
    create: (api, vars: SeasonVariables, key) =>
      api.createSeason({
        idempotencyKey: key,
        ...vars,
        organizationScopeId: vars.organizationScopeId,
      }),
    update: (api, id, vars: SeasonStatusVariables, key) =>
      api.updateSeasonStatus({
        idempotencyKey: key,
        seasonId: id as Id<"season">,
        status: vars.status,
      }),
  },
  branches: {
    async list(api) {
      const s = await api.adminStructure();
      return { rows: flattenBranches(s), extra: { structure: s } };
    },
    async one(api, id) {
      const b = flattenBranches(await api.adminStructure()).find((x) => x.id === id);
      if (!b) throw Object.assign(new Error("Branch not found"), { statusCode: 404 });
      return b;
    },
    create: (api, vars: BranchVariables, key) => api.upsertBranch({ idempotencyKey: key, ...vars }),
    update: (api, id, vars: BranchVariables, key) =>
      api.upsertBranch({ idempotencyKey: key, ...vars, scopeId: id as Id<"scope"> }),
  },
  "registration-windows": {
    async list(api, filters) {
      const seasonId = eqValue(filters, "seasonId");
      if (!seasonId) return { rows: [] };
      return {
        rows: (await api.adminSeason(seasonId as Id<"season">)).windows,
        consumed: ["seasonId"],
      };
    },
    create: (api, vars: WindowVariables, key) =>
      api.upsertRegistrationWindow({ idempotencyKey: key, ...vars }),
    update: (api, id, vars: WindowVariables, key) =>
      api.upsertRegistrationWindow({ idempotencyKey: key, ...vars, windowId: id as Id<"window"> }),
  },
  "age-rules": {
    async list(api, filters) {
      const seasonId = eqValue(filters, "seasonId");
      if (!seasonId) return { rows: [] };
      return {
        rows: (await api.adminSeason(seasonId as Id<"season">)).ageRules,
        consumed: ["seasonId"],
      };
    },
    create: (api, vars: AgeRuleVariables, key) =>
      api.upsertAgeRule({ idempotencyKey: key, ...vars }),
    update: (api, id, vars: AgeRuleVariables, key) =>
      api.upsertAgeRule({ idempotencyKey: key, ...vars, ruleId: id as Id<"ageRule"> }),
  },
  sports: {
    async list(api) {
      const s = await api.adminSports();
      return {
        rows: s.sports.map((r) => withId(r, r.sportKey)),
        extra: { canManage: s.canManage },
      };
    },
    async update(api, id, vars: SportVariables, key) {
      const sportKey = id as SportKey;
      const t =
        "enabled" in vars
          ? await api.setSportEnabled({ idempotencyKey: key, sportKey, enabled: vars.enabled })
          : "activeAttributeKeys" in vars
            ? await api.setSportAttributes({
                idempotencyKey: key,
                sportKey,
                activeAttributeKeys: vars.activeAttributeKeys,
              })
            : await api.setSportTerminology({
                idempotencyKey: key,
                sportKey,
                terminology: vars.terminology,
              });
      return withId(t, sportKey);
    },
  },
  announcements: {
    async list(api) {
      return { rows: await api.announcements() };
    },
  },

  // --- settings (API: account, business entities, academies, scope settings) ---
  account: {
    one: (api) => api.account(),
    update: (api, _id, vars: { name: string }, key) =>
      api.renameAccount({ idempotencyKey: key, name: vars.name }),
  },
  "business-entities": {
    async list(api) {
      return { rows: await api.businessEntities() };
    },
    create: (api, vars: BusinessEntityInput, key) =>
      api.createBusinessEntity({ idempotencyKey: key, ...vars }),
    update: (api, id, vars: BusinessEntityPatch, key) =>
      api.updateBusinessEntity({ idempotencyKey: key, id: id as BusinessEntityId, patch: vars }),
  },
  academies: {
    async list(api) {
      return { rows: await api.accountAcademies() };
    },
  },
  "scope-settings": {
    one: async (api, id) => ({ id, values: await api.scopeSettings(id) }),
    update: async (api, id, vars: { values: SettingsValues }, key) => ({
      id,
      values: await api.saveScopeSettings({ idempotencyKey: key, key: id, values: vars.values }),
    }),
  },
};

// --- client-side filter / sort / page ------------------------------------------------

const at = (row: BaseRecord, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined),
      row,
    );

function matches(row: BaseRecord, f: CrudFilter): boolean {
  if (!("field" in f)) {
    const parts = f.value.map((x) => matches(row, x));
    return f.operator === "or" ? parts.some(Boolean) : parts.every(Boolean);
  }
  const v = at(row, f.field);
  const want = f.value;
  if (want === undefined || want === null || want === "") return true;
  switch (f.operator) {
    case "eq":
      return Array.isArray(v) ? v.includes(want) : v === want;
    case "ne":
      return v !== want;
    case "in":
      return Array.isArray(want) && want.includes(v);
    case "nin":
      return Array.isArray(want) && !want.includes(v);
    case "contains":
      return String(v ?? "")
        .toLowerCase()
        .includes(String(want).toLowerCase());
    case "gte":
      return (v as number) >= want;
    case "lte":
      return (v as number) <= want;
    case "gt":
      return (v as number) > want;
    case "lt":
      return (v as number) < want;
    case "null":
      return v === null || v === undefined;
    case "nnull":
      return v !== null && v !== undefined;
    default:
      return true;
  }
}

function sortRows(rows: BaseRecord[], sorters: CrudSort[] | undefined): BaseRecord[] {
  if (!sorters?.length) return rows;
  return [...rows].sort((a, b) => {
    for (const s of sorters) {
      const x = at(a, s.field);
      const y = at(b, s.field);
      const c =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true });
      if (c !== 0) return s.order === "desc" ? -c : c;
    }
    return 0;
  });
}

function page(rows: BaseRecord[], p: Pagination | undefined): BaseRecord[] {
  if (!p || p.mode === "off" || p.mode === "client") return rows;
  const size = p.pageSize ?? 10;
  const start = ((p.currentPage ?? 1) - 1) * size;
  return rows.slice(start, start + size);
}

const handlerFor = (resource: string): ResourceHandler => {
  const h = HANDLERS[resource];
  if (!h) throw { statusCode: 404, message: `No data for “${resource}” yet.`, code: "not_found" };
  return h;
};

const unsupported = (resource: string, op: string) => ({
  statusCode: 501,
  code: "unavailable",
  message: `${op} isn't available for ${resource}.`,
});

// --- custom (non-list reads and one-off commands) ------------------------------------

type CustomRoute = (api: AcademorixClient, params: CustomParams, key: Key) => Promise<unknown>;

/** `useCustom` / `useCustomMutation` URLs. Reads are GET; commands are POST. */
const CUSTOM: Readonly<Record<string, CustomRoute>> = {
  "get admin/overview": (api) => api.adminOverview(),
  "get admin/structure": (api) => api.adminStructure(),
  "get admin/rollover-preview": (api, p) => {
    const q = p.query as { fromSeasonId: Id<"season">; toSeasonId: Id<"season"> };
    return api.adminRolloverPreview(q);
  },
  "post seasons/rollover": (api, p, key) => {
    const body = p.payload as {
      fromSeasonId: Id<"season">;
      toSeasonId: Id<"season">;
      teamIds?: readonly Id<"team">[];
    };
    return api.rolloverSeason({ idempotencyKey: key, ...body });
  },
  // Settings → Invoicing → business entity drawer: send for verification (KYB).
  "post business-entities/verification": (api, p, key) => {
    const body = p.payload as { id: BusinessEntityId };
    return api.requestEntityVerification({ idempotencyKey: key, id: body.id });
  },
  ...SCHEDULE_ROUTES,
};

export function createDataProvider(api: AcademorixClient): DataProvider {
  const archive = async (resource: string, ids: string[], meta?: MetaQuery) => {
    if (!isArchivable(resource)) throw unsupported(resource, "Archiving");
    const reason = (meta?.reason as string | undefined)?.trim();
    if (ARCHIVE_REASON_REQUIRED.has(resource) && !reason)
      throw { statusCode: 400, code: "invalid_argument", message: "Give a reason for archiving." };
    const key = (meta?.idempotencyKey as string | undefined) ?? newIdempotencyKey();
    return mapped(() =>
      api.archiveRecords({ idempotencyKey: key, resource, ids, ...(reason ? { reason } : {}) }),
    );
  };
  return {
    getApiUrl: () => "academorix://console",

    async getList({ resource, filters = [], sorters, pagination, meta }) {
      const h = handlerFor(resource);
      if (!h.list) throw unsupported(resource, "Listing");
      const res = await mapped(() => h.list!(api, filters, meta));
      const rest = filters.filter((f) => !("field" in f) || !res.consumed?.includes(f.field));
      // The header scope switcher: `meta.scopePath` wins, else the console-wide active scope;
      // `meta.scopePath: null` opts a list out (e.g. the structure tree itself).
      const scopePath =
        meta && "scopePath" in meta ? (meta.scopePath as string | null) : activeScope.path();
      const scoped = scopePath
        ? filterRowsToScope(res.rows, scopePath, await scopeIndex(api))
        : res.rows;
      const filtered = scoped.filter((r) => rest.every((f) => matches(r, f)));
      const sorted = sortRows(filtered, sorters);
      return {
        data: page(sorted, pagination),
        total: filtered.length,
        ...res.extra,
      } as GetListResponse<never>;
    },

    async getOne({ resource, id, meta }) {
      const h = handlerFor(resource);
      if (h.one) return { data: (await mapped(() => h.one!(api, String(id), meta))) as never };
      if (!h.list) throw unsupported(resource, "Reading");
      const { rows } = await mapped(() => h.list!(api, [], meta));
      const row = rows.find((r) => String(r.id) === String(id));
      if (!row) throw { statusCode: 404, code: "not_found", message: "Not found." };
      return { data: row as never };
    },

    async getMany({ resource, ids, meta }) {
      const h = handlerFor(resource);
      if (!h.list) throw unsupported(resource, "Reading");
      const { rows } = await mapped(() => h.list!(api, [], meta));
      const want = new Set(ids.map(String));
      return { data: rows.filter((r) => want.has(String(r.id))) as never[] };
    },

    async create({ resource, variables, meta }) {
      const h = handlerFor(resource);
      if (!h.create) throw unsupported(resource, "Creating");
      const key = (meta?.idempotencyKey as string | undefined) ?? newIdempotencyKey();
      return { data: (await mapped(() => h.create!(api, variables as never, key, meta))) as never };
    },

    async update({ resource, id, variables, meta }) {
      const h = handlerFor(resource);
      if (!h.update) throw unsupported(resource, "Editing");
      const key = (meta?.idempotencyKey as string | undefined) ?? newIdempotencyKey();
      return {
        data: (await mapped(() =>
          h.update!(api, String(id), variables as never, key, meta),
        )) as never,
      };
    },

    async updateMany({ resource, ids, variables, meta }) {
      const h = handlerFor(resource);
      if (!h.update) throw unsupported(resource, "Bulk editing");
      const base = (meta?.idempotencyKey as string | undefined) ?? newIdempotencyKey();
      const data = [];
      // One key per record, derived from the intent's key, so a retry replays each write.
      for (const id of ids)
        data.push(
          await mapped(() => h.update!(api, String(id), variables as never, `${base}:${id}`, meta)),
        );
      return { data: data as never[] };
    },

    // Nothing in the console hard-deletes: `useDelete` / `useDeleteMany` archive through
    // `archiveRecords`. `meta.reason` carries the reason where the domain needs one
    // (ARCHIVE_REASON_REQUIRED); `meta.idempotencyKey` makes a retry replay.
    async deleteOne({ resource, id, meta }) {
      const r = await archive(resource, [String(id)], meta);
      const failed = r.failed[0];
      if (failed) throw { statusCode: 412, code: "failed_precondition", message: failed.reason };
      return { data: { id } as never };
    },

    async deleteMany({ resource, ids, meta }) {
      const r = await archive(resource, ids.map(String), meta);
      // Partial success is success: the caller reads `failed` from the response to report it.
      if (r.archived.length === 0 && r.failed.length)
        throw { statusCode: 412, code: "failed_precondition", message: r.failed[0]!.reason };
      return { data: r.archived.map((id) => ({ id })) as never[], failed: r.failed } as never;
    },

    async custom({ url, method, ...params }) {
      const route = CUSTOM[`${method} ${url}`];
      if (!route)
        throw {
          statusCode: 404,
          code: "not_found",
          message: `Unknown console call ${method} ${url}`,
        };
      const key = (params.meta?.idempotencyKey as string | undefined) ?? newIdempotencyKey();
      return { data: (await mapped(() => route(api, { url, method, ...params }, key))) as never };
    },
  };
}

/** Resources the data provider can serve (the rest are nav-only until their module lands). */
export const DATA_RESOURCES = Object.keys(HANDLERS);
