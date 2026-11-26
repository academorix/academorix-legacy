import type { TenancySnapshot } from "@academorix/api";
import { levelLabel, type ScopeNode, type ScopeTypeSet } from "@academorix/domain";
import { useI18n, useOptionalI18n } from "@academorix/i18n/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { localizeScopeOptions, scopeLevelWord } from "./labels";
import {
  buildTenancyModel,
  resolveActiveScope,
  type ScopeOption,
  type TenancyModel,
} from "./model";

/*
 * TenantProvider — the active tenant, the active scope, the tenant's scope levels, branding
 * and flags for everything below it. Platform-agnostic: data, persistence, the tenant switch
 * and the permission check are all injected, so the same provider serves the console (Refine,
 * localStorage) and the app (React Query, SecureStore).
 *
 * Security: the provider never *decides* a tenant or scope. `switchTenant` asks the server
 * (which validates the id against memberships); the active scope is a view filter honoured
 * only when it names a node inside the caller's grants, and the server re-checks it.
 */

/** The permission check `useCan` delegates to (iam lives server-side; this is its mirror). */
export type PermissionCheck = (
  permission: string,
  scope: ScopeNode | null,
  model: TenancyModel,
) => boolean;

/** Where the active scope is remembered, per tenant. Sync on web, may be async on native. */
export interface ScopeStorage {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string | null): void | Promise<void>;
}

export interface TenantProviderProps {
  /** From `useTenancy()`; undefined while loading. */
  snapshot: TenancySnapshot | undefined;
  /** Why the snapshot failed to load (undefined while loading or once loaded) and a retry. */
  error?: unknown;
  onRetry?: () => void;
  /** The product's level definition (the app passes its preset; this package names none). */
  scopeTypes: ScopeTypeSet;
  /** Calls `identity.switchTenant` (e.g. `useSwitchTenant().mutateAsync`). */
  onSwitchTenant?: (tenantId: string) => Promise<unknown>;
  /** Called when the active scope changes (after validation), e.g. to refetch lists. */
  onActiveScopeChange?: (scope: ScopeNode | null) => void;
  /** Permission check for `useCan`. Without one, `useCan` answers false (fail closed). */
  can?: PermissionCheck;
  /**
   * Where the active scope is remembered, under the key `scope.<tenantId>`. The app's adapter
   * adds its own namespace (e.g. `<product>.scope.<tenantId>`).
   */
  storage?: ScopeStorage;
  children: ReactNode;
}

export interface TenancyValue {
  status: "loading" | "ready";
  model: TenancyModel | null;
  activeScope: ScopeNode | null;
  setActiveScope(id: string | null): void;
  switchTenant(tenantId: string): Promise<void>;
  switching: boolean;
  can: PermissionCheck;
  /** The product's level definition, available before the snapshot loads. */
  scopeTypes: ScopeTypeSet;
  error: unknown;
  retry: (() => void) | undefined;
}

const TenancyContext = createContext<TenancyValue | null>(null);
const storageKey = (tenantId: string) => `scope.${tenantId}`;
const denyAll: PermissionCheck = () => false;

export function TenantProvider({
  snapshot,
  error,
  onRetry,
  scopeTypes,
  onSwitchTenant,
  onActiveScopeChange,
  can = denyAll,
  storage,
  children,
}: TenantProviderProps) {
  const model = useMemo(
    () => (snapshot ? buildTenancyModel(snapshot, scopeTypes) : null),
    [snapshot, scopeTypes],
  );
  const tenantId = model?.tenant.id ?? null;
  const [requested, setRequested] = useState<{ tenantId: string; id: string | null } | null>(null);
  const [switching, setSwitching] = useState(false);

  // Restore the remembered scope for this tenant.
  useEffect(() => {
    if (!tenantId || !storage) return;
    let live = true;
    void Promise.resolve(storage.get(storageKey(tenantId))).then((id) => {
      if (live) setRequested((r) => (r?.tenantId === tenantId ? r : { tenantId, id }));
    });
    return () => {
      live = false;
    };
  }, [tenantId, storage]);

  const activeScope = useMemo(
    () =>
      model && requested?.tenantId === model.tenant.id
        ? resolveActiveScope(model, requested.id)
        : null,
    [model, requested],
  );

  const setActiveScope = useCallback(
    (id: string | null) => {
      if (!model) return;
      const next = resolveActiveScope(model, id);
      setRequested({ tenantId: model.tenant.id, id: next?.id ?? null });
      void storage?.set(storageKey(model.tenant.id), next?.id ?? null);
      onActiveScopeChange?.(next);
    },
    [model, storage, onActiveScopeChange],
  );

  const switchTenant = useCallback(
    async (id: string) => {
      if (!onSwitchTenant || id === tenantId) return;
      setSwitching(true);
      try {
        await onSwitchTenant(id);
      } finally {
        setSwitching(false);
      }
    },
    [onSwitchTenant, tenantId],
  );

  const value = useMemo<TenancyValue>(
    () => ({
      status: model ? "ready" : "loading",
      model,
      activeScope,
      setActiveScope,
      switchTenant,
      switching,
      can,
      scopeTypes,
      error: model ? undefined : error,
      retry: onRetry,
    }),
    [model, activeScope, setActiveScope, switchTenant, switching, can, scopeTypes, error, onRetry],
  );
  return <TenancyContext.Provider value={value}>{children}</TenancyContext.Provider>;
}

export function useTenancyContext(): TenancyValue {
  const v = useContext(TenancyContext);
  if (!v) throw new Error("Tenancy hooks must be used inside <TenantProvider>");
  return v;
}

/** The active tenant, its account, branding, flags and the tenant switch. */
export function useTenant() {
  const { model, status, switchTenant, switching } = useTenancyContext();
  return {
    status,
    tenant: model?.tenant ?? null,
    account: model?.account ?? null,
    memberships: model?.memberships ?? [],
    branding: model?.branding ?? null,
    flags: model?.flags ?? {},
    consoleRole: model?.consoleRole ?? null,
    canSwitchTenant: model?.canSwitchTenant ?? false,
    switchTenant,
    switching,
  };
}

const NO_OPTIONS: readonly ScopeOption[] = [];

/**
 * The scope lists are filtered to (null = everything the caller may see) and its options, in the
 * reader's language ("All branches" / "Все: филиалы"). Needs the app's `I18nProvider` above it.
 */
export function useActiveScope() {
  return useScopeOf(useTenancyContext());
}

/**
 * `useActiveScope` for a screen that may render before any tenant is active — the personal
 * onboarding journey of a member who has only just accepted an invite (ACA-2143). Outside a
 * `TenantProvider`, or before its snapshot loads, it answers "All" with no options and a no-op
 * `setScope` instead of throwing. It never picks a tenant or a scope itself.
 */
export function useOptionalActiveScope() {
  return useScopeOf(useContext(TenancyContext));
}

const noScopeChange = () => undefined;

function useScopeOf(v: TenancyValue | null) {
  const model = v?.model ?? null;
  const activeScope = v?.activeScope ?? null;
  const setActiveScope = v?.setActiveScope ?? noScopeChange;
  const { t, definition } = useI18n();
  const language = definition.catalog;
  const options = useMemo(
    () =>
      model ? localizeScopeOptions(model.scopeOptions, model.levels, { t, language }) : NO_OPTIONS,
    [model, t, language],
  );
  return {
    scope: activeScope,
    path: activeScope?.path ?? null,
    setScope: setActiveScope,
    options,
    /** Grants on more than one scope (the mobile chip's rule). */
    multiScope: model?.multiScope ?? false,
    selectable: model?.selectable ?? [],
  };
}

/** The tenant's levels (enabled, visible) and its tree. */
export function useScopeLevels() {
  const { model, scopeTypes, error, retry } = useTenancyContext();
  return {
    /** Set when the tenancy snapshot failed to load (levels stay null); `retry` reloads it. */
    error,
    retry,
    levels: model?.levels ?? null,
    visibleLevels: model?.visibleLevels ?? [],
    scopes: model?.scopes ?? [],
    scopeTypes: model?.scopeTypes ?? scopeTypes,
  };
}

/**
 * `label("branch")` → the tenant's word ("Campus"); `label("team", { plural: true })` → "Squads".
 * In the reader's language (catalogue `scope.<level>.one|other`, the tenant's renames winning), so
 * an Arabic reader never sees the English default (ACA-2154). Outside an `<I18nProvider>` it falls
 * back to the level's own label.
 */
export function useScopeLabel() {
  const { model } = useTenancyContext();
  const i18n = useOptionalI18n();
  const t = i18n?.t;
  const language = i18n?.definition.catalog;
  return useCallback(
    (key: string, opts?: { plural?: boolean }) => {
      if (!model) return key;
      if (!t || !language) return levelLabel(model.levels, key, opts);
      return scopeLevelWord(model.levels, key, { t, language }, opts);
    },
    [model, t, language],
  );
}

/**
 * Backlog J9: "All <the tenant's plural word for a level>" in the reader's language, worded exactly
 * as the scope switcher words it (catalogue `scope.all`, the tenant's renames winning). For list
 * filters ("All campuses", "All squads") so no screen hard-codes a level word (AGENTS.md rule 10).
 * `fallback` is shown until the tenancy snapshot has loaded.
 */
export function useAllOfLevel() {
  const { model } = useTenancyContext();
  const { t, definition } = useI18n();
  const language = definition.catalog;
  return useCallback(
    (key: string, fallback: string) => {
      if (!model) return fallback;
      const word = scopeLevelWord(model.levels, key, { t, language }, { plural: true });
      return t.dynamic("scope.all", fallback, {
        levelPlural: word.toLocaleLowerCase(language),
      });
    },
    [model, t, language],
  );
}

/**
 * Whether the caller may do `permission` in `scope` (default: the active scope). The check
 * is injected (the app wires it to its iam mirror / access control); it hides UI only —
 * the server's answer is what counts.
 */
export function useCan(permission: string, scope?: ScopeNode | null): boolean {
  const { model, activeScope, can } = useTenancyContext();
  if (!model) return false;
  return can(permission, scope === undefined ? activeScope : scope, model);
}
