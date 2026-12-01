import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * What a page says about itself, declared once (R1-10). The "i" info card beside the page title,
 * the Help panel and Search all read this one record, so they never disagree. A part with nothing
 * behind it is left out: no summary line, no empty "What you can do".
 *
 * The record is built from what already exists, then topped up by a page's own declaration:
 *   summary   `nav.desc.<id>` (the one-line description every nav item already has), or `summary`
 *   actions   the nav item's create action first, then the declared ones; three at most
 *   guide     the page's in-product help page (`dashboard/help/registry`), or a declared article path
 *   video     an https address the page declares
 *   tour      the section has a walkthrough story for this viewer
 */

export interface PageAction {
  label: string;
  href: string;
}

/** A page's own declaration, keyed by nav item id in `PAGE_HELP`. Message keys, not words. */
export interface PageHelpDecl {
  summary?: AcademorixMessageKey;
  actions?: readonly { label: AcademorixMessageKey; href: string }[];
  guide?: string;
  video?: string;
}

/** Declared help, one entry per nav item id. Add an entry here; never build a help card by hand. */
export const PAGE_HELP: Readonly<Record<string, PageHelpDecl>> = {};

export interface PageHelp {
  summary: string | null;
  actions: PageAction[];
  guide: string | null;
  /** The page has an in-product help page (Overview, How to, FAQ): the guide opens it. */
  helpId: string | null;
  video: string | null;
  tour: boolean;
}

export const MAX_PAGE_ACTIONS = 3;

export interface PageHelpInput {
  /** Already translated; empty when the page has none. */
  summary: string;
  /** The nav item's create action, already translated. */
  create?: PageAction | null;
  /** Declared actions, already translated. */
  declared?: readonly PageAction[];
  guide?: string | null;
  helpId?: string | null;
  video?: string | null;
  tour: boolean;
}

const secure = (url: string | null | undefined): string | null =>
  url && url.startsWith("https://") ? url : null;
const articlePath = (path: string | null | undefined): string | null =>
  path && path.startsWith("/") && !path.startsWith("//") ? path : null;

export function resolvePageHelp(input: PageHelpInput): PageHelp {
  const actions: PageAction[] = [];
  for (const a of [input.create, ...(input.declared ?? [])]) {
    if (!a || !a.label.trim() || !a.href) continue;
    if (actions.some((x) => x.href === a.href)) continue;
    actions.push(a);
  }
  return {
    summary: input.summary.trim() || null,
    actions: actions.slice(0, MAX_PAGE_ACTIONS),
    guide: articlePath(input.guide),
    helpId: input.helpId || null,
    video: secure(input.video),
    tour: input.tour,
  };
}

/** Whether the card has anything to show (it is not drawn at all when this is false). */
export const hasPageHelp = (h: PageHelp): boolean =>
  h.summary !== null ||
  h.actions.length > 0 ||
  h.guide !== null ||
  h.helpId !== null ||
  h.video !== null ||
  h.tour;
