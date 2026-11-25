import { ChevronRight } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { Suspense, useEffect, useRef } from "react";
import { Link, Outlet } from "react-router";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { navItemById } from "@/components/dashboard/nav";
import { settingsHref, settingsItem } from "@/components/dashboard/settings/registry";
import { useSettingsScope } from "@/components/dashboard/settings/scope";
import { FormSkeleton } from "@/components/dashboard/ui";
import { useI18n, useLabel } from "@/lib/i18n";

import { SettingsBannerSlot } from "./banner-slot";
import type { VisiblePage } from "./model";

/** Router state for a section that lives in another domain: its page shows "Back to settings". */
const FROM_SETTINGS = { fromSettings: true } as const;

/** The registry's name, except where the owner's naming wins (ui.md: "Apps", never "Integrations & API"). */
const ITEM_NAME_KEY: Readonly<Record<string, string>> = {
  integrations: "settingsWindow.item.integrations",
};

/**
 * One branch-level page keeps the scope picker at the top of its body ("Applies to Dubai Sports
 * Academy"): the same picker the settings shell had in its sidebar, the same stored choice.
 */
function ScopePicker() {
  const { t } = useI18n();
  const { scopes, scope, setScope } = useSettingsScope();
  if (scopes.length < 2) return null;
  return (
    <section aria-label={t("console.settings.scopePicker")} className="max-w-sm">
      <p className="type-caption pb-1 font-semibold text-muted">
        {t("console.settings.appliesTo")}
      </p>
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
    </section>
  );
}

/**
 * The body of an Academy page: the page's sections as tabs (each is today's route and page component,
 * unchanged), the full-page links, the scope picker for a branch-level section, the banner slot, then
 * the section itself through the router's `<Outlet />` (so its drawers stay child routes).
 */
export function AcademyBody({
  page,
  activeItem,
  canOpen,
}: {
  page: VisiblePage | null;
  activeItem: string | null;
  canOpen: (path: string) => boolean;
}) {
  const { t } = useI18n();
  const label = useLabel();
  const level = settingsItem(activeItem ?? undefined)?.level;
  const links = (page?.links ?? []).flatMap((l) => {
    const nav = navItemById(l.navId);
    return nav && canOpen(nav.href)
      ? [{ id: l.navId, to: nav.href, name: label("nav.item", l.navId, nav.label) }]
      : [];
  });
  const tabs = page?.items ?? [];
  // The current section's tab is scrolled into view: a long row scrolls sideways (ACA-2371).
  const tabList = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!activeItem) return;
    tabList.current
      ?.querySelector<HTMLElement>(`[data-testid="settings-item-${activeItem}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeItem]);

  return (
    <>
      {tabs.length > 1 ? (
        <nav
          aria-label={t("settingsWindow.sections", {
            page: t.dynamic(`settingsWindow.page.${page?.page.id}`, page?.page.id ?? ""),
          })}
          className="shrink-0 border-b border-separator ps-4 pe-14 pt-3"
        >
          {/* pe-14 keeps the row clear of the window's close button in the top corner. */}
          <ul ref={tabList} className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none]">
            {tabs.map((id) => {
              const item = settingsItem(id);
              if (!item) return null;
              const active = activeItem === id;
              const name = ITEM_NAME_KEY[id]
                ? t.dynamic(ITEM_NAME_KEY[id]!, item.label)
                : label("settings.item", item.id, item.label);
              return (
                <li key={id} className="shrink-0">
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={clsx(
                      "block rounded-t-control border-b-2 px-3 py-2 type-small whitespace-nowrap focus-visible:outline-2 focus-visible:outline-focus",
                      active
                        ? "border-keyline font-semibold"
                        : "border-transparent text-muted hover:text-foreground",
                    )}
                    data-testid={`settings-item-${id}`}
                    state={item.href ? FROM_SETTINGS : undefined}
                    to={settingsHref(item)}
                  >
                    {name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
      <div className="flex flex-col gap-4 px-4 pt-4">
        {links.length ? (
          <ul
            aria-label={t("settingsWindow.fullPages")}
            className="divide-y divide-separator rounded-surface border border-separator"
          >
            {links.map((l) => (
              <li key={l.id}>
                <Link
                  className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 type-small font-medium hover:bg-default focus-visible:outline-2 focus-visible:outline-focus"
                  state={FROM_SETTINGS}
                  to={l.to}
                >
                  <span className="truncate">{l.name}</span>
                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted rtl:-scale-x-100"
                  />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {level === "scope" ? <ScopePicker /> : null}
        <SettingsBannerSlot page={page?.page.id ?? null} />
      </div>
      <Suspense
        fallback={
          <div className="px-4 py-6">
            <FormSkeleton label={t("console.settings.loading")} rows={6} />
          </div>
        }
      >
        <Outlet />
      </Suspense>
    </>
  );
}
