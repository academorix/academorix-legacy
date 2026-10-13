import type { SearchHit } from "../search";
import type { HttpRoutes } from "./routes";

/* Command-center entity search (services/academy/people/search.ts) — spread into `HTTP_ROUTES`. */

export const SEARCH_ROUTES: HttpRoutes = {
  search: {
    service: "people",
    endpoint: "GET /people/search",
    impl: (c) => async (q, limit) =>
      (await c.enc.people.search({ q, limit })).items as unknown as SearchHit[],
  },
};
