# packages/shared/integrations/shopify/academorix-widgets — agent guide

The Shopify theme app extension: Liquid blocks, one script and fifteen locales. A theme app extension only: no server, no scopes.
The parent guide (`../AGENTS.md`) holds the rules of the whole integration; read it first, then `README.md` here.

## Rules

1. **The extension reads nothing of the shop** (orders, customers, products, cookies or storage) and holds no secret; it prints the
   elements the Academorix loader expects.
2. **The blocks are generated.** `scripts/generate-blocks.mjs` writes them from one table into `assets/extensions/academorix-widgets/`;
   `pnpm check` fails when a block was edited by hand. The Shopify CLI finds the extension through `extension_directories` in
   `../academorix-app/shopify.app.toml`.
3. **Tests** are `node --test __tests__/`: the extension's files, locales and the no-storage rule.

## PII

None. The blocks print elements for the academy's public website address and publishable key (public by design); nothing is stored in the shop.
