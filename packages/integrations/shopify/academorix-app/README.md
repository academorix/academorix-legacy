# Academorix for Shopify: the embedded app

A small **Cloudflare Worker** with no database and **no access scopes**. A merchant opens **Apps, Academorix** in
Shopify admin, presses **Connect to Academorix**, an admin of the academy says yes in the Academorix console, and the
academy's website address and publishable key are stored in one metafield on the app's own installation. The theme
extension (`../academorix-widgets`) reads that metafield, so the merchant adds the blocks and they just work. The
by-hand route (paste the address and key into each block) stays as the fallback.

```
packages/integrations/shopify/academorix-app/
  shopify.app.toml          app config: embedded, no scopes, the privacy webhooks, the extension folder
  wrangler.jsonc            the Worker (names of the two secrets only, one public API variable)
  src/index.ts              routes and the privacy statement (this app holds no customer data)
  src/jwt.ts                session-token check (HS256)
  src/webhooks.ts           webhook HMAC check
  src/shopify.ts            token exchange, the metafield, the shop's address, the uninstall subscription
  src/connect.ts            Academorix' public connect endpoints, the stored shape
  src/seal.ts               the connection's left proof, sealed with the client secret (AES-GCM, HKDF)
  src/page.ts, texts.ts     the one screen (server-rendered), its CSP; words in en, ar, ru
  public/assets/            app.js, app.css (brand tokens), bundled fonts with their licences
  tests/                    node --test: JWT, webhooks, routes, screen, tokens, the seal, no secret
```

## The screen

One page, brand tokens only (copied from `packages/figentra/theming/assets/css/theme.css`, a test fails on drift), fonts
bundled, no script from anywhere but this Worker and Shopify's own **App Bridge** (`cdn.shopify.com`, which Shopify
requires). The Content Security Policy allows exactly: this Worker's files, App Bridge, calls to this Worker and the
Academorix API, and framing by `admin.shopify.com` and the shop's own `myshopify.com` address. States:

| State | What the merchant sees |
| --- | --- |
| Checking | a spinner while the app asks the Worker for the shop's state |
| Not connected | the shop address (prefilled with the shop's primary domain) and **Connect to Academorix** |
| Waiting for approval | "an admin needs to say yes", a link to the approval page (opened in a new tab), Cancel |
| Connected | the academy's name, shop address, academy website, the key as prefix and last four, who and when, **Leave** |
| Error | the cause in plain words (session ended, Academorix or Shopify not reachable, too many tries, no website address) and Try again |

Texts exist in English, Arabic (right to left) and Russian, chosen from Shopify's `locale`, then the browser. The other
twelve languages follow when translation resumes.

## The handshake

The same flow as the WordPress plugin (`apps/academorix/docs/src/internal/integrations/connect-contract.md`, addresses 1 to 4):

1. The page asks `POST <api>/sites/connect/requests` (public, no credentials) for a code for the shop address.
   The code is 32 random bytes, single use, 10 minutes.
2. The page opens the approval page `<console>/connect/shopify?code=...` (the address the API returns) in a new tab and
   polls `POST <api>/sites/connect/poll` every 3 seconds. The code and poll value live in the page's memory only.
3. On `approved`, the page tells the Worker (`POST /api/connection`, with the session token). **The Worker reads the answer
   from Academorix itself** (it never stores what the browser claims), checks the key's shape and that the academy has a
   website address, and writes the metafield `academorix.connection` (type JSON) on the app installation:
   `{ "v": 1, "site": "https://<academy site>", "key": "<publishable key>", "shop": "<shop address>", ... }`. Public values,
   and one sealed one: the publishable key is public by design, and the connection's **left proof** (the approved
   answer's `leftProof`, contract address 4, which lets only this shop say it left) is stored as `leftSeal`, sealed by
   `src/seal.ts` with AES-GCM under a key derived (HKDF-SHA-256) from the app's client secret and bound to this key and
   shop, so the theme, a log or a copy to another connection learns nothing from it. Never the proof in the clear. **The shop address must be the session's own** (the verified
   token's `dest`, `https://<shop>.myshopify.com`) **or that shop's primary domain as the Admin API answers it for the
   same session**; anything else the page typed is refused with `403 shop_mismatch` and never echoed (SI8).
4. The Worker also subscribes this shop to `app/uninstalled`, at an address that carries the public values
   `/sites/connect/left` needs and the same seal (`p`) (the app keeps no database to look them up later, and the
   installation's metafield is gone by the time the app is uninstalled). The webhook is verified by HMAC.
5. **Leave** (page) clears the metafield, removes that subscription and calls `POST <api>/sites/connect/left` with the
   proof opened from the seal. Uninstalling the app does the last part through the webhook (the proof opened from `p`).
   With the proof the console believes it and shows "<shop> left on <date>"; without one (a connection made before
   1.1.0, or a seal that does not open) the mark is recorded unproven and the console shows nothing. `left` only marks
   the connection in the console; an admin removes the address from the key there (a public call cannot remove an
   address safely).

   **Replays.** The webhook has no replay guard by webhook id, on purpose: Shopify's `X-Shopify-Webhook-Id` and
   `X-Shopify-Triggered-At` headers are not covered by the HMAC (only the body is), so a guard built on them could be
   walked round by whoever replays a captured delivery, and the Worker keeps no storage to remember ids. What a replay
   can do is limited by the server: `left` acts only when the site host, the key and the shop address together match
   the stored connection, it only sets the "the shop disconnected" mark once, and it never removes an address or a
   key. A replayed old uninstall after a reconnect carries the old connection's proof, which a new Allow stopped
   proving anything, so the console shows nothing for it; it cannot cut the site off either way.

Every call from the page to the Worker carries a **session token**: the HS256 JWT App Bridge gives
(`shopify.idToken()`). The Worker checks the signature with the app's client secret, `exp`, `nbf`, that `aud` is the
client id, that `dest` is a shop's own `myshopify.com` address and `iss` a Shopify host naming the same shop. The shop is
always taken from the token, never from the request. It then exchanges the token for an Admin API token ("token
exchange", Shopify managed installation, `use_legacy_install_flow = false`) per request and keeps nothing.

## Privacy

The app asks for **no scopes**, so no customer, order or product of any shop ever reaches it. The three mandatory privacy
webhooks (`customers/data_request`, `customers/redact`, `shop/redact`) are declared in `shopify.app.toml`, verified by
HMAC at `/webhooks/compliance`, and answered 200 with nothing to hand over or erase. The one thing kept per shop is the
metafield above (public values and the sealed left proof), which Shopify removes with the installation. No cookie is ever set; the Worker has no storage binding.

## Names and secrets

Two Worker secrets, set by the owner, never a value in this repo (the tests make their own per run):

- `SHOPIFY_API_KEY`: the app's client id.
- `SHOPIFY_API_SECRET`: the app's client secret.

Both live in Infisical `/apps/shopify-app` and reach the Worker with `pnpm academorix secrets sync-shopify-app <staging|prod>`
(listed in `.agents/rules/secrets.md` and `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md`). One public variable,
`ACADEMORIX_API_URL`, is in `wrangler.jsonc` per environment. Without a name the Worker answers 503 and says which
(`GET /health` lists the names that are missing, never a value).

## Checks (no install needed)

```bash
cd packages/integrations/shopify/academorix-app
pnpm run typecheck          # tsc over src/ with the repo's TypeScript
pnpm test                   # node --test __tests__/ (Node 24 reads the TypeScript source directly)
```

This folder is not a pnpm workspace member (like `../academorix-widgets` and the WordPress plugin), so it adds nothing
to the lockfile; CI does not run it by itself. The Shopify CLI and wrangler run through `npx`, never installed globally.

## Things only a real development store can prove

Written from Shopify's documentation, not yet run against a shop. The owner steps (section "Academorix one-click app, E")
walk through each:

- **The metafield in the theme.** The blocks read `app.metafields.academorix.connection.value`. App installation metafields
  with a custom namespace should be readable from a theme app extension without a definition; if the editor note shows the
  by-hand message after connecting, the fix is a metafield definition with storefront access for that namespace and key.
- **`extension_directories = ["../academorix-widgets/extensions/*"]`.** If the CLI refuses an extension outside the app's
  own folder, move the extension folder under this one. Never deploy from `../academorix-widgets`: it has no app
  configuration any more, so the one configuration here cannot be overwritten.
- **App Bridge and the CSP.** Only the CDN script is allowed. If the browser console reports a blocked request from App
  Bridge, tell the lead which host; do not loosen the policy by hand.
- **Token exchange with no scopes.** Expected to work for an app on managed installation. If Shopify answers 400, tell the lead.

## What changes for `academorix.site`

Nothing here: the API address is per environment (`wrangler.jsonc`), the academy's website address comes from the connect
answer, and `academorix.site` is reserved, not wired.

## Releases

The app's version is `package.json`'s. A release is the Worker (`owner:deploy-worker`) and, when the configuration or the
extension changed, the app (`owner:deploy-app`); both are owner steps.

- **1.1.0** (ACA-2625): the connection's left proof. The approved answer's `leftProof` is kept sealed (`leftSeal` in the
  metafield, `p` in the uninstall address) and sent with `left` on Leave and on uninstall, so the academy's console
  believes the shop left. Worker only: no configuration, scope or extension change. A shop connected with 1.0.0 keeps
  working; its next Connect gives Leave its proof.
- **1.0.0**: the embedded app, Connect, Leave, the uninstall webhook, the privacy webhooks.
