# @academorix/shopify-app

Academorix for Shopify. One folder, two packages, each with its own `package.json` and README:

| Folder | What it is |
| --- | --- |
| [`academorix-app/`](academorix-app/README.md) | the embedded app: a small Cloudflare Worker with no database and no access scopes; the merchant presses **Connect to Academorix** and the academy's website address and publishable key are stored in one metafield on the app's own installation |
| [`academorix-widgets/`](academorix-widgets/README.md) | the theme app extension: Liquid blocks for programmes, timetable, trial, enquiry, register and more, one script, and the locales; it reads the metafield, so the blocks work as soon as they are added |

The app holds no customer data and asks Shopify for no scope. Agent rules and the PII table are in
[`AGENTS.md`](AGENTS.md). Tests of each package are `node --test` in its `__tests__/`.
