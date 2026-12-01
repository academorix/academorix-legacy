# packages/shared/integrations/wordpress — agent guide

Academorix widgets for WordPress (Beta): the plugin in `academorix-widgets/` (main file, blocks, shortcode,
classic-editor chooser, Settings page, `uninstall.php`, `readme.txt` in the wordpress.org format, a `.pot` and fifteen
`.po` files), its zip build (`build.sh`), `scripts/tools/po2mo.mjs` and the tests in `__tests__/`. Read `README.md`.

## Rules

1. **A thin wrapper.** The plugin prints the one script the widget set-up screen hands out
   (`apps/sites/renderer/src/assets/embed/loader.src.js` is the loader, unchanged) and the element each block or shortcode stands for,
   with a fallback link inside. It adds no tracking and no script of its own.
2. **Escape everything printed.** A test enforces the escaping rule; a new output is escaped the same way.
3. **The approval page is the console's** (`<console>/connect/wordpress`), never a page on a public site host.
4. **`lang` follows the page's WordPress locale** mapped to the fifteen codes; a locale that is none of them
   prints no `lang`. A new string goes into the `.pot` and all fifteen `.po` files.
5. **No secret in the plugin.** The publishable key (`pk_…`) is public by design; nothing else is stored.
6. **The zip is a build artefact** (`dist/` is gitignored); `build.sh` writes it with its `.sha256`.
7. **Tests:** `node --test packages/shared/integrations/wordpress/__tests__` (escaping, `block.json`, strings, a PHP smoke run).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: the plugin collects no visitor data | one WordPress option (`academorix_widgets`: the academy's site address and publishable key) and short-lived connection-request transients | removed by `uninstall.php`; visitor requests go to the academy's own Academorix site through the loader, which sets no cookie |
