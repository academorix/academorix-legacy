import { ArrowLeft } from "@gravity-ui/icons";
import { useContext, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { useT } from "@/lib/i18n";

import { TitleWithHelp, useOpenPageHelp, useRouteHelp } from "../help/page-help";
import { Pictogram } from "../pictogram";
import { SETTINGS_DOMAIN, DOMAIN_PICTOGRAM } from "./registry-help";
import { SETTINGS_ITEMS, settingsItem } from "./registry";
import { SettingsScopeContext } from "./scope";

/*
 * The one header of every settings page (backlog E1): an icon, the title, one or two lines
 * saying what the page controls, what it applies to ("the whole academy" or the scope picked in
 * the sidebar) and "Learn more" (the page help drawer). Pages hand it a title and a description;
 * the icon, the accent and the "applies to" line come from the settings registry, so a new
 * page needs nothing more. Sub-pages (Academorix Pay under Payments) pass `back`.
 */

/** Sub-pages that are not registry items: the section they belong to. */
const PARENT_ITEM: Readonly<Record<string, string>> = { pay: "payments" };

/** The registry id of the page the URL is on (`/settings/<id>` or one of its sub-pages). */
export function settingsItemIdOf(pathname: string): string | undefined {
  // A section that lives in its own domain (Ratios & pickup in Health, Membership defaults in
  // Finance) is found by its `href`, so its page keeps the settings header and icon.
  const moved = SETTINGS_ITEMS.find(
    (i) => i.href && (pathname === i.href || pathname.startsWith(`${i.href}/`)),
  );
  if (moved) return moved.id;
  const [root, seg] = pathname.split("/").filter(Boolean);
  if (root !== "settings" || !seg) return undefined;
  return PARENT_ITEM[seg] ?? (settingsItem(seg) ? seg : undefined);
}

export function SettingsPageHeader({
  title,
  description,
  actions,
  itemId,
  back,
  appliesTo: appliesToOverride,
}: {
  title: string;
  description?: ReactNode;
  /** Replaces the "applies to" line; `null` hides it (a page with its own scope switcher). */
  appliesTo?: ReactNode | null;
  actions?: ReactNode;
  /** A registry id: its settings domain picks the accent and the pictogram. Default: the URL's. */
  itemId?: string;
  /** A back control for a sub-page (e.g. Academorix Pay → Payments). */
  back?: { to: string; label: string };
}) {
  const t = useT();
  const { pathname, state } = useLocation();
  const id = itemId ?? settingsItemIdOf(pathname);
  const item = settingsItem(id);
  // A section that lives in another domain (Ratios & pickup in Health, Membership defaults in
  // Finance) is a settings page wherever it is opened from, so it always gives the way back
  // (backlog E9, E11): a deep link or a bookmark has no router state to say so.
  const fromSettings =
    !pathname.startsWith("/settings") &&
    (!!item?.href || (state as { fromSettings?: boolean } | null)?.fromSettings);
  const backTo =
    back ??
    (fromSettings
      ? { to: "/settings", label: t("console.settings.header.backToSettings") }
      : undefined);
  const domain = id ? SETTINGS_DOMAIN[id] : undefined;
  const scope = useContext(SettingsScopeContext)?.scope ?? null;
  const openHelp = useOpenPageHelp();
  const help = useRouteHelp() ?? "settings";
  const Icon = item?.icon;
  const appliesTo =
    appliesToOverride !== undefined
      ? appliesToOverride
      : item?.level === "tenant"
        ? t("console.settings.header.appliesAcademy")
        : item && scope
          ? t("console.settings.spec.appliesTo", { name: scope.name })
          : null;

  const body = (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {domain || Icon ? (
          <span
            aria-hidden
            className="grid size-10 shrink-0 place-items-center rounded-surface bg-surface-secondary text-muted"
            style={domain ? { color: `var(--settings-accent-${domain})` } : undefined}
          >
            {domain ? (
              <Pictogram name={DOMAIN_PICTOGRAM[domain]} size={24} />
            ) : Icon ? (
              <Icon className="size-5" />
            ) : null}
          </span>
        ) : null}
        <div className="min-w-0">
          <TitleWithHelp>
            <h1 className="type-h2">{title}</h1>
          </TitleWithHelp>
          {description || appliesTo ? (
            <p className="type-small mt-1 max-w-prose text-muted">
              {description}
              {appliesTo ? (
                <span className="block" data-testid="settings-applies-to">
                  {appliesTo}
                </span>
              ) : null}
              {openHelp ? (
                <button
                  className="rounded-control text-link underline outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-focus"
                  type="button"
                  onClick={() => openHelp({ page: help })}
                >
                  {t("console.settings.kit.learnMore")}
                </button>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>
      {actions}
    </header>
  );

  return (
    <>
      {backTo ? (
        <Link
          className="type-small -mb-2 inline-flex w-fit items-center gap-1.5 rounded-control py-0.5 font-semibold text-link focus-visible:outline-2 focus-visible:outline-focus"
          to={backTo.to}
        >
          <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {backTo.label}
        </Link>
      ) : null}
      {domain ? (
        <div className="overflow-hidden rounded-surface border border-separator bg-surface">
          <div
            aria-hidden
            className="h-1"
            style={{ backgroundColor: `var(--settings-accent-${domain})` }}
          />
          <div className="p-4 sm:p-5">{body}</div>
        </div>
      ) : (
        body
      )}
    </>
  );
}
