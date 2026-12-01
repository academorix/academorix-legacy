# packages/shared/integrations/shopify/academorix-app — agent guide

The embedded Shopify app: one small Cloudflare Worker with no database and no access scopes. The parent guide (`../AGENTS.md`)
holds the rules of the whole integration (no scopes, no customer data, brand tokens copied, an exact Content Security Policy,
secrets by name only); read it first, then `README.md` here.

## Rules

1. **Code lives in `src/`.** The entry is `src/index.ts`; its helpers (session token, webhook HMAC, the Shopify calls, the connect
   endpoints, the one screen and its words) are in `src/core/`. The screen's script, style and bundled fonts are in `assets/assets/`
   (the Worker serves the folder `assets/`, so a file keeps its address `/assets/<file>`).
2. **`shopify.app.toml` stays at this folder's root:** the Shopify CLI reads it from there. It holds placeholders only; the real
   client id goes into a local `shopify.app.<name>.toml`, which git ignores.
3. **Tests** are `node --test "__tests__/*.test.mjs"`: JWT, webhooks, routes, the screen, tokens, no secret.
4. **No secret in the repo.** `wrangler.jsonc` names the two Worker secrets; values are set by a human.

## PII

None. The app holds no shopper data: it keeps one metafield on its own installation (the academy's public website address and publishable
key), which Shopify removes with the installation. The session token is checked and never stored or logged.
