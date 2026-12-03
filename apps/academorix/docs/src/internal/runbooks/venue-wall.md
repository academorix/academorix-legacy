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

## On the desktop app

The desktop app (Electron) runs the wall in a window of its own, so a desk computer can drive the big screen beside
it (ACA-1236, `apps/desktop/README.md` "The venue wall").

- Window → **Open the venue wall**. It fills the screen that is not the main one, kiosk and full screen, and keeps
  the display awake. A link to `/venue/wall?venue=<id>` pins one venue.
- The wall has its own sign-in, apart from the desk's: sign the wall's limited account in there once. The person
  at the desk stays signed in to the console with their own account, and the wall never sees that session.
- The wall loads the console's own web host only: no address bar, no back button, no other site, no new window.
  Any console page but the wall and the sign-in sends it back to the wall.
- Close it with ⌘⇧W (Mac) or Ctrl+Shift+W (Windows, Linux). Escape does nothing.
- Retiring the device: Window → **Sign the venue wall out on this computer** clears the wall's sign-in on that
  computer; then sign the account out of its sessions and remove it, as above.
