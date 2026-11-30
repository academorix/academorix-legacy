import type { AcademorixClient, BusinessEntityPatch, SettingsValues } from "@academorix/api";
import type { BusinessEntityId, Id, SportKey } from "@academorix/domain";
import type { BaseRecord, CrudFilter, LogicalFilter, MetaQuery } from "@refinedev/core";

import { REFINE_MAP, type RefineOp, type RefineOps } from "./generated/data-map";
import type {
  AgeRuleVariables,
  BranchRecord,
  BranchVariables,
  SportVariables,
  WindowVariables,
} from "./records";

/*
 * What the data provider reads and writes per resource (ACA-184). A resource's plain operations
 * come from the generated Refine map (`generated/data-map.ts`, `pnpm gen:hooks`, the `refine`
 * section of packages/academorix/api/hooks.config.json): one registry endpoint and client method
 * each. `SPECIAL` keeps what one endpoint call cannot express, each with a one-line reason; an
 * operation there wins over a generated one of the same resource.
 */

export type Rows = readonly BaseRecord[];
export type Key = string;

export interface ResourceHandler {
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

export interface ListResult {
  rows: Rows;
  /** Filters the handler already applied server-side (by field). */
  consumed?: readonly string[];
  /** Read-model extras returned next to the rows (e.g. `canManage`). */
  extra?: Record<string, unknown>;
}

export const eqValue = (filters: CrudFilter[], field: string): string | undefined => {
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

/** Read a dot path (`athlete.id`) off a value. */
export const at = (row: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined),
      row,
    );

type ClientCall = (input?: unknown) => Promise<unknown>;
/** The client method an operation names (called on the client, so `this` holds). */
const invoke = (api: AcademorixClient, op: RefineOp, input?: unknown): Promise<unknown> =>
  (api as unknown as Record<string, ClientCall>)[op.call]!(input);

/** One resource's handler from its generated operations. */
export function generated(ops: RefineOps): ResourceHandler {
  const h: ResourceHandler = {};
  const { getList, getOne, create, update } = ops;
  if (getList)
    h.list = async (api, filters) => {
      const fields = getList.filters ?? [];
      const res = await invoke(
        api,
        getList,
        fields.length ? Object.fromEntries(fields.map((f) => [f, eqValue(filters, f)])) : undefined,
      );
      const rows = (getList.rows ? at(res, getList.rows) : res) as Rows;
      const idPath = getList.id;
      return {
        rows: idPath ? rows.map((r) => withId(r, String(at(r, idPath)))) : rows,
        ...(fields.length ? { consumed: fields } : {}),
        ...(getList.extra
          ? { extra: Object.fromEntries(getList.extra.map((k) => [k, at(res, k)])) }
          : {}),
      };
    };
  if (getOne)
    h.one = async (api, id) => {
      const row = (await invoke(api, getOne, id)) as BaseRecord;
      return getOne.stampId ? withId(row, id) : row;
    };
  if (create)
    h.create = (api, vars: object, key) =>
      invoke(api, create, { idempotencyKey: key, ...vars }) as Promise<BaseRecord>;
  if (update)
    h.update = (api, id, vars: object, key) =>
      invoke(api, update, {
        idempotencyKey: key,
        ...vars,
        [update.idParam ?? "id"]: id,
      }) as Promise<BaseRecord>;
  return h;
}

/**
 * What the generated map cannot serve, with its reason. An operation here wins over a generated
 * one of the same resource.
 */
const SPECIAL: Readonly<Record<string, ResourceHandler>> = {
  // The client's adminTeams / team compose two endpoints (the teams and their events): no single
  // registry endpoint serves them.
  teams: {
    async list(api) {
      return { rows: (await api.adminTeams()).map((r) => withId(r, r.team.id)) };
    },
    one: (api, id) => api.team(id as Id<"team">),
  },
  // Branches are flattened out of the structure tree (organization → branches), keeping the tree.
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
  // A season's windows and age rules are children of the season read, listed only for one season.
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
  // One edit form, three endpoints: the variables decide which (enabled · attributes · terminology).
  sports: {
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
  // The account is a singleton: no id goes to the API.
  account: {
    one: (api) => api.account(),
    update: (api, _id, vars: { name: string }, key) =>
      api.renameAccount({ idempotencyKey: key, name: vars.name }),
  },
  // The edit is a patch nested under the entity id (`{ id, patch }`), not the variables spread.
  "business-entities": {
    update: (api, id, vars: BusinessEntityPatch, key) =>
      api.updateBusinessEntity({ idempotencyKey: key, id: id as BusinessEntityId, patch: vars }),
  },
  // Scope settings answer `{ id, values }` around a values map keyed by the settings key.
  "scope-settings": {
    one: async (api, id) => ({ id, values: await api.scopeSettings(id) }),
    update: async (api, id, vars: { values: SettingsValues }, key) => ({
      id,
      values: await api.saveScopeSettings({ idempotencyKey: key, key: id, values: vars.values }),
    }),
  },
};

export const HANDLERS: Readonly<Record<string, ResourceHandler>> = Object.fromEntries(
  [...new Set([...Object.keys(REFINE_MAP), ...Object.keys(SPECIAL)])].map((resource) => [
    resource,
    {
      ...(resource in REFINE_MAP ? generated(REFINE_MAP[resource as keyof typeof REFINE_MAP]) : {}),
      ...SPECIAL[resource],
    },
  ]),
);

/** Resources the data provider can serve (the rest are nav-only until their module lands). */
export const DATA_RESOURCES = Object.keys(HANDLERS);
