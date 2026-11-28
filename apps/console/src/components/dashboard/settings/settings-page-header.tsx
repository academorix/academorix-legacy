import { ArrowLeft } from "@gravity-ui/icons";
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router";

import { useT } from "@/lib/i18n";

import { TitleWithHelp, useOpenPageHelp, useRouteHelp } from "../help/page-help";
import { SETTINGS_ITEMS, settingsItem } from "./registry";
import { ScopeEditingLine } from "./scope-line";
import type { EditedTarget } from "./scope-line-model";

/*
 * The one header of every settings page (backlog E1), drawn as the board does: the title in the
 * page-title style with its "i" (the page-info card), the page's own actions at the end of the same
 * row, then one line saying what the page controls, "Applies to the whole academy." for an
 * academy-level page, and "Learn more". A scope-level page then says what it edits: the quiet line
 * naming the scope the page actually edits (its settings scope, or the framework selector a page
 * passes as `editing`) with "Change →", which opens the header's scope switcher (ACA-2645; there is
 * no per-page picker). No icon tile and no accent strip.
 * Sub-pages (Academorix Pay under Payments) pass `back`.
 *
 * In the settings window the header row belongs to the window (crumb, title, actions, close, ahead of
 * the banner and the tabs): the page hands its title and actions to the window's hosts through
 * `SettingsHeaderHostContext`, so the order is header, banner, tabs, cards while each page still
 * owns its words. Outside the window (a section that lives in another domain) the same row is
 * drawn in place.
 */

/** Where the settings window draws a page's title and actions (its header row). Null outside it. */
export interface SettingsHeaderHost {
  title: HTMLElement | null;
  actions: HTMLElement | null;
}
export const SettingsHeaderHostContext = createContext<SettingsHeaderHost | null>(null);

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
  scopeLine: scopeLineOverride,
  editing,
}: {
  title: string;
  description?: ReactNode;
  /** Replaces the "applies to" line; `null` hides it. */
  appliesTo?: ReactNode | null;
  /** Shows the "Editing … · Change →" line. Default: a scope-level page with no `appliesTo` of its own. */
  scopeLine?: boolean;
  /** What the page edits when it is not the settings scope (a framework selector), for the scope line. */
  editing?: EditedTarget | null;
  actions?: ReactNode;
  /** A registry id: its level decides the "applies to" line. Default: the URL's. */
  itemId?: string;
  /** A back control for a sub-page (e.g. Academorix Pay → Payments). */
  back?: { to: string; label: string };
}) {
  const t = useT();
  const { pathname, state } = useLocation();
  const host = useContext(SettingsHeaderHostContext);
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
  const openHelp = useOpenPageHelp();
  const help = useRouteHelp() ?? "settings";
  const appliesTo =
    appliesToOverride !== undefined
      ? appliesToOverride
      : item?.level === "tenant"
        ? t("console.settings.header.appliesAcademy")
        : null;
  const scopeLine =
    scopeLineOverride ?? (appliesToOverride === undefined && item?.level === "scope");

  const heading = (
    <TitleWithHelp help={help}>
      <h1 className="type-title text-[28px] leading-none italic">{title}</h1>
    </TitleWithHelp>
  );

  const about =
    description || appliesTo ? (
      <p className="type-small max-w-prose text-muted">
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
    ) : null;

  const backLink = backTo ? (
    <Link
      className="type-small inline-flex w-fit items-center gap-1.5 rounded-control py-0.5 font-semibold text-link focus-visible:outline-2 focus-visible:outline-focus"
      to={backTo.to}
    >
      <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      {backTo.label}
    </Link>
  ) : null;

  // In the window: the title and the actions go to its header row; the rest stays in the flow.
  if (host) {
    return (
      <>
        {host.title ? createPortal(heading, host.title) : null}
        {actions && host.actions ? createPortal(actions, host.actions) : null}
        {backLink}
        {about}
        {scopeLine ? <ScopeEditingLine edited={editing} /> : null}
      </>
    );
  }

  return (
    <>
      {backLink}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">{heading}</div>
        {actions}
      </header>
      {about}
      {scopeLine ? <ScopeEditingLine edited={editing} /> : null}
    </>
  );
}
