# @academorix/desktop

## Unreleased

- Desk hardware (ACA-2792, plan R2): the keyboard-wedge scanner, the ESC/POS receipt printer, the cash drawer on it
  and the ZPL label printer in Electron main (copied from Stackra, NOTICE), behind the `peripherals.*` bridges and
  the `peripherals.scan` event, registered beside `start()` with the sender and window checks; each device off until
  the academy's Ops switch and the desk's setting are both on.
- Desk hardware fix (ACA-2792 h2 verify D1): a printer address is only on this desk's own network (`localhost` or a
  loopback, RFC 1918, link-local or unique local address, never a host name), checked when saved, when a driver is
  built and before every connection or open, so the page can't make main send its text to the internet or Windows
  sign in to a remote share; `/dev` paths off Windows, shares on Windows only.
- Menus from modules (ACA-2856): the window menu's File "new" part, Go, the menu bar and the Dock menu are built from
  the commands the console's modules declare (`menu.set_commands`, checked and capped in main; a click answers
  `menu:command` with the id only). The shell keeps its core items.

## 0.0.1

- The Electron shell around the console build: hardening (ADR 0251), app://console, the local Bridge kind with
  `bridge:gen` and its `--check` contract test, the session token in the OS keychain, the sign-out rule, and the
  launcher from anywhere (ACA-1201) on the console's K1 palette (ACA-703). Unsigned until ACA-761.
