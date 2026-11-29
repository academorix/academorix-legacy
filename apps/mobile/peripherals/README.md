# Desk hardware on phones and tablets (ACA-2792 wave h4)

The receipt printer and the cash drawer of the academy desk, from the mobile app, behind the ports of
`@academorix/peripherals` (wave h1). This folder is the mobile **driver home**; the two Expo modules beside it are
`modules/receipt-printer` (`DeskReceiptPrinter`) and `modules/cash-drawer` (`DeskCashDrawer`), copied from Stackra's
`native-receipt-printer` and `native-cash-drawer` at `a652bc60` (MIT, see each `NOTICE`) and ported to Expo 58.

**Not certified.** No device has run any of this. The vendor status codes come from the vendors' public documents,
and the Swift and Kotlin have never been compiled here (the first compile is the owner's EAS dev build below).
Stackra's STA-739 certification certifies nothing for Academorix.

## What a screen uses

```ts
const peripherals = useDeskPeripherals(); // lib/use-desk-peripherals.ts
const printed = await peripherals.receiptPrinter.print({ orderId, lines, raster }); // raster for Arabic
if (!printed.ok) toast.warning(t(`peripherals.refusal.${printed.error.code}`));
const opened = await peripherals.cashDrawer.open(); // the only way to the drawer
```

Only `@/peripherals` (this folder's `index.ts`) is imported from outside. The import check
(`tools/scripts/check-peripherals-imports.mjs`) refuses an import of a driver or module file from anywhere else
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
| Card terminal | none yet (`no_driver`) | wave h5 (Stripe Terminal) |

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
   `peripherals.barcodeScanner`; no flag yet for the card terminal or the customer display);
2. this device's own setting, `deviceConfigsSchema` JSON under `MOBILE_DESK_DEVICES_KEY` in AsyncStorage (anything
   that fails the schema is every device off).

While either is off the port refuses every call and no desk module is called (tested).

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
| A production build links vendor SDKs by accident | the config plugins run only when `ACADEMORIX_DESK_*_VENDORS` lists vendors (the `development-printer` profile) |

## EAS dev build for a real printer (prepared, not run)

The `development-printer` profile in `eas.json` links the Star (TCP) and Sunmi (built-in printer and drawer) SDKs from
Maven Central at pinned versions (`com.starmicronics:stario10:1.8.0`, `com.sunmi:printerlibrary:1.0.23`). Agents do
not run EAS builds; the owner or the CTO runs:

```bash
cd apps/mobile && eas build --platform android --profile development-printer
```

On iOS the profile links nothing until Star's `StarIO10.xcframework` (or Epson's `libepos2.xcframework`) is placed in
the build and named by `ACADEMORIX_DESK_STAR_IOS_FRAMEWORK` / `ACADEMORIX_DESK_EPSON_IOS_FRAMEWORK`.

## Owner steps (never done by agents)

- Accept Epson's ePOS SDK terms on Epson's portal, and give the Android repository and coordinate
  (`ACADEMORIX_DESK_EPSON_ANDROID_REPOSITORY`, `_COORDINATE`) and the iOS framework path.
- Accept PAX's NeptuneLite SDK terms on the PAX portal, and give `ACADEMORIX_DESK_PAX_ANDROID_REPOSITORY`, `_COORDINATE`.
- Review the Star and Sunmi SDK licences (public Maven Central artefacts) before a store build links them.
- Buy or lend the test devices: a Star TCP printer (TSP143IV class), a Sunmi terminal with a printer and drawer port
  (T2 / V2 class), and the Epson and PAX devices once their SDKs are in.
- Run the `development-printer` build, then turn one academy's switches on and test on the devices.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Receipt lines and rasters (may name a payer, an athlete, an amount) | passed through to the vendor SDK | never logged, stored or sent to a server by this home |
| Printer addresses, paper width, drawer pin | AsyncStorage `MOBILE_DESK_DEVICES_KEY` | device-local network settings; no personal data, no secret |
| Card data | never here | wave h5 keeps it inside Stripe Terminal |

## Verify

```bash
pnpm --filter @academorix/mobile typecheck
pnpm --filter @academorix/mobile exec vitest run peripherals modules
node --test tools/scripts/check-peripherals-imports.test.mjs && node tools/scripts/check-peripherals-imports.mjs
```
