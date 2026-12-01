# @academorix/peripherals

## 0.1.0

- New package (ACA-2792, desk hardware wave h1): the six desk ports (`ReceiptPrinter`, `LabelPrinter`, `CashDrawer`,
  `BarcodeScanner`, `CardTerminal`, `CustomerDisplay`) and the `CapabilityResult` refusal, copied from Stackra's
  peripherals core at `a652bc60` (see NOTICE) with drivers as `implements Port` and zod device configs instead of
  `extends Driver(Port)`.
- ESC/POS receipt, raster (`GS v 0`, banded) and drawer-kick encoders; the ZPL raster encoder; GS1 element string and
  in-store barcode parsing with the GS1 check digit.
- Memory and switched-off drivers for every port; the shared port test (`./testing`).
- `createPeripherals`: every device off unless the academy's Ops switch and the desk's switch are both on; memory
  drivers only on the memory platform; nothing but the keystroke scanner on the web.
- Input schemas with Stackra's bridge limits, a card-number and control-character guard, and a ZPL command guard.
- Fix round (ACA-2792 verify D1 to D3): the receipt printer `createPeripherals` hands out never pulses the drawer
  (`DrawerlessReceiptPrinterDriver`), so the drawer opens only through `cashDrawer`; the shared port test gains a `desk`
  case. ZPL labels are checked against an allow-list of label commands (`isZplLabel`, `ZPL_LABEL_COMMANDS`), without
  regard to case, with `^XZ` only at the end. Printer device paths name a printer device only.
- Fix round 2 (ACA-2792 verify D3b): a Windows printer share's host starts and ends with a letter or digit and its
  printer name starts with one and is never a DOS device name, so an address can't name the Windows device namespace
  (`\\.\PhysicalDrive0`, `\\.\CON`) or `CON`, `NUL`, `COM1`, `LPT1` on a share.
- Wave h3: the web console's desk hardware home (`apps/academorix/console/src/styles/peripherals`: the keystroke scanner and the tab
  leader election) joins the driver homes of the import check, reached through its `index.ts` only.
- Wave h4: the mobile desk hardware home (`apps/academorix/mobile/peripherals`, reached through its `index.ts` only) and the copied
  Expo modules (`apps/academorix/mobile/modules/receipt-printer`, `apps/academorix/mobile/modules/cash-drawer`) build the native side of
  `createPeripherals`; the import check gains a `native-lookup` rule that refuses the desk Expo module names
  (`DeskReceiptPrinter`, `DeskCashDrawer`, `DeskCardTerminal`, `DeskCustomerDisplay`) outside a driver home.
- Wave h5: the `CardPayment` port (`supportsTapToPay`, `connectTapToPay`, `collect`, `cancel`) with its memory and
  switched-off drivers and the shared port test's card payment cases; `createPeripherals` builds it under the card
  terminal's switches, config and platform (`provider.cardPayment`). A collect names the order and the amount shown
  and answers only the payment id, the amount and the outcome; no card field and no secret cross the port.
