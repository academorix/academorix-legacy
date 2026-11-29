# @academorix/desktop

## Unreleased

- Desk hardware (ACA-2792, plan R2): the keyboard-wedge scanner, the ESC/POS receipt printer, the cash drawer on it
  and the ZPL label printer in Electron main (copied from Stackra, NOTICE), behind the `peripherals.*` bridges and
  the `peripherals.scan` event, registered beside `start()` with the sender and window checks; each device off until
  the academy's Ops switch and the desk's setting are both on.

## 0.0.1

- The Electron shell around the console build: hardening (ADR 0251), app://console, the local Bridge kind with
  `bridge:gen` and its `--check` contract test, the session token in the OS keychain, the sign-out rule, and the
  launcher from anywhere (ACA-1201) on the console's K1 palette (ACA-703). Unsigned until ACA-761.
