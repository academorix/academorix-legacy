import type { SearchHit } from "../search";
import type { HttpRoutes } from "./routes";

/* Command-center entity search (services/academy/people/search.ts, services/platform/tenancy/console.ts searchStaff, services/money/commerce/search.ts) — spread into `HTTP_ROUTES`. */

export const SEARCH_ROUTES: HttpRoutes = {
  search: {
    service: "people",
    endpoint: "GET /people/search",
    impl: (c) => async (q, limit) => {
      const [people, staff, commerce] = await Promise.all([
        // Finance-only staff lack athletes.view: the people call may be denied without blanking commerce hits.
        c.enc.people.search({ q, limit }).catch(() => ({ items: [] })),
        // Staff (empty without structure.view) — same rule: one source failing never blanks the rest.
        c.enc.tenancy.searchStaff({ q, limit }).catch(() => ({ items: [] })),
        // Invoices and orders are a bonus: a commerce outage must not blank the people hits.
        c.enc.commerce.searchCommerce({ q, limit }).catch(() => ({ items: [] })),
      ]);
      return [
        ...people.items,
        ...staff.items.map((h) => ({ ...h, athleteId: null })),
        ...commerce.items.map((h) => ({ ...h, athleteId: null })),
      ] as unknown as SearchHit[];
    },
  },
};
