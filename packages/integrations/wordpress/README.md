# Academorix widgets for WordPress (Beta)

The plugin lives in `academorix-widgets/` (a real plugin: main file, blocks, shortcode, classic editor
chooser, Settings, Academorix, `uninstall.php`, `readme.txt` in the wordpress.org format, a `.pot` and
fifteen `.po` files). It is a thin wrapper round the script tag the widget set-up screen hands out:
[`apps/sites/sites/src/assets/embed/loader.src.js`](../../../apps/sites/sites/src/assets/embed/loader.src.js) is the loader, unchanged.

```bash
node --test packages/integrations/wordpress/__tests__     # checks (escaping rule, block.json, strings, PHP smoke run)
packages/integrations/wordpress/scripts/build.sh              # dist/academorix-widgets-<version>.zip (+ .sha256), gitignored
```

## What it prints

On a page with a widget (and only there) the plugin enqueues one script, the academy's own
`<site>/embed/v1/loader.js` (or the pinned `/embed/v1.2.0/loader.js` with its integrity hash from
`apps/sites/sites/public/embed/versions.json`), `async`, with `data-key="pk_…"`. Each block or shortcode prints
the element the loader expects, with the fallback link inside:

```html
<academorix-timetable theme="auto" lang="hi"><a href="https://elite.sites.academorix.com/">Open Timetable on our website</a></academorix-timetable>
```

`lang` follows the page's WordPress locale (`determine_locale()`, so a multilingual plugin answers for the
page) mapped to the fifteen codes (`zh_TW` and `zh_HK` map to none; `pt_PT` is `pt-BR`, as in the loader);
a block can fix a language; a locale that is none of the fifteen prints `lang="auto"`, and the loader
falls back to the academy's default.

## Never a secret

The plugin holds the academy's site address, the **publishable** key (public by design), what a
connection recorded (academy name, when, and who approved only if the approving admin chose to show their name)
and, since 1.1.0, the connection's **left proof** (the approved poll's `leftProof`, contract address 4): 43
random-looking characters that only let this site tell Academorix it left. It is checked for its shape before
it is saved, handed to `admin.js` on Settings, Academorix only (a `manage_options` screen), sent only to
`/sites/connect/left` on Disconnect, and forgotten on Disconnect, on a change of address or key and on
uninstall. There is no field for a secret. PHP makes no
remote call (a test fails on `wp_remote_*`, curl, `file_get_contents`, `fopen`). The editor loads no widget.

## Connecting (follows `../../../apps/academorix/docs/src/internal/integrations/CONNECT-CONTRACT.md`)

**Decision: the approval page is the console's** (`<console>/connect/wordpress`, where the session cookie
lives), never a page on a public site host. The sites host drops `Cookie` and `Authorization` and never sets the
console session, so it cannot know who is signed in; the console signs the person in and comes back to the
address. The board's look is kept (it is the console route, drawn as the board's page).

The requests of the connect attempt (`POST /sites/connect/requests`, `/sites/connect/poll`,
`/sites/connect/left`, `GET /sites/widget-access`) are made by `assets/admin.js` **in the admin's own
browser**, on Settings, Academorix only, with `credentials: "omit"`: PHP makes none (task rule). The two
one-time values (`code`, `poll`) live in the tab's memory for at most ten minutes and are never sent to
WordPress (a test checks it). When the poll says `approved`, the script posts the answer to the plugin's own
`admin-post.php?action=academorix_widgets_save_connection` (a WordPress nonce, `manage_options`), which checks
the key is a publishable key, the shop address is this site's own origin, the hosts are hosts, and the
console origin is an Academorix domain, then saves. Check connection and the hourly check store one word
(connected, not_listed, revoked) through `admin-ajax.php` (nonce, capability, fixed list).

The API is the one of the environment the site lives in, read from the site's host (`*.sites.academorix.com`
and own domains: `api.academorix.com`; `*.sites-staging.academorix.com`: `staging.api.academorix.com`;
`*.sites.academorix.online`: `api.academorix.online`; see the contract's Addresses table). The approval page
must be on a console host (`<name>.academorix.com` or `.online`, one label, or the staging console), never a
public site host; `admin.js` and `academorix_widgets_is_console_origin()` use the same pattern.

The caller is a WordPress admin page on the shop's own origin, so the four endpoints must answer any origin without
credentials (`Access-Control-Allow-Origin: *`, `Access-Control-Allow-Headers: Content-Type`, an answer to `OPTIONS`).
Encore's default `allow_origins_without_credentials` (`*`) does this and `services/encore.app` does not narrow it
(read in the code, answered by the local API); it has not been confirmed on staging with an `OPTIONS` request to
`/sites/connect/poll`. Without it Connect shows "Academorix could not be reached" and the key can still be pasted.

States, as the board draws them: Connected card (key masked, this site, connected by when the admin chose to show their name); "This site isn't on the
key's allowed sites" (also shown locally when the site's address changed since it was connected: `moved`);
"The key was revoked on <date>" with Connect (the date is the day the plugin first saw the key stopped: the
API answers a stopped key with 404 and no date); the same warnings sit inside every block in the editor.

## Where the zip comes from

Install from wordpress.org once listed (owner steps in `apps/academorix/docs/src/internal/runbooks/owner-steps-plugins.md`), or upload the zip from the
Academorix site's downloads page (Plugins, Add Plugin, Upload Plugin). Hosting the zip there is not built:
`build.sh` makes it and its SHA-256.

## Strings

56 plugin strings in `academorix-widgets/languages/`: `academorix-widgets.pot` and one `.po` per language
(`ar`, `bn_BD`, `de_DE`, `en_US`, `es_ES`, `fa_IR`, `fil`, `fr_FR`, `hi_IN`, `ml_IN`, `pt_BR`, `ru_RU`,
`tr_TR`, `ur`, `zh_CN`), written in the glossary voice (`NOTES/lang15/glossary.json`). Beta: only a native
reader makes them final; the readme says so. `build.sh` compiles the `.mo` files into the zip (no gettext
needed: `scripts/tools/po2mo.mjs`). A regional locale reads its language's bundled file (`es_MX` reads `es_ES`).
WordPress.org translations, when they exist, win.

## Tests that do not run here

No WordPress runner (wp-env, WordPress Playground) is installed and none may be installed globally, so there is
no browser test of the real plugin; `__tests__/harness` runs the plugin's PHP against a stand-in WordPress under
`php`. A first run in a real WordPress is an owner step.
