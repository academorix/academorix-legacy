import type { HttpRoutes } from "./routes";

/*
 * The Teams page (`SiteTeamsApi`, src/core/comms/site-teams.ts) over `marketing`. Spread into `HTTP_ROUTES`
 * (routes.ts); its own file so parallel lanes don't edit the same table.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const SITE_TEAMS_ROUTES: HttpRoutes = {
  siteTeams: {
    service: "marketing",
    endpoint: "GET /marketing/site/teams",
    impl: (c) => () => wire(c.enc.marketing.siteTeams()),
  },
  stageSiteTeams: {
    service: "marketing",
    endpoint: "PUT /marketing/site/teams",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.stageSiteTeams({
          idempotencyKey: i.idempotencyKey,
          changes: [...i.changes],
        }),
      ),
  },
  discardSiteTeams: {
    service: "marketing",
    endpoint: "POST /marketing/site/teams/discard",
    impl: (c) => (i) =>
      wire(c.enc.marketing.discardSiteTeams({ idempotencyKey: i.idempotencyKey })),
  },
  publishSiteTeams: {
    service: "marketing",
    endpoint: "POST /marketing/site/teams/publish",
    impl: (c) => (i) =>
      wire(c.enc.marketing.publishSiteTeams({ idempotencyKey: i.idempotencyKey })),
  },
};
