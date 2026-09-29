import {
  BUSINESS_TYPES,
  type Account,
  type BusinessEntity,
  type BusinessEntityId,
  type Role,
  type Tenant,
  type User,
} from "@academorix/domain";

import { ApiError } from "../errors";
import type { AccountAcademy, SettingsApi, SettingsValues } from "../settings";
import type { World } from "./world";
import type { RecordAudit } from "./audit";

/*
 * FIXTURE settings: the account, its business entities, its academies and per-scope
 * settings values. This is the ONE business-entity store — commerce is handed the same
 * array (by reference) to resolve invoice issuers, so an edit on Settings → Organization
 * reaches invoicing immediately. In memory; a reload resets it.
 */

export interface SettingsModuleContext {
  /** Records an audit event for a write (see fixtures/audit.ts). Optional so modules test alone. */
  recordAudit?: RecordAudit;
  world: World;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  /** The session's tenant and the caller's console role in it (from the tenancy module). */
  active: (u: User) => { tenant: Tenant; consoleRole: Role | null };
}

const ACCOUNT_ROLES: readonly Role[] = ["owner", "admin"];

/** Seed entities — ids are the ones the console and commerce have always used. */
export function seedBusinessEntities(accountId: Account["id"]): BusinessEntity[] {
  return [
    {
      id: "ent_elite_llc",
      accountId,
      legalName: "Elite Sports Academy LLC",
      country: "AE",
      type: "company",
      vatNumber: "100234567800003",
      crNumber: "CN-2231456",
      address: "Al Wasl Rd, Dubai",
      status: "active",
      assignedScopeIds: ["scp_org_sport"],
    },
    {
      id: "ent_aquatics_ksa",
      accountId,
      legalName: "Elite Aquatics Arabia Co.",
      country: "SA",
      type: "company",
      vatNumber: null,
      crNumber: "1010987654",
      address: "King Fahd Rd, Riyadh",
      status: "active",
      assignedScopeIds: ["scp_org_aquatics"],
    },
    {
      id: "ent_haddad",
      accountId,
      legalName: "Omar Haddad",
      country: "AE",
      type: "individual",
      vatNumber: null,
      crNumber: null,
      address: "Dubai",
      status: "archived",
      assignedScopeIds: [],
    },
  ];
}

export function settingsModule(ctx: SettingsModuleContext) {
  const { world, currentUser, run, idempotent } = ctx;
  const accounts = world.tenancy.accounts;
  /** Mutated in place — commerce holds the same array. */
  const entities: BusinessEntity[] = world.demo ? seedBusinessEntities(world.tenant.accountId) : [];
  const settings = new Map<string, SettingsValues>();
  let seq = 0;

  const accountFor = (u: User) => {
    const { tenant } = ctx.active(u);
    const account = accounts.find((a) => a.id === tenant.accountId);
    if (!account) throw new ApiError("not_found", "Account not found");
    return { account, tenant };
  };

  /** Owners and admins only — for reads too (the account is private to who runs it). */
  const requireAccountAdmin = (u: User) => {
    const { consoleRole } = ctx.active(u);
    if (!consoleRole || !ACCOUNT_ROLES.includes(consoleRole))
      throw new ApiError("permission_denied", "Only owners and admins can manage the account");
    return accountFor(u);
  };

  const entityOr404 = (accountId: string, id: string) => {
    const e = entities.find((x) => x.id === id && x.accountId === accountId);
    if (!e) throw new ApiError("not_found", "Business entity not found");
    return e;
  };

  const replaceEntity = (next: BusinessEntity) => {
    const i = entities.findIndex((x) => x.id === next.id);
    entities[i] = next;
    return next;
  };

  const requireName = (v: string | undefined, what: string) => {
    if (v !== undefined && !v.trim()) throw new ApiError("invalid_argument", `Enter ${what}.`);
  };

  const methods: SettingsApi = {
    account: () => run(() => requireAccountAdmin(currentUser()).account),

    renameAccount: ({ idempotencyKey, name }) =>
      idempotent("renameAccount", idempotencyKey, () => {
        const { account } = requireAccountAdmin(currentUser());
        requireName(name, "an account name");
        account.name = name.trim();
        return account;
      }),

    businessEntities: () =>
      run(() => {
        const { account } = requireAccountAdmin(currentUser());
        return entities.filter((e) => e.accountId === account.id);
      }),

    createBusinessEntity: ({ idempotencyKey, ...input }) =>
      idempotent("createBusinessEntity", idempotencyKey, () => {
        const { account } = requireAccountAdmin(currentUser());
        requireName(input.legalName, "a legal name");
        const e: BusinessEntity = {
          id: `ent_${(++seq).toString(36).padStart(4, "0")}` as BusinessEntityId,
          accountId: account.id,
          status: "active",
          assignedScopeIds: [],
          ...input,
          legalName: input.legalName.trim(),
        };
        entities.push(e);
        return e;
      }),

    updateBusinessEntity: ({ idempotencyKey, id, patch }) =>
      idempotent("updateBusinessEntity", idempotencyKey, () => {
        const { account } = requireAccountAdmin(currentUser());
        requireName(patch.legalName, "a legal name");
        const e = entityOr404(account.id, id);
        const next = replaceEntity({ ...e, ...patch, id: e.id, accountId: e.accountId });
        ctx.recordAudit?.({
          action: "settings.updated",
          target: { type: "settings", id: e.id, label: e.legalName },
          before: e,
          after: next,
          idempotencyKey,
        });
        return next;
      }),

    setBusinessEntityStatus: ({ idempotencyKey, id, status }) =>
      idempotent("setBusinessEntityStatus", idempotencyKey, () => {
        const { account } = requireAccountAdmin(currentUser());
        const e = entityOr404(account.id, id);
        return replaceEntity({ ...e, status });
      }),

    accountAcademies: () =>
      run(() => {
        const { account } = requireAccountAdmin(currentUser());
        return world.tenancy.tenants
          .filter((t) => t.accountId === account.id)
          .map((t): AccountAcademy => ({
            id: t.id,
            slug: t.slug,
            name: t.name,
            businessType: t.businessType,
            businessTypeLabel: BUSINESS_TYPES[t.businessType]?.label ?? t.businessType,
            status: "active",
            brandColor: t.brandColor,
          }));
      }),

    // Settings values are namespaced by the active tenant, so two academies never share them.
    scopeSettings: (key) =>
      run(() => settings.get(`${accountFor(currentUser()).tenant.id}:${key}`) ?? {}),

    saveScopeSettings: ({ idempotencyKey, key, values }) =>
      idempotent("saveScopeSettings", idempotencyKey, () => {
        const { tenant } = requireAccountAdmin(currentUser());
        const k = `${tenant.id}:${key}`;
        const prev = settings.get(k) ?? {};
        const next = { ...prev, ...values };
        settings.set(k, next);
        ctx.recordAudit?.({
          action: "settings.updated",
          target: { type: "settings", id: key, label: key },
          before: prev,
          after: next,
          idempotencyKey,
        });
        return next;
      }),
  };

  return { methods, entities };
}
