import type { HttpRoutes } from "./routes";

/*
 * The hand-written half of the support route table. `routes-support.ts` is generated (from
 * tools/scripts/data/contract-parts/support.json); `intercomIdentity` stays by hand because the
 * action catalogue leaves Intercom out (it is being removed), so there is no row to generate it
 * from. Delete this file with `support-intercom.ts` when Intercom goes. Spread into `HTTP_ROUTES`
 * (routes.ts) beside `SUPPORT_ROUTES`.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const SUPPORT_CUSTOM_ROUTES: HttpRoutes = {
  intercomIdentity: {
    service: "support",
    endpoint: "GET /support/intercom/identity",
    impl: (c) => (q) =>
      wire(c.enc.support.intercomIdentity(q?.locale !== undefined ? { locale: q.locale } : {})),
  },
};
