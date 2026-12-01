import { matchesAcademy, matchesText } from "./filter.function.ts";

/*
 * The Ops command menu (ui.md 5g.3 "Command menu", board OpsHome rail search "Find an academy ⌘K"):
 * what the menu lists for a typed text. Pure. Academies come from the operator academies list the
 * shell already reads (names and addresses only, never a person); pages come from the navigation
 * the operator can see. Typing filters both; an empty field shows the pages and the first academies.
 */

export interface MenuAcademy {
  id: string;
  name: string;
  slug: string;
}

export interface MenuPage {
  id: string;
  to: string;
  /** The page's label, already translated. */
  label: string;
  /** The section it sits in, already translated (also matched, so "billing" finds its pages). */
  section: string;
}

/** How many academies the menu lists at most (the Academies page has the rest). */
export const MENU_ACADEMY_LIMIT = 8;

export interface MenuResult {
  academies: MenuAcademy[];
  pages: MenuPage[];
  /** More academies matched than are listed. */
  moreAcademies: number;
}

export function commandMenu(
  input: string,
  academies: readonly MenuAcademy[],
  pages: readonly MenuPage[],
): MenuResult {
  const q = input.trim();
  const found = academies
    .filter((a) => matchesAcademy(q, a))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    academies: found.slice(0, MENU_ACADEMY_LIMIT),
    moreAcademies: Math.max(0, found.length - MENU_ACADEMY_LIMIT),
    pages: pages.filter((p) => matchesText(q, p.label, p.section)),
  };
}

/** Where a menu item id (`academy:<id>` or `page:<nav item id>`) leads; null for an id the menu never made. */
export function menuTarget(key: string, pages: readonly MenuPage[]): string | null {
  if (key.startsWith("academy:")) {
    const id = key.slice("academy:".length);
    return id ? `/tenants/${encodeURIComponent(id)}` : null;
  }
  if (key.startsWith("page:")) {
    const id = key.slice("page:".length);
    return pages.find((p) => p.id === id)?.to ?? null;
  }
  return null;
}

/** ⌘K / Ctrl+K opens the menu anywhere; `/` opens it only when no field has focus (ui.md 5g.3). */
export function opensMenu(
  e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  typing: boolean,
): boolean {
  if (e.altKey) return false;
  if ((e.key === "k" || e.key === "K") && e.metaKey !== e.ctrlKey && !e.shiftKey) return true;
  return e.key === "/" && !typing && !e.metaKey && !e.ctrlKey;
}
