/*
 * The settings window's model, pure (no React, no router, no aliases): the ten Academy pages and the
 * six "You" pages, which registry items each Academy page holds (plan section 6.3), how an address
 * resolves to a window and a page, how the search filters, and the address of the row a link lands on.
 * `settings-window.tsx` only draws it. Nothing here decides who may see a page: that stays with the
 * settings shell's rule (`use-settings-access.ts`), which this model receives as lists of ids.
 */

export type SettingsWindowKind = "academy" | "you";

export const ACADEMY_PAGE_IDS = [
  "general",
  "branding",
  "branches",
  "roles",
  "money",
  "messages",
  "assistant",
  "modules",
  "apps",
  "data",
  "plan",
  "requirements",
] as const;
export type AcademyPageId = (typeof ACADEMY_PAGE_IDS)[number];

export const YOU_PAGE_IDS = [
  "profile",
  "security",
  "appearance",
  "notifications",
  "apps",
  "privacy",
] as const;
export type YouPageId = (typeof YOU_PAGE_IDS)[number];

/** A full page that sits beside a page's sections: it opens the existing screen (nav item id). */
export interface PageLink {
  navId: string;
}

export interface AcademyPage {
  id: AcademyPageId;
  /** Registry ids, in the order of the page's section tabs. Ids and routes are the registry's. */
  items: readonly string[];
  links: readonly PageLink[];
}

/** Plan section 6.3. `safeguarding` stays reachable as an out-link under Data and privacy. */
export const ACADEMY_PAGES: readonly AcademyPage[] = [
  {
    id: "general",
    items: [
      "organization",
      "profile",
      "general",
      "appearance",
      "languages",
      "domains",
      "member-defaults",
      "forms",
    ],
    links: [],
  },
  { id: "branding", items: ["branding", "email-branding", "website"], links: [] },
  {
    id: "branches",
    items: ["structure", "seasons", "sports", "locations"],
    links: [{ navId: "structure" }, { navId: "regions" }, { navId: "seasons" }],
  },
  { id: "roles", items: ["users", "security"], links: [] },
  {
    id: "money",
    items: [
      "sales-billing",
      "payments",
      "wallets",
      "referrals",
      "invoicing",
      "memberships",
      "pricing",
      "booking-policies",
      "policies",
    ],
    links: [],
  },
  { id: "messages", items: ["notifications"], links: [{ navId: "marketing-settings" }] },
  { id: "assistant", items: ["ai"], links: [] },
  // K3 (ACA-1202): one page per module.
  { id: "modules", items: ["modules"], links: [] },
  { id: "apps", items: ["integrations", "calendar"], links: [] },
  { id: "data", items: ["privacy", "audit", "documents", "safeguarding"], links: [] },
  { id: "plan", items: ["plan"], links: [] },
  { id: "requirements", items: ["requirements"], links: [] },
];

/**
 * Sections that draw their own tabs (ACA-2644: Branding's "Crest and colours · Preview · Web address
 * and email", board BrandStudio): the window leaves its row of section tabs out there, so a page never
 * shows tabs in tabs (ui.md "Tabs or segments"). Its other sections stay reachable from the page.
 */
export const ITEMS_WITH_OWN_TABS: ReadonlySet<string> = new Set(["branding"]);

/** Whether the window shows its row of section tabs for this page and section. */
export const showsSectionTabs = (items: readonly string[], activeItem: string | null): boolean =>
  items.length > 1 && !(activeItem && ITEMS_WITH_OWN_TABS.has(activeItem));

export const YOU_ADDRESS_PREFIX = "/settings/you";

export const academyPage = (id: string | null | undefined): AcademyPage | undefined =>
  ACADEMY_PAGES.find((p) => p.id === id);

/** The Academy page a registry item belongs to. */
export const pageOfItem = (itemId: string | undefined): AcademyPageId | null =>
  (itemId && ACADEMY_PAGES.find((p) => p.items.includes(itemId))?.id) || null;

export const isYouPage = (id: string | undefined): id is YouPageId =>
  !!id && (YOU_PAGE_IDS as readonly string[]).includes(id);

/** The address of a "You" page. */
export const youHref = (page: YouPageId): string => `${YOU_ADDRESS_PREFIX}/${page}`;

export type SettingsAddress =
  | { window: "you"; page: YouPageId }
  | { window: "academy"; page: AcademyPageId | null; item: string | null }
  /** `/settings` itself: the window opens on the first page the person may see. */
  | { window: "index" };

const stripSlash = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

/**
 * Which window and page an address opens (plan 6.4). `/me`, `/me/security`, `/me/notifications` and
 * `/settings/you/<page>` are "You"; every other `/settings/...` address is an Academy page found
 * through its registry id (`itemIdOf` is the registry's own reading of the URL).
 */
export function resolveAddress(
  pathname: string,
  itemIdOf: (pathname: string) => string | undefined,
): SettingsAddress | null {
  const path = stripSlash(pathname);
  if (path === "/me") return { window: "you", page: "profile" };
  if (path === "/me/security") return { window: "you", page: "security" };
  if (path === "/me/notifications") return { window: "you", page: "notifications" };
  if (path === "/settings") return { window: "index" };
  if (path === YOU_ADDRESS_PREFIX) return { window: "you", page: "profile" };
  if (path.startsWith(`${YOU_ADDRESS_PREFIX}/`)) {
    const seg = path.slice(YOU_ADDRESS_PREFIX.length + 1).split("/")[0];
    return isYouPage(seg) ? { window: "you", page: seg } : { window: "you", page: "profile" };
  }
  if (!path.startsWith("/settings/")) return null;
  const item = itemIdOf(path) ?? null;
  return { window: "academy", page: pageOfItem(item ?? undefined), item };
}

/** The Academy pages that hold at least one item (or link) the person may open, with those items. */
export interface VisiblePage {
  page: AcademyPage;
  items: readonly string[];
  links: readonly PageLink[];
}

export function visibleAcademyPages(
  visibleItemIds: ReadonlySet<string>,
  linkVisible: (navId: string) => boolean,
): VisiblePage[] {
  return ACADEMY_PAGES.map((page) => ({
    page,
    items: page.items.filter((id) => visibleItemIds.has(id)),
    links: page.links.filter((l) => linkVisible(l.navId)),
  })).filter((v) => v.items.length > 0);
}

/** Where `/settings` lands: the settings shell's own rule, kept: an owner starts on Account. */
export function indexTarget(
  showTenant: boolean,
  visibleItemIds: ReadonlySet<string>,
  firstItem: string | null,
): string | null {
  const wanted = showTenant ? "organization" : "general";
  if (visibleItemIds.has(wanted)) return `/settings/${wanted}`;
  return firstItem ? `/settings/${firstItem}` : null;
}

/** What the search reads for one page: its label, and the words of each item. */
export interface SearchPageInput {
  id: string;
  label: string;
  items: readonly { id: string; texts: readonly string[] }[];
}

export interface SearchResult {
  /** Pages with at least one match (the page's own name matches all its items). */
  pages: ReadonlySet<string>;
  /** Items to show under their pages; an empty query shows every item. */
  items: ReadonlySet<string>;
}

const norm = (s: string) => s.trim().toLocaleLowerCase();

/** Filters pages and rows. A page whose name matches keeps all its items. */
export function searchPages(query: string, pages: readonly SearchPageInput[]): SearchResult {
  const q = norm(query);
  const outPages = new Set<string>();
  const outItems = new Set<string>();
  for (const p of pages) {
    const pageHit = !q || norm(p.label).includes(q);
    for (const i of p.items) {
      if (pageHit || i.texts.some((t) => norm(t).includes(q))) {
        outItems.add(i.id);
        outPages.add(p.id);
      }
    }
  }
  return { pages: outPages, items: outItems };
}

/** The element id a link's hash points at (`#setting-<key>`, or any row id); null for none. */
export function rowIdFromHash(hash: string): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The address a found row has: the page's address and the row in the hash. */
export const rowHref = (pageHref: string, rowId: string): string =>
  `${pageHref}#${encodeURIComponent(rowId)}`;

/** The place the window closes to: the last console page, never a settings or "You" address. */
export function closeTarget(last: string | null | undefined): string {
  const l = last ?? "/";
  const path = l.split(/[?#]/)[0] ?? "/";
  if (
    !l.startsWith("/") ||
    l.startsWith("//") ||
    path === "/settings" ||
    path.startsWith("/settings/") ||
    path === "/me" ||
    path.startsWith("/me/")
  )
    return "/";
  return l;
}
