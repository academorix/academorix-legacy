# Desk hardware on phones and tablets (ACA-2792 waves h4 and h5)

The receipt printer and the cash drawer of the academy desk, from the mobile app, behind the ports of
`@academorix/peripherals` (wave h1). This folder is the mobile **driver home**; the two Expo modules beside it are
`modules/receipt-printer` (`DeskReceiptPrinter`) and `modules/cash-drawer` (`DeskCashDrawer`), copied from Stackra's
`native-receipt-printer` and `native-cash-drawer` at `a652bc60` (MIT, see each `NOTICE`) and ported to Expo 58.

**Not certified.** No device has run any of this. The vendor status codes come from the vendors' public documents,
and the Swift and Kotlin have never been compiled here (the first compile is the owner's EAS dev build below).
Stackra's STA-739 certification certifies nothing for Academorix.

## What a screen uses

```ts
const peripherals = useDeskPeripherals(); // src/hooks/use-desk-peripherals.ts
const printed = await peripherals.receiptPrinter.print({ orderId, lines, raster }); // raster for Arabic
if (!printed.ok) toast.warning(t(`peripherals.refusal.${printed.error.code}`));
const opened = await peripherals.cashDrawer.open(); // the only way to the drawer
```

Only `@/peripherals` (this folder's `index.ts`) is imported from outside. The import check
(`packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs`) refuses an import of a driver or module file from anywhere else
(`driver-home`) and refuses the desk module names (`requireOptionalNativeModule("DeskReceiptPrinter")`,
`NativeModules.DeskCashDrawer`, `expo.modules.…`) outside a driver home (`native-lookup`).

| File | What it does |
| --- | --- |
| `index.ts` | `createDeskPeripherals`, `academySwitchesOf`, `packRaster`, `MOBILE_DESK_DEVICES_KEY` |
| `functions/create-mobile-peripherals.function.ts` | `createPeripherals` on the `native` platform with this provider |
| `functions/native-peripherals-provider.function.ts` | the receipt printer and the Sunmi / PAX drawer drivers |
| `functions/load-native-modules.function.ts` | the one lookup of the desk modules (`requireOptionalNativeModule`) |
| `functions/pack-raster.function.ts` | RGBA pixels to the h1 1-bit raster (an Arabic receipt) |

## Devices

| Device | Drivers on phones | Notes |
| --- | --- | --- |
| Receipt printer | `epson`, `star` (TCP to a private IP only), `sunmi`, `pax` (the terminal's own printer) | `VendorReceiptPrinterDriver implements ReceiptPrinter`, zod config `receiptPrinterConfigSchema` |
| Cash drawer | `printer_kick` (the drawer on the receipt printer's connector, pin 2 or 5), `sunmi`, `pax` (the terminal's drawer port) | `VendorCashDrawerDriver implements CashDrawer`, zod config `cashDrawerConfigSchema`; iOS has no drawer port |
| QR / barcode scanner | none here | the camera scanner (`components/safety/qr-scanner.tsx`, expo-camera) stays as it is |
| Label printer | none (`no_driver`) | Stackra has no phone label printer |
| Customer display | none yet (`no_driver`) | Stackra's `native-customer-display` (class N) is copied after h4 |
| Card terminal | `stripe_terminal` (a Stripe Bluetooth reader, Stripe Reader M2 / BBPOS WisePad 3, by serial; or this phone, terminal id `tap_to_pay`) | wave h5: `StripeTerminalCardTerminalDriver implements CardTerminal`, `StripeTerminalCardPaymentDriver implements CardPayment` over `modules/card-terminal` (`DeskCardTerminal`), zod config `cardTerminalConfigSchema`; our server (`DeskTerminalServer`) and the phone's prompts (`devicePermissions`) injected; off for every academy we serve today (below) |

## Printing Arabic

Text receipts print printable ASCII only (anything else becomes `?`), the rule of the h1 `escposReceipt`, so no line
carries a command and no receipt depends on a vendor font's Arabic shaping. When `isEscposText(lines)` is false the
screen draws the receipt at the paper's width (384 or 576 dots), reads the pixels back (Skia `makeImageFromView` then
`readPixels`) and passes `packRaster(rgba, width, height)` as `receipt.raster`. The driver checks it with
`receiptSchema` and against the paper width, then sends the packed rows (base64) to `printRaster`; the native half
checks the size again and prints it through the vendor SDK's image call (Epson `addImage`, Star `actionPrintImage`,
Sunmi `printBitmap`, PAX `printBitmap`). The modules have no raw-command call.

## Switches

Every device is off by default, twice:

1. the academy's **Ops switch** per device, a capability flag off in every environment until a Platform Operator turns
   it on for one academy (`peripherals.receiptPrinter`, `peripherals.cashDrawer`, `peripherals.labelPrinter`,
   `peripherals.barcodeScanner`, `peripherals.cardTerminal`; no flag yet for the customer display);
2. this device's own setting, `deviceConfigsSchema` JSON under `MOBILE_DESK_DEVICES_KEY` in AsyncStorage (anything
   that fails the schema is every device off).

While either is off the port refuses every call and no desk module is called (tested).

The card terminal has a third gate on the server: commerce answers a connection token, the reader location and a
card-present payment only while Stripe offers Terminal in the academy's Stripe account country
(`stripeTerminalAvailability`, checked against Stripe's documents on 29 Nov 2026). Neither the UAE nor Qatar is
offered, so it stays off for every academy we serve, whatever the switches say; the desk's "Take payment" shows Tap to
Pay only when `useTerminalStatus()` answers `ready`. This phone's own setting is turned on by the Tap to Pay set-up
("Set up Tap to Pay on this phone", `saveDeskDevice`), shared across screens by `src/functions/desk-devices.function.ts`.

## Threat model (HIGH)

| Threat | Mitigation |
| --- | --- |
| A screen or any app code drives a printer or drawer directly | drivers only behind the native side of the factory; the import check's `driver-home` and `native-lookup` rules |
| The drawer opens without the academy's consent | the academy's Ops switch and the device's setting both on; the receipt printer the factory hands out never pulses the drawer; `printer_kick` needs its printer on (`needs_receipt_printer`) |
| Text carries printer commands (open the drawer, cut, reset) | `receiptSchema` refuses control characters; lines print as printable ASCII; the native modules take text and checked images only, never raw bytes |
| A stored address reaches a host off the desk's network | Epson and Star accept `tcp://<private IP>` only (RFC 1918, loopback, link-local, IPv6 ULA / link-local); host names are never resolved; device paths and shares are refused |
| Oversized input exhausts the app or the printer | h1 limits (1000 × 256 lines, 1 MiB raster, 2048 dots); the raster no wider than the paper; the native half re-checks the size |
| Card data reaches our code | no port carries card data; receipts with a full card number are refused; the card terminal is wave h5 inside Stripe Terminal only |
| A vendor SDK or build value carries a secret | none: SDKs are public artefacts or vendor downloads; plugin options are paths and coordinates |
| A production build links vendor SDKs by accident | the config plugins run only when `ACADEMORIX_DESK_*_VENDORS` lists vendors (the `development-printer` profile) or `ACADEMORIX_DESK_CARD_TERMINAL=1` (the `development-card-terminal` profile); otherwise the card terminal module compiles its off half (every call `module_unavailable`, no Stripe SDK) |
| Card data reaches our code (wave h5) | the card is read and confirmed inside Stripe Terminal's SDK; the module returns an intent's id and status only; the `CardPayment` port answers payment id, amount and outcome only (shared port test); the intent's client secret goes from our server to the SDK inside the driver and never crosses a port, a log or storage |
| The app holds a Stripe key, account or location (wave h5) | none: connection tokens are minted by commerce on the academy's own account for each SDK ask (a fresh idempotent write, cache time zero), the location is the server's current answer; `no-secret-key.test.ts` refuses key and account shapes in the module |
| A payment for another academy, or a forged amount (wave h5) | the server reads the tenant from the session and the amount due under the invoice lock; the driver refuses to touch a card when the server's amount differs from the one the desk shows (`amount_changed`) |
| The terminal works where Stripe does not offer it, or before the academy agrees (wave h5) | three gates: the academy's Ops switch, Stripe's country availability (server side), this phone's own setting |

## EAS dev build for a real printer (prepared, not run)

The `development-printer` profile in `eas.json` links the Star (TCP) and Sunmi (built-in printer and drawer) SDKs from
Maven Central at pinned versions (`com.starmicronics:stario10:1.8.0`, `com.sunmi:printerlibrary:1.0.23`). Agents do
not run EAS builds; the owner or the CTO runs:

```bash
cd apps/academorix/mobile && eas build --platform android --profile development-printer
```

On iOS the profile links nothing until Star's `StarIO10.xcframework` (or Epson's `libepos2.xcframework`) is placed in
the build and named by `ACADEMORIX_DESK_STAR_IOS_FRAMEWORK` / `ACADEMORIX_DESK_EPSON_IOS_FRAMEWORK`.

## EAS dev build for the card terminal (prepared, not run)

The `development-card-terminal` profile sets `ACADEMORIX_DESK_CARD_TERMINAL=1` (links Stripe Terminal: iOS pod
`StripeTerminal` 4.7.1, Android `com.stripe:stripeterminal` and `stripeterminal-taptopay` 4.7.1) and
`ACADEMORIX_TAP_TO_PAY=1` (writes the Tap to Pay on iPhone entitlement, which works only once Apple grants it). Agents
do not run EAS builds; the owner or the CTO runs:

```bash
cd apps/academorix/mobile && eas build --platform android --profile development-card-terminal
cd apps/academorix/mobile && eas build --platform ios --profile development-card-terminal
```

## Owner steps (never done by agents)

- Accept Epson's ePOS SDK terms on Epson's portal, and give the Android repository and coordinate
  (`ACADEMORIX_DESK_EPSON_ANDROID_REPOSITORY`, `_COORDINATE`) and the iOS framework path.
- Accept PAX's NeptuneLite SDK terms on the PAX portal, and give `ACADEMORIX_DESK_PAX_ANDROID_REPOSITORY`, `_COORDINATE`.
- Review the Star and Sunmi SDK licences (public Maven Central artefacts) before a store build links them.
- Buy or lend the test devices: a Star TCP printer (TSP143IV class), a Sunmi terminal with a printer and drawer port
  (T2 / V2 class), and the Epson and PAX devices once their SDKs are in.
- Run the `development-printer` build, then turn one academy's switches on and test on the devices.
- Card terminal (wave h5): request Apple's Tap to Pay on iPhone entitlement (development, then distribution; ACA-479)
  for the app's bundle, and accept Apple's Tap to Pay terms as the academy's Stripe account admin on the first set-up;
  accept Stripe Terminal's terms for the SDKs; get test devices (an iPhone XS or later on current iOS, an NFC Android
  phone on Android 13+, and a Stripe Reader M2 / BBPOS WisePad 3 where Stripe sells them); only a test academy whose
  Stripe account is in a country Stripe lists (never a UAE or Qatar academy until Stripe lists them) can try it;
  run the `development-card-terminal` build. Not certified (STA-739 certifies nothing here).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Receipt lines and rasters (may name a payer, an athlete, an amount) | passed through to the vendor SDK | never logged, stored or sent to a server by this home |
| Printer addresses, paper width, drawer pin | AsyncStorage `MOBILE_DESK_DEVICES_KEY` | device-local network settings; no personal data, no secret |
| Card data | never here | wave h5 keeps it inside Stripe Terminal's SDK; the module returns an intent id and status only |
| Stripe Terminal connection token, an intent's client secret | memory of the call that uses it, then dropped | from commerce to the SDK only; never stored, logged or shown |
| Card terminal setting (`enabled`, `driver`), reader serial numbers | AsyncStorage `MOBILE_DESK_DEVICES_KEY`; the paired serial in memory | device ids, not personal data; no secret |
| Location (iOS and Android location permission) | Stripe Terminal's SDK | used by Stripe to confirm where a card payment happens; never read or stored by the app |

## Verify

```bash
pnpm --filter @academorix/mobile typecheck
pnpm --filter @academorix/mobile exec vitest run peripherals modules
node --test packages/academorix/cli/__tests__/gen/check-peripherals-imports.test.mjs && node packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs
```
