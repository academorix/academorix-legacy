import type { HttpRoutes } from "./routes";

/*
 * The hand-written half of the Trials route table. `routes-trials.ts` is generated (from
 * tools/scripts/data/contract-parts/trials.json); `inviteTrialCandidate` stays by hand because it
 * copies the nested `child` and `guardian` objects before the call. Spread into `HTTP_ROUTES`
 * (routes.ts) beside `TRIALS_ROUTES`.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const TRIALS_CUSTOM_ROUTES: HttpRoutes = {
  inviteTrialCandidate: {
    service: "people",
    endpoint: "POST /people/trials/candidates",
    impl: (c) => (i) =>
      wire(
        c.enc.people.inviteTrialCandidate({
          ...i,
          child: { ...i.child },
          guardian: { ...i.guardian },
        }),
      ),
  },
};
