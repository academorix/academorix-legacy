# @academorix/peripherals

The desk hardware layer (ACA-2792): the QR and barcode scanner, the receipt and label printers, the cash drawer, the
card terminal and the customer display, for the Electron desktop app and phones and tablets. Screens and services talk
to seven **ports** and nothing else; one **factory** picks the drivers for the platform.

It is a local copy of Stackra's peripherals core (`@stackra/peripherals` `src/core` and `src/contracts` at
`a652bc60`, MIT; see `NOTICE`). Nothing here depends on `@stackra/*` (ADR 0052): a dependency would pull
`@stackra/platform` and its container into Electron main.

## Entries

| Import | Who may import it | What it holds |
| --- | --- | --- |
| `@academorix/peripherals` | anyone | the ports and their types, `CapabilityResult`, the zod device configs and input schemas, `parseGs1ElementString`, `parseEmbeddedBarcode`, `gs1CheckDigit`, `isEscposText`, `containsCardNumber`, `createPeripherals` |
| `@academorix/peripherals/drivers` | driver homes only | `escposReceipt`, `escposReceiptJob`, `escposRaster`, `escposDrawerKick`, `zplRaster`, `refuse` |
| `@academorix/peripherals/memory` | driver homes and tests | the memory driver of each port |
| `@academorix/peripherals/testing` | tests | `portContractCases`, the shared port test |

`packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs` (in this package's `lint`, `pnpm academorix check peripherals-imports` and CI)
refuses any other import: no screen or service imports a driver, an encoder, a native device module or a Stripe
Terminal SDK, and nothing imports `@stackra/peripherals`, `@stackra/platform` or `@stackra/native-*`. The driver homes
are listed in that script: this package, `apps/desktop/src/peripherals/` (wave h2), `apps/academorix/console/src/styles/peripherals/`
(wave h3: the web console's keystroke scanner and tab leader election, reached through its `index.ts` only), and the
mobile home `apps/academorix/mobile/peripherals/` with the copied Expo modules `apps/academorix/mobile/modules/receipt-printer` and
`apps/academorix/mobile/modules/cash-drawer` (wave h4: Epson, Star, Sunmi and PAX printers, Sunmi and PAX drawers; see its
`README.md`). An Expo module needs no import, so the check also refuses the desk module names outside a driver home
(`native-lookup`).

## The ports

| Port | Calls | Refuses with |
| --- | --- | --- |
| `ReceiptPrinter` | `probe`, `print(receipt)`, `kickDrawer(pin)` (drivers only: the port `createPeripherals` hands out refuses it) | `print` |
| `LabelPrinter` | `probe`, `print(label)` (ZPL or raster) | `print` |
| `CashDrawer` | `probe`, `open` | `print` (it opens through a printer) |
| `BarcodeScanner` | `probe`, `onScan(listener)` | `scanner` |
| `CardTerminal` | `pair`, `status`, `unpair` (no payment, no card data) | `card_terminal` |
| `CardPayment` | `supportsTapToPay`, `connectTapToPay`, `collect({ orderId, amount })`, `cancel` (wave h5: built under the card terminal's switches; answers payment id, amount and outcome only) | `card_terminal` |
| `CustomerDisplay` | `probe`, `show(view)`, `clear` | `window` |

Every call resolves a `CapabilityResult`: `{ ok: true, data }` or `{ ok: false, error: { code, capability } }` with
`code` `unavailable` or `permission_denied`. A missing, unplugged or switched-off device is a refusal, never a throw.

## The factory

```ts
const peripherals = createPeripherals({
  platform: "desktop", // "native" | "web" | "memory"
  devices: deviceConfigsSchema.parse(savedSettings), // this desk's settings; parse({}) = everything off
  academySwitches, // the academy's Ops switch per device, from the server
  provider: desktopPeripheralsProvider, // wave h2; null until a platform has one
});
```

A device's port is real only when the academy's switch is `true`, the desk's own switch is on, and the driver runs on
this platform (`DRIVER_PLATFORMS`); otherwise it refuses every call and `peripherals.status[device]` says why. Memory
drivers run only on the memory platform; the web gets the keystroke scanner (`apps/academorix/console/src/styles/peripherals`, wave h3)
and nothing else; a provider without a
driver for a device leaves it refusing (`no_driver`): file the gap as an STA issue in Stackra, not a one-off here.

## Printing Arabic

`escposReceipt` prints printable ASCII only (everything else becomes `?`, so no text can carry a printer command).
When `isEscposText(lines)` is false, the screen draws the receipt as a 1-bit image (the renderer shapes Arabic) and
passes it as `receipt.raster`; `escposReceiptJob` prints it with `GS v 0` in bands of at most 255 rows. Labels in
Arabic use `zplRaster` (`^GFA`) or a raster label.

## Money and card data

The customer display takes `MinorMoney` (`amountMinor` + `currency`, the shape of `Money` in `@academorix/domain`) and
formats it with `formatMoney` on the display. Receipt lines arrive formatted by the caller. The card terminal port only
pairs and reports. `CardPayment.collect` (wave h5) names the order and the amount the desk shows; the driver asks our
server for the payment (its client secret goes to Stripe Terminal's SDK only), refuses to touch a card when the
server's amount differs (`amount_changed`), and answers our payment id, the amount and the outcome: every card detail
stays inside Stripe Terminal, and no secret crosses the port. `receiptSchema` and
`customerDisplayViewSchema` refuse text that holds a full card number.

## Threat model (wave h1)

| Threat | Mitigation here |
| --- | --- |
| A page or caller sends printer commands through text (open the drawer, cut, reset) | text encoders print printable ASCII only; schemas refuse control characters; ZPL must be one label (`^XA` first, `^XZ` last and nowhere else) of allow-listed label commands, matched without regard to case: no `~`, no prefix change (`^CC`, `^CD`, `^CT`), no setup, save, storage or network command |
| Card data reaches our code, a printer or a display | no port carries card data; strict schemas refuse unknown keys; full card numbers are refused in receipt and display text; a pairing answers only id, provider and state (shared port test) |
| The cash drawer opens, or a device runs, without the academy's consent | every device off by default; the academy's Ops switch and the desk's switch must both be on; no memory driver outside the memory platform; the receipt printer `createPeripherals` hands out never pulses the drawer, so it opens only through `cashDrawer` (shared port test `desk` case) |
| Oversized input exhausts main or the printer | bounded schemas (Stackra's limits: 64-character ids, 1000 × 256 lines, 999 copies, 64 KiB ZPL, 1 MiB rasters; 512-character scans) |
| A configured address makes main write to a file | device paths name a printer device only (`lp`, `usblp`, `usb/lp`, `ttyUSB`, `ttyACM`, `ttyS`, `rfcomm`, macOS `cu.` / `tty.`), never another file under `/dev`; or a Windows printer share `\\<host>\<printer>` whose host starts and ends with a letter or digit, never the device namespace (`\\.\PhysicalDrive0`, `\\.\CON`, `\\?\…`) or a DOS device name (`CON`, `NUL`, `COM1`, `LPT1`) |
| A Stackra dependency pulls `@stackra/platform` into Electron main | copied, not depended on; the import check refuses `@stackra/peripherals`, `@stackra/platform`, `@stackra/native-*` |
| A screen talks to a driver or a native module directly | the import check: ports only outside the driver homes |
| Secrets in files | none: configs hold device-local settings only; Stripe tokens come from our server in wave h5 |

The IPC sender and window checks belong to the desktop Bridge (wave h2); a pickup code stays single-use on the server.

## Verify

```bash
pnpm --filter @academorix/peripherals typecheck
pnpm --filter @academorix/peripherals test
pnpm --filter @academorix/peripherals lint
```
