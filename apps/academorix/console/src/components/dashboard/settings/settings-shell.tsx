import { useTrack } from "@academorix/analytics/react";
import { initialsOf } from "@academorix/ui/web";
import { ArrowLeft, ChevronRight } from "@gravity-ui/icons";
import { SearchField } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { clsx } from "clsx";
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router";

import {
  SETTINGS_OPEN_STORAGE_KEY,
  loadOpen,
  openHolder,
  saveOpen,
  toggleOpen,
} from "@/components/platform/shell/rail/rail-open-model";
import { OnboardingResumeCard } from "@/components/onboarding/resume-card";
import { useCanOpen } from "@/functions/access.function";
import { moduleOn } from "@/functions/config.function";
import { useLiveModulesVersion } from "@/functions/remote-config.function";
import { useI18n, useLabel, useT } from "@/components/i18n/i18n";

import { useMediaQuery } from "../crud";
import { TitleWithHelp } from "../help/page-help";
import { InitialsAvatar, FormSkeleton } from "../ui";
import {
  SETTINGS_GROUPS,
  SETTINGS_ITEMS,
  settingsHref,
  useSettingsFlags,
  type SettingsItem,
} from "./registry";
import { SettingsScopeProvider, useSettingsScope } from "./scope";
import { settingsItemIdOf } from "./settings-page-header";
import { EnumCombobox } from "../pickers";
import {
  FRAMEWORK_PAGES,
  SALES_SECTIONS,
  searchSettings,
  settingsRouteOf,
} from "./framework/model";
import { settingOffered } from "./framework/module-gate";
import { lastRoute } from "./last-route";

/*
 * The settings shell (Shopify-admin style). ≥ 900px: the primary sidebar collapses to its
 * icon rail (ConsoleShell does that for /settings/*) and this secondary sidebar sits next
 * to it — back link, search, the tenant block (owners/admins only), the scope block, the
 * user. Content is a centred ≤ 1024px column (launch feedback #47). Below 900px the sidebar IS the /settings
 * index page and each item pushes its own page.
 */

/** Router state for a section that lives in another domain: its page shows "Back to settings". */
const FROM_SETTINGS = { fromSettings: true } as const;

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
  const { pathname } = useLocation();
  // A sub-page (Academorix Pay under Payments) keeps its section selected.
  const href = settingsHref(item);
  // The registry id of the URL decides when it knows one (Branding and its Email sub-route share
  // a prefix); the prefix test covers routes outside the registry's reach.
  const current = settingsItemIdOf(pathname);
  const active = current
    ? current === item.id
    : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <li>
      <Link
        aria-current={active ? "page" : undefined}
        className={clsx(
          "flex items-start gap-3 rounded-control px-2.5 py-2 type-small",
          "hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus",
          active ? "bg-accent-soft font-semibold!" : "text-foreground",
        )}
        state={item.href ? FROM_SETTINGS : undefined}
        to={href}
        onClick={onNavigate}
      >
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        {/* Long names ("Membership plans & discounts") wrap to a second line instead of
            being cut; the full name is also the tooltip. */}
        <span
          className="line-clamp-2 min-w-0 flex-1 leading-snug break-words"
          title={label("settings.item", item.id, item.label)}
        >
          {label("settings.item", item.id, item.label)}
        </span>
      </Link>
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
        className="flex items-center gap-3 px-4 py-3 hover:bg-surface-row-hover"
        state={item.href ? FROM_SETTINGS : undefined}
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

function deviceStore(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/*
 * A side-list group (ui.md L15): closed when the page opens unless it holds the current page, the
 * choice remembered per device; opening never navigates. Open while a search filter is typed, so no
 * match hides. Collapses by grid rows on the quick motion token (none under reduced motion).
 */
function GroupDisclosure({
  id,
  title,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const panel = `settings-group-${id}`;
  return (
    <>
      <h2 className="type-caption font-semibold text-muted">
        <button
          aria-controls={panel}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-2 rounded-control px-2.5 pb-1 text-start focus-visible:outline-2 focus-visible:outline-focus"
          type="button"
          onClick={onToggle}
        >
          <span>{title}</span>
          <ChevronRight
            aria-hidden
            className={clsx(
              "size-3.5 shrink-0 transition-transform duration-(--motion-collapse) ease-collapse motion-reduce:transition-none rtl:-scale-x-100",
              open && "rotate-90 rtl:rotate-90",
            )}
          />
        </button>
      </h2>
      <div
        className={clsx(
          "grid transition-[grid-template-rows] duration-(--motion-collapse) ease-collapse motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
        id={panel}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </>
  );
}

function SettingsNav({ variant }: { variant: "sidebar" | "index" }) {
  const { structure, scopes, scope, setScope } = useSettingsScope();
  const tenantAccess = useCan({ resource: "tenant-settings", action: "list" });
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const { pathname } = useLocation();
  const { t, locale } = useI18n();
  const label = useLabel();
  const showTenant = tenantAccess.data?.can ?? false;
  const canOpen = useCanOpen();
  const flagOn = useSettingsFlags();
  // Sections of a module switched off here, whose reads need a permission the person lacks
  // (the shared map in @academorix/iam's CONSOLE_AREAS), or whose plan capability is off.
  const visible = SETTINGS_ITEMS.filter((i) => canOpen(settingsHref(i)) && flagOn(i));
  // Account-level items are the owner's and admin's; scope-level ones follow the picked scope.
  const shown = visible.filter((i) => (i.level === "scope" || showTenant) && matches(i, q, label));
  const branchCount = structure?.organizations.reduce((n, o) => n + o.branches.length, 0) ?? 0;
  const modulesVersion = useLiveModulesVersion();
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
        // Not the settings of a module that is off for this academy (the community's, F2).
        (k) => settingOffered(k, moduleOn),
      ),
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/memo-dependencies -- modulesVersion is the trigger: settingOffered reads the modules' on/off state, which changes outside React
    [filter, t, modulesVersion],
  );
  const track = useTrack();
  const miss = !!q && !shown.length && !hits.length;
  useEffect(() => {
    if (!miss) return;
    const id = window.setTimeout(
      () => track("settings_search_miss", { query_length: q.length }),
      800,
    );
    return () => window.clearTimeout(id);
  }, [miss, q, track]);
  const List = variant === "sidebar" ? "ul" : "ul";
  // L15: the group holding the current page is open; the rest follow what the person last chose.
  const currentId = settingsItemIdOf(pathname);
  const holderGroup =
    visible.find((i) =>
      currentId
        ? i.id === currentId
        : pathname === settingsHref(i) || pathname.startsWith(`${settingsHref(i)}/`),
    )?.group ?? null;
  const [openGroups, setOpenGroups] = useState<Set<string>>(() =>
    openHolder(loadOpen(deviceStore(), SETTINGS_OPEN_STORAGE_KEY), holderGroup),
  );
  const [seenGroup, setSeenGroup] = useState(holderGroup);
  if (seenGroup !== holderGroup) {
    setSeenGroup(holderGroup);
    setOpenGroups((o) => openHolder(o, holderGroup));
  }
  const Row = variant === "sidebar" ? ItemLink : IndexRow;

  return (
    <div
      className={clsx(
        "flex min-h-0 flex-1 flex-col",
        variant === "sidebar" ? "gap-5 px-3 py-4" : "gap-4",
      )}
    >
      <Link
        className="type-small inline-flex w-fit items-center gap-1.5 rounded-control px-1 py-0.5 font-semibold hover:bg-surface-row-hover"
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

      <section
        aria-label={t("console.settings.scopePicker")}
        className={
          variant === "index" ? "rounded-surface border border-separator bg-surface p-4" : undefined
        }
      >
        <p className="type-caption px-1 pb-1 font-semibold text-muted">
          {t("console.settings.appliesTo")}
        </p>
        {scope ? (
          <div className="mb-2 flex items-center gap-2.5 px-1.5">
            <InitialsAvatar className="size-8 rounded-surface" text={initialsOf(scope.name)} />
            <span className="min-w-0">
              <span className="block truncate type-small font-semibold">{scope.name}</span>
              <span className="type-caption block text-muted tabular-nums">
                {t("scope.count", {
                  count: branchCount,
                  level: t("scope.branch.one").toLocaleLowerCase(locale),
                  levelPlural: t("scope.branch.other").toLocaleLowerCase(locale),
                })}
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
              // The academy's own level words, never a hard-coded "Branches" (AGENTS.md rule 10).
              group: s.kind === "branch" ? t("scope.branch.other") : t("scope.academy.one"),
            }))}
            value={scope?.id ?? null}
            onChange={(k) => k !== null && setScope(k)}
          />
        ) : null}
      </section>

      {SETTINGS_GROUPS.map((g) => {
        const items = shown.filter((i) => i.group === g);
        if (!items.length) return null;
        return (
          <section
            key={g}
            aria-label={t.dynamic(`console.settings.group.${g}`, g)}
            className={
              variant === "index" ? "rounded-surface border border-separator bg-surface" : undefined
            }
          >
            {variant === "sidebar" ? (
              <GroupDisclosure
                id={g}
                open={!!q || openGroups.has(g)}
                title={t.dynamic(`console.settings.group.${g}`, g)}
                onToggle={() =>
                  setOpenGroups((o) => {
                    const next = toggleOpen(o, g);
                    saveOpen(deviceStore(), next, SETTINGS_OPEN_STORAGE_KEY);
                    return next;
                  })
                }
              >
                <List className="space-y-1">
                  {items.map((i) => (
                    <Row key={i.id} item={i} />
                  ))}
                </List>
              </GroupDisclosure>
            ) : (
              <>
                <h2 className="type-caption px-4 pt-3 pb-1 font-semibold text-muted">
                  {t.dynamic(`console.settings.group.${g}`, g)}
                </h2>
                <List>
                  {items.map((i) => (
                    <Row key={i.id} item={i} />
                  ))}
                </List>
              </>
            )}
          </section>
        );
      })}

      {hits.length ? (
        <section aria-label={t("settings.fw.search.heading")}>
          <p className="type-caption px-2.5 pb-1 font-semibold text-muted">
            {t("settings.fw.search.heading")}
          </p>
          <ul className="space-y-0.5">
            {hits.map((h) => (
              <li key={h.key}>
                <Link
                  className="block rounded-control px-2.5 py-1.5 type-small hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus"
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

      {!shown.length && !hits.length ? (
        <p className="type-small px-2 text-muted">{t("console.settings.noMatch", { filter })}</p>
      ) : null}
    </div>
  );
}

/**
 * `/settings` itself: the academy block for whom the server answers `tenant-settings`, else General
 * where the person's grants open it, else their own settings (`/me`): every member opens `/settings`,
 * a coach included (owner test, 27 Nov 2026).
 */
function FirstItemRedirect() {
  const tenantAccess = useCan({ resource: "tenant-settings", action: "list" });
  const canOpen = useCanOpen();
  if (tenantAccess.isPending) return null;
  const to = tenantAccess.data?.can
    ? "/settings/organization"
    : canOpen("/settings/general")
      ? "/settings/general"
      : "/me";
  return <Navigate replace to={to} />;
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
            className="sticky top-14 flex max-h-[calc(100dvh-3.5rem)] w-72 shrink-0 flex-col overflow-x-hidden border-e border-separator"
          >
            {/* Only the nav scrolls; the footer (the setup card) is pinned below it, so a long
                nav can never run underneath it. The signed-in person lives in the header. */}
            <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
              <SettingsNav variant="sidebar" />
            </div>
            <div className="flex shrink-0 flex-col gap-4 border-t border-separator p-3">
              <OnboardingResumeCard always compact />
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
