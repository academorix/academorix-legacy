# packages/shared/integrations/shopify — agent guide

Academorix for Shopify: two packages of their own under one app folder. `academorix-app/` is the embedded app
(a small Cloudflare Worker with no database and no access scopes); `academorix-widgets/` is the theme app extension
(Liquid blocks, a script and fifteen locales). Read `README.md`, then the README of the package you change.

## Rules

1. **No access scopes, no customer data.** The app asks Shopify for no scope and the Worker has no storage binding;
   the one thing it keeps is the academy's website address and publishable key in a metafield on its own
   installation, which Shopify removes with the installation.
2. **The theme extension reads nothing of the shop** (orders, customers, products, cookies or storage) and holds
   no secret; it prints the elements the Academorix loader expects.
3. **Brand tokens are copied, not invented:** the screen's tokens come from `packages/figentra/theming/assets/css/theme.css`
   and a test fails on drift; fonts are bundled with their licences.
4. **The Content Security Policy is exact** (`academorix-app/src/core/page.ts`): this Worker's files, Shopify's
   App Bridge, calls to this Worker and the Academorix API, framing by Shopify admin. Widening it needs a test.
5. **Secrets:** `wrangler.jsonc` names the two secrets only; values are set by a human.
6. **Tests:** `node --test` in each package's `__tests__/` (JWT, webhooks, routes, screen, extension).
7. **Layout:** TypeScript lives in `academorix-app/src/functions/`, which has its own `tsconfig.json`; nothing in
   this folder uses a `lib/`, `utils/` or `helpers/` folder.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None about shoppers: the app holds no customer data | the privacy webhooks answer that statement (`academorix-app/src/index.ts`) | the shop's address and the academy's publishable key (public) sit in one app-installation metafield, deleted with the installation |
| Shopify session token (a short-lived JWT, checked and not stored) | memory of one request | HS256 check in `src/functions/jwt.ts`; never logged |
