# @academorix/peripherals: agent rules

Read `README.md` first, then the root `AGENTS.md`.

- Screens and services import `@academorix/peripherals` only, and hold ports from `createPeripherals`. Never import
  `./drivers`, `./memory`, a driver file, a native device module or a Stripe Terminal SDK outside a driver home
  (`packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs`). Add a driver home there, with its test, in the wave that builds it.
- Copy, don't depend (ADR 0052): never add a `@stackra/*` dependency. A port or driver missing on one platform is an
  STA issue in Stackra (team Figentra Engineering, through `figentra bot`), then a copy here with a `NOTICE` line.
- Drivers `implements` a port and take their zod device config; no container, no DI, no global state.
- A refusal is a value (`refuse(...)`), never a throw; a programming error (a malformed raster) throws.
- Every device stays off by default: `deviceConfigsSchema.parse({})` is all off and `createPeripherals` needs the
  academy's switch `true`. Never add a default that turns a device on, and never list one in an all-on set.
- Money is integer minor units (`MinorMoney`); never a float, never a formatted string in a port.
- No card data and no secret in any port, config, log, fixture or test: card details stay inside Stripe Terminal, and
  connection tokens come from our server.
- Text to a printer goes through `escposReceipt`'s printable-ASCII rule or a raster; never write raw text bytes.
- No casts, non-null assertions or lint disables. Every file opens with its contract (Purpose, Boundary, Runtime,
  Governing contract); one export per file; tests in `__tests__/`; `index.ts` barrels with named re-exports only.
- A new driver passes `portContractCases` (`./testing`) in its own test.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Receipt lines (may name a payer, an athlete or an amount) | passed through to the printer driver | never logged, stored or sent to a server by this package; the memory driver keeps them in memory for tests only |
| Scanned codes (check-in and pickup codes) | passed to the scanner's listeners | never logged or stored here; a pickup code is checked and spent (single use) by the server |
| Customer display views (basket labels, amounts) | passed through to the display driver | shown on the desk's own display only; not stored |
| Printer and terminal addresses, terminal ids | the desk's device settings (`deviceConfigsSchema`) | device-local network addresses and reader serials; no personal data, no secret |
| Card data | never here | stays inside Stripe Terminal; schemas refuse full card numbers in text and any card field in a pairing |
