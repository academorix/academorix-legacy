/*
 * Staff / Coaches URLs (router: `people/staff/:id`, `people/coaches/:id`). Pure, so
 * `scripts/__tests__/staff-paths.test.mjs` pins them against the route table: the bare `/staff/:id` and
 * `/coaches/:id` are legacy redirects (lib/legacy-routes.ts), never a destination.
 */

/** The Staff or Coaches list. */
export const staffListPath = (coaches: boolean): string =>
  coaches ? "/people/coaches" : "/people/staff";

/** A member's 360 profile, where the edit drawer returns. */
export const staffProfilePath = (id: string, coaches: boolean): string =>
  `${staffListPath(coaches)}/${encodeURIComponent(id)}`;
