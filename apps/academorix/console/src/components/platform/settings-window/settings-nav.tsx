import {
  Bell,
  Code,
  Cubes3,
  Gear,
  Hierarchy,
  Lock,
  Palette,
  Person,
  Shield,
  ShieldCheck,
  ShieldKeyhole,
  Sliders,
  Smartphone,
  ListCheck,
  Star,
  Wallet,
  Envelope,
} from "@gravity-ui/icons";
import { SearchField } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router";

import { settingsHref, settingsItem } from "@/components/dashboard/settings/registry";
import { useI18n, useLabel } from "@/components/i18n/i18n";
import { AiMarkIcon } from "@/components/platform/ai-mark";

import {
  searchPages,
  youHref,
  YOU_PAGE_IDS,
  type AcademyPageId,
  type SearchPageInput,
  type SettingsWindowKind,
  type VisiblePage,
  type YouPageId,
} from "./model";
import { WindowSwitch } from "./window-switch";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const ACADEMY_ICON: Record<AcademyPageId, Icon> = {
  general: Gear,
  branding: Palette,
  branches: Hierarchy,
  roles: ShieldCheck,
  money: Wallet,
  messages: Envelope,
  assistant: AiMarkIcon as Icon,
  modules: Cubes3,
  apps: Code,
  data: Lock,
  plan: Star,
  requirements: ListCheck,
};

const YOU_ICON: Record<YouPageId, Icon> = {
  profile: Person,
  security: ShieldKeyhole,
  appearance: Sliders,
  notifications: Bell,
  apps: Smartphone,
  privacy: Shield,
};

export interface FrameworkHit {
  key: string;
  label: string;
  section: string;
  href: string;
}

const ROW =
  "flex min-h-9 items-center gap-2.5 rounded-control px-2.5 py-1.5 type-small hover:bg-default focus-visible:outline-2 focus-visible:outline-focus";

/**
 * The window's list: the Academy / You switch, the search, and the pages. The search filters pages and
 * rows (a registry item's name, description and keywords; the framework rows by their own search);
 * a match under a page shows as an indented row. Pages open by address, so the list is plain links.
 */
export function SettingsNav({
  kind,
  onKind,
  academyAllowed,
  pages,
  activePage,
  activeItem,
  query,
  onQuery,
  hits,
  onNavigate,
}: {
  kind: SettingsWindowKind;
  onKind: (kind: SettingsWindowKind) => void;
  academyAllowed: boolean;
  pages: readonly VisiblePage[];
  activePage: string | null;
  activeItem: string | null;
  query: string;
  onQuery: (q: string) => void;
  hits: readonly FrameworkHit[];
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const label = useLabel();
  const q = query.trim();

  const pageLabel = (id: string) =>
    t.dynamic(`settingsWindow.page.${kind === "you" ? "you." : ""}${id}`, id);

  const academySearch = useMemo(() => {
    const input: SearchPageInput[] = pages.map((v) => ({
      id: v.page.id,
      label: t.dynamic(`settingsWindow.page.${v.page.id}`, v.page.id),
      items: v.items.map((id) => {
        const i = settingsItem(id);
        return {
          id,
          texts: i
            ? [
                label("settings.item", i.id, i.label),
                label("settings.item", `${i.id}.description`, i.description),
                i.label,
                i.description,
                ...(i.keywords ?? []),
              ]
            : [id],
        };
      }),
    }));
    return searchPages(query, input);
  }, [pages, query, t, label]);

  const youPages = YOU_PAGE_IDS.filter((id) =>
    !q ? true : pageLabel(id).toLocaleLowerCase().includes(q.toLocaleLowerCase()),
  );
  const shownPages = pages.filter((v) => academySearch.pages.has(v.page.id));
  const none = kind === "academy" ? !shownPages.length && !hits.length : !youPages.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {academyAllowed ? <WindowSwitch value={kind} onChange={onKind} /> : null}

      <SearchField
        aria-label={t("console.settings.search")}
        className="w-full"
        value={query}
        onChange={onQuery}
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t("console.settings.search")} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>

      <nav
        aria-label={t(kind === "academy" ? "settingsWindow.nav.academy" : "settingsWindow.nav.you")}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {kind === "academy" ? (
          <ul className="flex flex-col gap-0.5">
            {shownPages.map((v) => {
              const Icon = ACADEMY_ICON[v.page.id];
              const first = v.items[0];
              const firstItem = first ? settingsItem(first) : undefined;
              const active = activePage === v.page.id;
              const matched = q ? v.items.filter((id) => academySearch.items.has(id)) : [];
              return (
                <li key={v.page.id}>
                  <Link
                    aria-current={active && !q ? "page" : undefined}
                    className={clsx(
                      ROW,
                      "aria-[current=page]:font-semibold aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-soft-foreground aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--lit-edge)",
                    )}
                    data-testid={`settings-page-${v.page.id}`}
                    to={firstItem ? settingsHref(firstItem) : "/settings"}
                    onClick={onNavigate}
                  >
                    <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{pageLabel(v.page.id)}</span>
                  </Link>
                  {matched.length > 1 || (matched.length === 1 && matched[0] !== first) ? (
                    <ul className="ms-6 flex flex-col gap-0.5 border-s border-separator ps-2">
                      {matched.map((id) => {
                        const i = settingsItem(id);
                        if (!i) return null;
                        return (
                          <li key={id}>
                            <Link
                              aria-current={activeItem === id ? "page" : undefined}
                              className={clsx(
                                ROW,
                                "text-muted aria-[current=page]:text-foreground",
                              )}
                              to={settingsHref(i)}
                              onClick={onNavigate}
                            >
                              <span className="truncate">
                                {label("settings.item", i.id, i.label)}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {youPages.map((id) => {
              const Icon = YOU_ICON[id];
              return (
                <li key={id}>
                  <Link
                    aria-current={activePage === id ? "page" : undefined}
                    className={clsx(
                      ROW,
                      "aria-[current=page]:font-semibold aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-soft-foreground aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--lit-edge)",
                    )}
                    data-testid={`settings-you-${id}`}
                    to={youHref(id)}
                    onClick={onNavigate}
                  >
                    <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{pageLabel(id)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {kind === "academy" && hits.length ? (
          <section aria-label={t("settings.fw.search.heading")} className="mt-3">
            <p className="type-caption px-2.5 pb-1 font-semibold text-muted">
              {t("settings.fw.search.heading")}
            </p>
            <ul className="flex flex-col gap-0.5">
              {hits.map((h) => (
                <li key={h.key}>
                  <Link
                    className={clsx(ROW, "flex-col items-start gap-0")}
                    to={h.href}
                    onClick={onNavigate}
                  >
                    <span className="block max-w-full truncate">{h.label}</span>
                    <span className="type-caption block max-w-full truncate text-muted">
                      {h.section}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {none ? (
          <p className="type-small px-2 py-2 text-muted" role="status">
            {t("console.settings.noMatch", { filter: query })}
          </p>
        ) : null}
      </nav>
    </div>
  );
}
