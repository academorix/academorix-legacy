import type { HttpRoutes } from "./routes";

/*
 * The hand-written half of the staff route table. `routes-staff.ts` is generated (from
 * tools/scripts/data/contract-parts/staff.json); this route stays by hand because it pages the
 * user ids 100 at a time and joins the answers. Spread into `HTTP_ROUTES` (routes.ts) beside
 * `STAFF_ROUTES`.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const STAFF_CUSTOM_ROUTES: HttpRoutes = {
  staffPhotoLinks: {
    service: "tenancy",
    endpoint: "GET /tenancy/staff/photos/links",
    // A GET (it writes nothing, so a read-only academy keeps it): 100 ids per request keeps the
    // query string short; the answers are joined.
    impl: (c) => async (i) => {
      const ids = [...i.userIds];
      const pages = await Promise.all(
        Array.from({ length: Math.ceil(ids.length / 100) }, (_, n) =>
          c.enc.tenancy.staffPhotoLinks({
            userIds: ids.slice(n * 100, n * 100 + 100),
            ...(i.size ? { size: i.size } : {}),
          }),
        ),
      );
      return wire({ links: pages.flatMap((p) => p.links) });
    },
  },
};
