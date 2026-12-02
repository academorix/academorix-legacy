import type { HttpRoutes } from "./routes";

/*
 * The OAuth consent and connected apps (ACA-2714): served by identity. The contract types are the
 * wire's own shape, so nothing is converted here.
 */
export const OAUTH_ROUTES: HttpRoutes = {
  oauthConsent: {
    service: "identity",
    endpoint: "POST /identity/oauth/consent",
    impl: (c) => (input) => c.enc.identity.oauthConsent({ query: input.query }),
  },
  oauthDecision: {
    service: "identity",
    endpoint: "POST /identity/oauth/decision",
    impl: (c) => (input) =>
      c.enc.identity.oauthDecision({
        query: input.query,
        allow: input.allow,
        ...(input.scopes ? { scopes: [...input.scopes] } : {}),
        ...(input.academyId ? { academyId: input.academyId } : {}),
      }),
  },
  oauthGrants: {
    service: "identity",
    endpoint: "GET /identity/oauth/grants",
    impl: (c) => () => c.enc.identity.oauthGrants(),
  },
  revokeOAuthGrant: {
    service: "identity",
    endpoint: "DELETE /identity/oauth/grants/:id",
    impl: (c) => (input) => c.enc.identity.revokeOAuthGrant(input.id),
  },
};
