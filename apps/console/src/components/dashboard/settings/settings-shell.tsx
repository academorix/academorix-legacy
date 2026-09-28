import { ArrowLeft, ChevronRight } from "@gravity-ui/icons";
import { Label, ListBox, SearchField, Select } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { clsx } from "clsx";
import { Suspense, useMemo, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";

import { useConsoleSession } from "@/lib/console-session";

import { useMediaQuery } from "../crud/use-media-query";
import { initialsOf } from "../labels";
import { InitialsAvatar, RowsSkeleton } from "../ui";
import { SETTINGS_ITEMS, type SettingsItem } from "./registry";
import { SettingsScopeProvider, useSettingsScope } from "./scope";

/*
 * The settings shell (Shopify-admin style). ≥ 900px: the primary sidebar collapses to its
 * icon rail (ConsoleShell does that for /settings/*) and this secondary sidebar sits next
 * to it — back link, search, the tenant block (owners/admins only), the scope block, the
 * user. Content is a centred ~720px column. Below 900px the sidebar IS the /settings
 * index page and each item pushes its own page.
 */

const LAST_KEY = "academorix.console.lastRoute";

/** Remember the last route outside settings (for "← Settings"). Called by ConsoleShell. */
export function rememberRoute(pathname: string, search: string) {
  if (pathname.startsWith("/settings")) return;
  try {
    window.sessionStorage.setItem(LAST_KEY, pathname + search);
  } catch {
    /* storage blocked */
  }
}

function lastRoute(): string {
  try {
    return window.sessionStorage.getItem(LAST_KEY) ?? "/";
  } catch {
    return "/";
  }
}

const matches = (i: SettingsItem, q: string) =>
  !q || [i.label, i.description, ...(i.keywords ?? [])].some((s) => s.toLowerCase().includes(q));

function ItemLink({ item, onNavigate }: { item: SettingsItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <li>
      <NavLink
        className={({ isActive }) =>
          clsx(
            "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm",
            "hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus",
            isActive ? "bg-surface-secondary font-semibold" : "text-foreground/90",
          )
        }
        to={`/settings/${item.id}`}
        onClick={onNavigate}
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      </NavLink>
    </li>
  );
}

/** The mobile index variant: bigger rows with descriptions and a chevron. */
function IndexRow({ item }: { item: SettingsItem }) {
  const Icon = item.icon;
  return (
    <li className="border-t border-separator first:border-t-0">
      <Link
        className="flex items-center gap-3 px-4 py-3 hover:bg-surface-secondary"
        to={`/settings/${item.id}`}
      >
        <Icon aria-hidden className="size-5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{item.label}</span>
          <span className="type-small block text-muted">{item.description}</span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
      </Link>
    </li>
  );
}

function SettingsNav({ variant }: { variant: "sidebar" | "index" }) {
  const { me } = useConsoleSession();
  const { structure, scopes, scope, setScope } = useSettingsScope();
  const tenantAccess = useCan({ resource: "tenant-settings", action: "list" });
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const showTenant = tenantAccess.data?.can ?? false;
  const tenantItems = SETTINGS_ITEMS.filter((i) => i.level === "tenant" && matches(i, q));
  const scopeItems = SETTINGS_ITEMS.filter((i) => i.level === "scope" && matches(i, q));
  const branchCount = structure?.organizations.reduce((n, o) => n + o.branches.length, 0) ?? 0;
  const List = variant === "sidebar" ? "ul" : "ul";
  const Row = variant === "sidebar" ? ItemLink : IndexRow;

  return (
    <div
      className={clsx(
        "flex min-h-0 flex-1 flex-col",
        variant === "sidebar" ? "gap-3 p-3" : "gap-4",
      )}
    >
      <Link
        className="type-small inline-flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 font-semibold hover:bg-surface-secondary"
        to={lastRoute()}
      >
        <ArrowLeft aria-hidden className="size-4" />
        Settings
      </Link>

      <SearchField
        aria-label="Search settings"
        className="w-full"
        value={filter}
        onChange={setFilter}
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder="Search settings" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>

      {showTenant && tenantItems.length ? (
        <section
          aria-label="Academy settings"
          className={
            variant === "index" ? "rounded-xl border border-separator bg-surface" : undefined
          }
        >
          <div
            className={clsx(
              "flex items-center gap-2.5",
              variant === "sidebar" ? "px-2.5 pb-1.5" : "px-4 pt-3 pb-2",
            )}
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">
                {structure?.tenant.name ?? "Academy"}
              </span>
              <span className="type-caption block text-muted tabular-nums">
                {branchCount} {branchCount === 1 ? "branch" : "branches"}
              </span>
            </span>
          </div>
          <List className={variant === "sidebar" ? "space-y-0.5" : undefined}>
            {tenantItems.map((i) => (
              <Row key={i.id} item={i} />
            ))}
          </List>
        </section>
      ) : null}

      {showTenant ? <hr className="border-separator" /> : null}

      <section
        aria-label="Organization and branch settings"
        className={
          variant === "index" ? "rounded-xl border border-separator bg-surface" : undefined
        }
      >
        <div className={variant === "sidebar" ? "px-1 pb-2" : "px-4 pt-3 pb-2"}>
          {scope ? (
            <div className="mb-2 flex items-center gap-2.5 px-1.5">
              <InitialsAvatar className="size-8 rounded-md" text={initialsOf(scope.name)} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{scope.name}</span>
                <span className="block truncate font-mono text-[11px] text-muted">
                  {scope.path}
                </span>
              </span>
            </div>
          ) : null}
          {scopes.length > 1 ? (
            <Select
              aria-label="Organization or branch"
              className="w-full"
              selectedKey={scope?.id ?? null}
              onSelectionChange={(k) => k !== null && setScope(String(k))}
            >
              <Label className="sr-only">Organization or branch</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {scopes.map((s) => (
                    <ListBox.Item key={s.id} id={s.id} textValue={s.name}>
                      <span className={s.kind === "branch" ? "ps-4" : "font-semibold"}>
                        {s.name}
                      </span>
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : null}
        </div>
        <List className={variant === "sidebar" ? "space-y-0.5" : undefined}>
          {scopeItems.map((i) => (
            <Row key={i.id} item={i} />
          ))}
        </List>
      </section>

      {!tenantItems.length && !scopeItems.length ? (
        <p className="type-small px-2 text-muted">No settings match “{filter}”.</p>
      ) : null}

      {variant === "sidebar" ? <div className="flex-1" /> : null}
      {me ? (
        <div className="flex items-center gap-2.5 border-t border-separator px-1.5 pt-3">
          <InitialsAvatar text={initialsOf(`${me.user.firstName} ${me.user.lastName}`)} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">
              {me.user.firstName} {me.user.lastName}
            </span>
            <span className="type-caption block truncate text-muted">{me.user.email}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}

function FirstItemRedirect() {
  const tenantAccess = useCan({ resource: "tenant-settings", action: "list" });
  if (tenantAccess.isPending) return null;
  return (
    <Navigate
      replace
      to={tenantAccess.data?.can ? "/settings/organization" : "/settings/general"}
    />
  );
}

function ContentSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[720px] px-4 py-6">
      <RowsSkeleton label="Loading settings" rows={6} />
    </div>
  );
}

/** /settings — the shell around every settings page. */
export function SettingsLayout() {
  const wide = useMediaQuery("(min-width: 900px)");
  const { pathname } = useLocation();
  const atIndex = pathname.replace(/\/$/, "") === "/settings";

  return (
    <SettingsScopeProvider>
      {wide ? (
        <div className="flex min-h-[calc(100dvh-3.5rem)]">
          <aside
            aria-label="Settings"
            className="sticky top-14 flex h-[calc(100dvh-3.5rem)] w-60 shrink-0 flex-col overflow-y-auto border-e border-separator"
          >
            <SettingsNav variant="sidebar" />
          </aside>
          <div className="min-w-0 flex-1">
            <Suspense fallback={<ContentSkeleton />}>{atIndex ? <FirstItemRedirect /> : <Outlet />}</Suspense>
          </div>
        </div>
      ) : atIndex ? (
        <div className="mx-auto w-full max-w-[720px] px-4 py-5">
          <title>Settings · Academorix Console</title>
          <h1 className="type-h2 mb-4">Settings</h1>
          <SettingsNav variant="index" />
        </div>
      ) : (
        <div>
          <div className="mx-auto w-full max-w-[720px] px-4 pt-4">
            <Link
              className="type-small inline-flex items-center gap-1.5 font-semibold"
              to="/settings"
            >
              <ArrowLeft aria-hidden className="size-4" />
              Settings
            </Link>
          </div>
          <Suspense fallback={<ContentSkeleton />}>
            <Outlet />
          </Suspense>
        </div>
      )}
    </SettingsScopeProvider>
  );
}

export function useScopeKey(page: string, level: "tenant" | "scope"): string | null {
  const { scope } = useSettingsScope();
  return useMemo(
    () => (level === "tenant" ? `tenant:${page}` : scope ? `${scope.id}:${page}` : null),
    [level, page, scope],
  );
}

