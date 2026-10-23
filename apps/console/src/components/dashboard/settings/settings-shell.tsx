import { useTrack } from "@academorix/analytics/react";
import { avatarRoleFor } from "@academorix/domain";
import { ArrowLeft, ChevronRight } from "@gravity-ui/icons";
import { SearchField } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { clsx } from "clsx";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { OnboardingResumeCard } from "@/components/onboarding/resume-card";
import { useCanOpen } from "@/lib/access";
import { useI18n, useLabel, useT } from "@/lib/i18n";

import { useMediaQuery } from "../crud/use-media-query";
import { initialsOf } from "../labels";
import { TitleWithHelp } from "../help/page-help";
import { RoleAvatar } from "../role-avatar";
import { InitialsAvatar, FormSkeleton } from "../ui";
import { SETTINGS_ITEMS, settingsHref, useSettingsFlags, type SettingsItem } from "./registry";
import { SettingsScopeProvider, useSettingsScope } from "./scope";
import { EnumCombobox } from "../pickers";
import {
  FRAMEWORK_PAGES,
  SALES_SECTIONS,
  searchSettings,
  settingsRouteOf,
} from "./framework/model";

/*
 * The settings shell (Shopify-admin style). ≥ 900px: the primary sidebar collapses to its
 * icon rail (ConsoleShell does that for /settings/*) and this secondary sidebar sits next
 * to it — back link, search, the tenant block (owners/admins only), the scope block, the
 * user. Content is a centred ≤ 1024px column (launch feedback #47). Below 900px the sidebar IS the /settings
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

/** Matches translated and English label/description + keywords. */
const matches = (
  i: SettingsItem,
  q: string,
  label: (kind: "settings.item", id: string, fallback: string) => string,
) =>
  !q ||
  [
    label("settings.item", i.id, i.label),
    label("settings.item", `${i.id}.description`, i.description),
    i.label,
    i.description,
    ...(i.keywords ?? []),
  ].some((s) => s.toLowerCase().includes(q));

function ItemLink({ item, onNavigate }: { item: SettingsItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  const label = useLabel();
  return (
    <li>
      <NavLink
        className={({ isActive }) =>
          clsx(
            "flex items-center gap-3 rounded-md px-2.5 py-2 text-sm",
            "hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus",
            isActive ? "bg-surface-secondary font-semibold" : "text-foreground/90",
          )
        }
        to={settingsHref(item)}
        onClick={onNavigate}
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">
          {label("settings.item", item.id, item.label)}
        </span>
      </NavLink>
    </li>
  );
}

/** The mobile index variant: bigger rows with descriptions and a chevron. */
function IndexRow({ item }: { item: SettingsItem }) {
  const Icon = item.icon;
  const label = useLabel();
  return (
    <li className="border-t border-separator first:border-t-0">
      <Link
        className="flex items-center gap-3 px-4 py-3 hover:bg-surface-secondary"
        to={settingsHref(item)}
      >
        <Icon aria-hidden className="size-5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{label("settings.item", item.id, item.label)}</span>
          <span className="type-small block text-muted">
            {label("settings.item", `${item.id}.description`, item.description)}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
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
  const { t, locale } = useI18n();
  const label = useLabel();
  const showTenant = tenantAccess.data?.can ?? false;
  const canOpen = useCanOpen();
  const flagOn = useSettingsFlags();
  // Sections of a module switched off here, whose reads need a permission the person lacks
  // (the shared map in @academorix/iam's CONSOLE_AREAS), or whose plan capability is off.
  const visible = SETTINGS_ITEMS.filter((i) => canOpen(settingsHref(i)) && flagOn(i));
  const tenantItems = visible.filter((i) => i.level === "tenant" && matches(i, q, label));
  const scopeItems = visible.filter((i) => i.level === "scope" && matches(i, q, label));
  const branchCount = structure?.organizations.reduce((n, o) => n + o.branches.length, 0) ?? 0;
  // Spec 049 search: individual settings by label / description / keywords, in this language.
  const hits = useMemo(
    () =>
      searchSettings(
        filter,
        (k) => t.dynamic(k, k),
        new Set([
          ...FRAMEWORK_PAGES,
          ...SALES_SECTIONS.filter((s) => !s.groups).map((s) => s.page),
        ]),
      ),
    [filter, t],
  );
  const track = useTrack();
  const miss = !!q && !tenantItems.length && !scopeItems.length && !hits.length;
  useEffect(() => {
    if (!miss) return;
    const id = window.setTimeout(
      () => track("settings_search_miss", { query_length: q.length }),
      800,
    );
    return () => window.clearTimeout(id);
  }, [miss, q, track]);
  const List = variant === "sidebar" ? "ul" : "ul";
  const Row = variant === "sidebar" ? ItemLink : IndexRow;

  return (
    <div
      className={clsx(
        "flex min-h-0 flex-1 flex-col",
        variant === "sidebar" ? "gap-5 px-3 py-4" : "gap-4",
      )}
    >
      <Link
        className="type-small inline-flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 font-semibold hover:bg-surface-secondary"
        to={lastRoute()}
      >
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("console.settings.title")}
      </Link>

      <SearchField
        aria-label={t("console.settings.search")}
        className="w-full"
        value={filter}
        onChange={setFilter}
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t("console.settings.search")} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>

      {showTenant && tenantItems.length ? (
        <section
          aria-label={t("console.settings.academySettings")}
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
                {structure?.tenant.name ?? t("common.academy")}
              </span>
              <span className="type-caption block text-muted tabular-nums">
                {t("scope.count", {
                  count: branchCount,
                  level: t("scope.branch.one").toLocaleLowerCase(locale),
                  levelPlural: t("scope.branch.other").toLocaleLowerCase(locale),
                })}
              </span>
            </span>
          </div>
          <List className={variant === "sidebar" ? "space-y-1" : undefined}>
            {tenantItems.map((i) => (
              <Row key={i.id} item={i} />
            ))}
          </List>
        </section>
      ) : null}

      {showTenant ? <hr className="border-separator" /> : null}

      <section
        aria-label={t("console.settings.scopeSettings")}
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
            <EnumCombobox
              hideLabel
              label={t("console.settings.scopePicker")}
              options={scopes.map((s) => ({
                id: s.id,
                label: s.name,
                group: s.kind === "branch" ? "Branches" : "Academy",
              }))}
              value={scope?.id ?? null}
              onChange={(k) => k !== null && setScope(k)}
            />
          ) : null}
        </div>
        <List className={variant === "sidebar" ? "space-y-1" : undefined}>
          {scopeItems.map((i) => (
            <Row key={i.id} item={i} />
          ))}
        </List>
      </section>

      {hits.length ? (
        <section aria-label={t("settings.fw.search.heading")}>
          <p className="type-caption px-2.5 pb-1 font-semibold text-muted">
            {t("settings.fw.search.heading")}
          </p>
          <ul className="space-y-0.5">
            {hits.map((h) => (
              <li key={h.key}>
                <Link
                  className="block rounded-md px-2.5 py-1.5 text-sm hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
                  to={`/settings/${settingsRouteOf(h.page)}#setting-${h.key}`}
                >
                  <span className="block truncate">{h.label}</span>
                  <span className="type-caption block truncate text-muted">
                    {t.dynamic(`settingPage.${h.page}`, h.page)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!tenantItems.length && !scopeItems.length && !hits.length ? (
        <p className="type-small px-2 text-muted">{t("console.settings.noMatch", { filter })}</p>
      ) : null}

      {variant === "index" ? <SettingsUser /> : null}
    </div>
  );
}

/** The signed-in person, under the settings nav (sidebar footer, or the end of the index). */
function SettingsUser() {
  const { me } = useConsoleSession();
  if (!me) return null;
  return (
    <div className="flex min-w-0 items-center gap-3 px-1.5">
      <RoleAvatar
        name={`${me.user.firstName} ${me.user.lastName}`}
        role={avatarRoleFor(me.consoleRole ?? "viewer")}
      />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">
          {me.user.firstName} {me.user.lastName}
        </span>
        <span className="type-caption block truncate text-muted">{me.user.email}</span>
      </span>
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
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-[1024px] px-4 py-6">
      <FormSkeleton label={t("console.settings.loading")} rows={6} />
    </div>
  );
}

/** /settings — the shell around every settings page. */
export function SettingsLayout() {
  const wide = useMediaQuery("(min-width: 900px)");
  const { pathname } = useLocation();
  const atIndex = pathname.replace(/\/$/, "") === "/settings";
  const t = useT();

  return (
    <SettingsScopeProvider>
      {wide ? (
        // Fills what the shell's header (and plan banner) leave, never more: a fixed
        // `100dvh - 3.5rem` here added a page scroll whenever the banner showed. The nav column
        // stretches to the row and stays sticky, capped at the viewport under the header.
        <div className="flex min-h-0 flex-1">
          <aside
            aria-label={t("console.settings.title")}
            className="sticky top-14 flex max-h-[calc(100dvh-3.5rem)] w-64 shrink-0 flex-col border-e border-separator"
          >
            {/* Only the nav scrolls; the footer (setup card + user) is pinned below it, so a
                long nav can never run underneath it. */}
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <SettingsNav variant="sidebar" />
            </div>
            <div className="flex shrink-0 flex-col gap-4 border-t border-separator p-3">
              <OnboardingResumeCard always compact />
              <SettingsUser />
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <Suspense fallback={<ContentSkeleton />}>
              {atIndex ? <FirstItemRedirect /> : <Outlet />}
            </Suspense>
          </div>
        </div>
      ) : atIndex ? (
        <div className="mx-auto w-full max-w-[1024px] px-4 py-5">
          <title>{t("console.settings.documentTitle")}</title>
          <TitleWithHelp className="mb-4">
            <h1 className="type-h2">{t("console.settings.title")}</h1>
          </TitleWithHelp>
          <SettingsNav variant="index" />
          <div className="mt-6">
            <OnboardingResumeCard always />
          </div>
        </div>
      ) : (
        <div>
          <div className="mx-auto w-full max-w-[1024px] px-4 pt-4">
            <Link
              className="type-small inline-flex items-center gap-1.5 font-semibold"
              to="/settings"
            >
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.settings.title")}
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
