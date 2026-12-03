/**
 * Filters of the navigation document (menus, footer, phone footer): pure, so the loader
 * (`./index.ts` `getNavigation`) and the tests read the same functions.
 */
import { isStoreLink } from "../../../functions/apps-store/hosts.function.mjs";
import type { NavigationDoc } from "./schema";

/** The navigation without every menu, footer and phone-footer link whose address `drop` names. */
export function withoutLinks(nav: NavigationDoc, drop: (href: string) => boolean): NavigationDoc {
  const keep = <I extends { href: string }>(items: I[]) => items.filter((i) => !drop(i.href));
  return {
    ...nav,
    menus: nav.menus.map((m) => ({
      ...m,
      groups: m.groups?.map((g) => ({ ...g, items: keep(g.items) })),
    })),
    footer: nav.footer.map((c) => ({ ...c, items: keep(c.items) })),
    footerLinks: keep(nav.footerLinks),
    phoneFooter: nav.phoneFooter && {
      ...nav.phoneFooter,
      groups: nav.phoneFooter.groups.map((g) => ({
        ...g,
        items: keep(g.items),
        more: keep(g.more),
      })),
    },
  };
}

/**
 * The navigation without its links to the Apps store (`store:/…`, ACA-2608) when the store does not
 * serve in this build (production while `APPS_STORE_IN_PRODUCTION` is off), so no menu or footer
 * links to an address that answers 404; unchanged where it serves.
 */
export function withoutClosedStore(nav: NavigationDoc, open: boolean): NavigationDoc {
  return open ? nav : withoutLinks(nav, isStoreLink);
}
