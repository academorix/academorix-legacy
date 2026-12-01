import type { HttpRoutes } from "./routes";

/*
 * The website asks and the platform pieces behind the Website editor (`WebsiteAsksApi`,
 * src/core/comms/website-asks.ts) over `marketing` and `tenancy`. Spread into `HTTP_ROUTES` (routes.ts) — its
 * own file so parallel lanes don't edit the same table. Contract inputs use readonly arrays; the
 * generated params are plain, so they are copied at the boundary.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const WEBSITE_ASKS_ROUTES: HttpRoutes = {
  // --- Ask more staff (editor) --------------------------------------------------------------------
  askSiteCoaches: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/coaches/ask",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.askSiteCoaches({
          idempotencyKey: i.idempotencyKey,
          ...(i.refs?.length ? { refs: [...i.refs] } : {}),
        }),
      ),
  },
  siteCoachAsks: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/coaches/asks",
    impl: (c) => () => wire(c.enc.marketing.siteCoachAsks()),
  },
  confirmStaffDeclaration: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/coaches/declaration",
    impl: (c) => (i) =>
      wire(c.enc.marketing.confirmStaffDeclaration({ idempotencyKey: i.idempotencyKey })),
  },
  staffDeclarationStatus: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/coaches/declaration",
    impl: (c) => () => wire(c.enc.marketing.staffDeclarationStatus()),
  },

  // --- the staff member's own Website profile (app) -----------------------------------------------
  myWebsiteProfile: {
    service: "marketing",
    endpoint: "GET /marketing/me/website-profile",
    impl: (c) => () => wire(c.enc.marketing.myWebsiteProfile()),
  },
  saveMyWebsiteProfile: {
    service: "marketing",
    endpoint: "PUT /marketing/me/website-profile",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.saveMyWebsiteProfile({
          idempotencyKey: i.idempotencyKey,
          shows: i.shows,
          ...(i.showSurname === undefined ? {} : { showSurname: i.showSurname }),
          ...(i.bio === undefined ? {} : { bio: i.bio }),
        }),
      ),
  },

  // --- Ask a guardian (editor) --------------------------------------------------------------------
  siteQuoteAsks: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/quotes/asks",
    impl: (c) => () => wire(c.enc.marketing.siteQuoteAsks()),
  },
  askSiteQuote: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/quotes/asks",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.askSiteQuote({
          idempotencyKey: i.idempotencyKey,
          guardianId: i.guardianId,
          quote: i.quote,
          ...(i.source ? { source: i.source } : {}),
          ...(i.athleteId ? { athleteId: i.athleteId } : {}),
        }),
      ),
  },

  // --- the guardian's own answers (app) -----------------------------------------------------------
  myQuoteAsks: {
    service: "marketing",
    endpoint: "GET /marketing/me/quote-asks",
    impl: (c) => () => wire(c.enc.marketing.myQuoteAsks()),
  },
  myQuoteAsk: {
    service: "marketing",
    endpoint: "GET /marketing/me/quote-asks/:id",
    impl: (c) => (id) => wire(c.enc.marketing.myQuoteAsk(id)),
  },
  answerQuoteAsk: {
    service: "marketing",
    endpoint: "POST /marketing/me/quote-asks/:id/answer",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.answerQuoteAsk(i.id, {
          idempotencyKey: i.idempotencyKey,
          answer: i.answer,
          ...(i.nameAs ? { nameAs: i.nameAs } : {}),
        }),
      ),
  },
  withdrawQuoteAsk: {
    service: "marketing",
    endpoint: "POST /marketing/me/quote-asks/:id/withdraw",
    impl: (c) => (i) =>
      wire(c.enc.marketing.withdrawQuoteAsk(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- the add-ons the academy has (tenancy) ------------------------------------------------------
  academyAddOns: {
    service: "tenancy",
    endpoint: "GET /tenancy/add-ons",
    impl: (c) => () => wire(c.enc.tenancy.academyAddOns()),
  },

  // --- an organisation hub on its own domain (tenancy) --------------------------------------------
  orgHubDomains: {
    service: "tenancy",
    endpoint: "GET /organizations/:id/website-hub/domains",
    impl: (c) => (id) => wire(c.enc.tenancy.orgHubDomains(id)),
  },
  addOrgHubDomain: {
    service: "tenancy",
    endpoint: "POST /organizations/:id/website-hub/domains",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.addOrgHubDomain(i.organizationId, {
          idempotencyKey: i.idempotencyKey,
          hostname: i.hostname,
          ...(i.main === undefined ? {} : { main: i.main }),
        }),
      ),
  },
  setOrgHubDomainMain: {
    service: "tenancy",
    endpoint: "PUT /organizations/:id/website-hub/domains/:domainId/main",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.setOrgHubDomainMain(i.organizationId, i.domainId, {
          idempotencyKey: i.idempotencyKey,
          main: i.main,
        }),
      ),
  },
  emailOrgHubDomainSteps: {
    service: "tenancy",
    endpoint: "POST /organizations/:id/website-hub/domains/:domainId/email-steps",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.emailOrgHubDomainSteps(i.organizationId, i.domainId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.to ? { to: i.to } : {}),
        }),
      ),
  },
  verifyOrgHubDomain: {
    service: "tenancy",
    endpoint: "PUT /organizations/:id/website-hub/domains/:domainId/verify",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.verifyOrgHubDomain(i.organizationId, i.domainId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  removeOrgHubDomain: {
    service: "tenancy",
    endpoint: "DELETE /organizations/:id/website-hub/domains/:domainId",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.removeOrgHubDomain(i.organizationId, i.domainId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
};
