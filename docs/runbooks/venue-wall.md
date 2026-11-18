# Venue wall runbook (`/venue/wall`)

The wall shows the venue alone on a big screen in a lobby or an office. It is unattended: nobody is at the
device to look after it, and the page is signed in.

## The device holds a limited account

Run the wall on a **limited staff account that can only view facilities** (the `facilities.view` permission and
nothing else), on a device that is held for the purpose. **Never run it in an owner's or an administrator's
session.**

The wall has no Back link and Escape does nothing, but the browser's own address bar, back button and shortcuts
still lead into the console, and for an owner that means medical cards, safeguarding and payments. A limited
account makes that harmless: those pages answer with "no access".

- Create the account for the wall alone (one account per wall), with the role that holds `facilities.view` only.
- Sign in once on the device, open `/venue/wall` (add `?venue=<id>` to pin one venue) and leave it open.
- Lock the browser to that page (kiosk or guided-access mode) where the device allows it.
- When the device is retired, sign the account out and remove it.

The wall shows names of spaces, a status word and counts only: never what is on and never a person.
