# Academorix widgets for Shopify

The academy's booking form, timetable, programmes, branches map, open day, fixtures and results,
enquiry form and registration start, as **theme app blocks** for an academy's own Shopify shop (the
shop that sells kit). Boards: `EmbedShopify`, `EmbedUsage`, `EmbedSetup` (sites canvas).

This folder is the **theme app extension**: no server, no app proxy, no storefront data access, **no
scopes** (`[access_scopes] scopes = ""`). The widgets are publishable-key embeds, so the app never reads
a shop's orders, customers or products and holds no secret. The one-click connect screen lives in the
sibling `../academorix-app/` (see "Connecting a shop"). The only value a block
stores is the academy's public key (`pk_live_…`, safe in page source) and the academy's site address.

```
integrations/shopify/academorix-widgets/
  shopify.app.toml                  app config, placeholders only (client id is the owner's)
  package.json                      scripts (Shopify CLI through npx, never installed globally)
  scripts/generate-blocks.mjs       the one table the nine blocks are written from
  tests/extension.test.mjs          node --test: schemas, fifteen languages, no secret, loader script
  extensions/academorix-widgets/    the theme app extension
    shopify.extension.toml
    blocks/                         8 app blocks (one per widget) + open-day-banner (app embed)
    snippets/academorix-widget.liquid   the one markup all nine blocks render
    assets/academorix-widgets.js    puts the academy's loader on the page, once
    assets/academorix-widgets.css
    locales/                        en.default + 14 languages, each as <code>.json and <code>.schema.json
```

## What the merchant does

1. Online Store, then Themes, then **Customize** on the theme in use.
2. On the page you want, **Add block**, then **Academorix** and the widget (Timetable, Programmes,
   Trial booking, Branches map, Next open day, Fixtures and results, Enquiry form, Registration start).
   The **Open-day banner** is an app embed: turn it on under **App embeds** and it shows on every page.
3. In the block's settings paste the **Academy site address** (Website, Widgets, Code in Academorix) and the
   **Publishable key** (Website, Widgets, Keys). Look, theme, how it opens, language (follow the page or
   one of fifteen), a minimum height and, for most widgets, one branch are optional.
4. In Academorix, **allow the shop's addresses on the key** (Website, Widgets, Keys, Allowed sites). The
   theme editor shows the exact addresses under the block (the shop's own address and its
   `*.myshopify.com` address, which the editor's preview uses). Until the shop is allowed, visitors see the
   plain link to the academy's site instead of the widget, as for any site that is not on the key.

The console's set-up screen (Website, Widgets, step 5 Code, the **Shopify** tab) shows the same steps in
English, Arabic and Russian, with the site address ready to copy.

## How a block renders

`snippets/academorix-widget.liquid` prints what the console's HTML code prints, once per block:

```html
<div class="academorix-widget" data-academorix-widgets data-site="https://<academy>.sites.academorix.com" data-key="pk_live_…">
  <academorix-timetable look="card" theme="auto" lang="auto">
    <a href="https://<academy>.sites.academorix.com/">See the timetable on our academy's website</a>
  </academorix-timetable>
</div>
```

- **The loader is added once per page.** Every block names `assets/academorix-widgets.js` in its schema
  (`"javascript"`), which Shopify attaches once per page however many blocks there are. The script reads the
  first wrapper whose address and key are well formed (an `https` origin with a public host name; a key
  matching `WIDGET_KEY_PATTERN`) and adds `<script async src="<site>/embed/v1/loader.js" data-key="<key>">`.
  It sends nothing, reads no cookie or storage and nothing of the shop. If a page has blocks for two
  different academies, the first block's pair is used (one key per page is how the loader works).
- Without scripts, or before the loader runs, a visitor sees the plain link to the academy's site (the
  link text is in the shop's language when it is one of the fifteen, else English).
- The language is `auto`: the loader follows the page's `lang` (Shopify sets it from the shop's language,
  `zh-CN` reads as Simplified Chinese). A chosen language sets the widget's own words; the link text
  follows the shop's language.
- Every value is escaped on output; a wrong address or key prints nothing for visitors, and in the theme
  editor prints a short note saying what is wrong.
- The block never loads anything itself except the loader the academy chose to add. A shop's own CSP, if it
  has one, must allow the academy's site address for scripts and frames.

## Connecting a shop

Two ways, and a shop can use either:

1. **One click (the Academorix app).** `integrations/shopify/academorix-app/` is a small embedded app (a
   Cloudflare Worker, no database, no scopes). The merchant opens **Apps, Academorix** in Shopify admin,
   presses **Connect to Academorix**, an admin of the academy says yes in the console (the handshake of
   `integrations/CONNECT-CONTRACT.md`), and the approved site address and publishable key are stored in
   one metafield on the app's own installation. The blocks read it, so nothing is pasted. **Leave** and
   uninstalling tell Academorix the shop left.
2. **By hand (the fallback, unchanged).** Copy the key and the site address from the widget set-up and
   paste them into the block's settings, then add the shop's address under **Allowed sites** (audited like
   every key change). Nothing about the shop reaches Academorix.

The blocks use the app's connection when the shop has one (`app.metafields.academorix.connection`, both
values present) and the block's own settings otherwise (`snippets/academorix-widget.liquid`). Nothing else
about the extension changed: still no server of its own, no scopes, no secret.

## Checks (no install needed)

```bash
cd integrations/shopify/academorix-widgets
node --test tests/               # schemas, fifteen locale sets, no secret, the loader script
node scripts/generate-blocks.mjs --check
```

Shopify's own checks run through the CLI, which is not installed globally: use `npx`.

```bash
npx --yes @shopify/cli@latest theme check --path extensions/academorix-widgets
npx --yes @shopify/cli@latest app config link        # owner, once: writes the client id locally
npx --yes @shopify/cli@latest app dev                # a development store, owner or a developer
npx --yes @shopify/cli@latest app build
npx --yes @shopify/cli@latest app deploy             # OWNER ONLY. Never from an agent or CI.
```

The same commands exist as `pnpm`/`npm` scripts in `package.json` (`config:link`, `dev`, `theme:check`,
`build`, `owner:deploy`). Nothing here runs `deploy` by itself, touches a store or needs a secret.

## Languages

English (`en.default`) and fourteen more: `ar`, `hi`, `ur`, `bn`, `ml`, `fil`, `fa`, `ru`, `zh-CN`, `fr`,
`es`, `pt-BR`, `de`, `tr`. Shopify names Simplified Chinese `zh-CN`; the platform calls it `zh-Hans` (the
block's language list sends `zh-Hans`, which the loader understands). Each language has two files:
`<code>.json` (what a visitor or the theme editor note says) and `<code>.schema.json` (the theme editor's
labels, help text and block names, at most 25 characters). 46 strings in all.

**Beta:** English, Arabic and Russian are read. The other twelve were written in the platform's glossary
voice (`NOTES/lang15/glossary.json`) and are **Beta until a native reader has read them**; the language
setting's help text says so in every language. The words for Website, Widgets, Code and Keys follow the
console's names and are updated when the console's own fifteen languages land.

## Owner steps

Creating the Partner account and the app, linking the CLI, the App Store listing and its review are in
`OWNER-STEPS-PLUGINS.md` (Shopify heading) in the owner's notes. No client id, secret or token is ever
written into this repository.

## What changes for `academorix.site`

Nothing in this extension: the loader origin is whatever address the academy pastes (its
`<slug>.sites.academorix.com` today). A shop that uses an academy's own domain on the sites host pastes
that address instead.
