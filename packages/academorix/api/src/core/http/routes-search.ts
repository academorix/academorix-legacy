import type { SearchHit } from "../insights/search";
import type { HttpRoutes } from "./routes";

/*
 * Command-center entity search: fans out to every service's `/search` (the @academorix/domain
 * contract, row 2.69) and merges — spread into `HTTP_ROUTES`. One source failing or answering
 * permission_denied never blanks the rest; each source is empty without its own permission.
 */

const none = { items: [] as never[] };

export const SEARCH_ROUTES: HttpRoutes = {
  search: {
    service: "people",
    endpoint: "GET /people/search",
    impl: (c) => async (q, limit) => {
      const [people, leads, staff, sessions, commerce] = await Promise.all([
        // Finance-only staff lack athletes.view: the people call may be denied.
        c.enc.people.search({ q, limit }).catch(() => none),
        c.enc.people.searchLeads({ q, limit }).catch(() => none),
        c.enc.tenancy.searchStaff({ q, limit }).catch(() => none),
        c.enc.scheduling.searchSessions({ q, limit }).catch(() => none),
        c.enc.commerce.searchCommerce({ q, limit }).catch(() => none),
      ]);
      return [
        ...people.items,
        ...[...leads.items, ...staff.items, ...sessions.items, ...commerce.items].map((h) => ({
          ...h,
          athleteId: null,
        })),
      ] as unknown as SearchHit[];
    },
  },
};
