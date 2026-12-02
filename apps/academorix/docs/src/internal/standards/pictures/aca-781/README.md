# One form across the four surfaces (C20)

- Issue: ACA-781 (backlog rows C20, CN-5, K2(b)). Earlier split: ACA-514 (Canceled).
- Date: 2026-12-02. Captured on box 2 with the shared browser runner (`browser-job`), Chromium, against the
  deployed staging hosts, page loads only (GET). Nothing was typed into or sent from a form.
- Why: the 1 px field edge (ui.md "One field look", C4) and the key ledge on the one main action (C1) had
  never been looked at in a browser. These pictures are that first look.
- The form: the landing's "Book a demo" form (`/demo`, Arabic `/ar/demo`), the same kind of form an academy
  site, the phone app and the console show: labelled fields, selects, a text area, two checkboxes and one
  main action.

## What the pictures show

| Picture | Surface | Language | Theme | Width |
| --- | --- | --- | --- | --- |
| `landing-demo-form-en-light.png` | Landing | English | Light | 1440 |
| `landing-demo-form-en-dark.png` | Landing | English | Dark | 1440 |
| `landing-demo-form-ar-light.png` | Landing | Arabic (right to left) | Light | 1440 |
| `landing-demo-form-ar-dark.png` | Landing | Arabic (right to left) | Dark | 1440 |
| `landing-demo-form-en-light-390.png` | Landing | English | Light | 390 (phone width) |

Each picture is the form card cropped from a full-page capture, at 1x, never scaled.

Seen in a browser, in both themes and both directions:

- The 1 px edge is there on the text fields and the closed selects (Full name, Work email, Phone, Academy
  name, Your role, Academy size, Country, Best time): one even edge, 4 px corners, white well on Paper,
  lifted well on Night.
- The key ledge is there on "Book my demo" (Arabic "احجز عرضي التوضيحي"): lime face, ink keyline, a 3 px
  bottom ledge, and it is the only lime action in the form. In Arabic the key sits at the start (right) as it
  should.
- Not the same look: the multi-select "Sports you run" and the text area "Anything we should know?" take a
  grey fill instead of the white well, in both themes and both languages. The one field look says every field
  of every kind has the same fill, so this is a gap (see Findings).

## What is missing, and why

| Wanted | State on 2026-12-02 | Who can take it |
| --- | --- | --- |
| Before pictures (the forms as they were before the C look) | Not possible: the C look (C1 to C10) is already live on every surface, so no deployed host shows the old look. A before set needs a build from a commit before the C look, served locally. | A Mac or browser lane with a local build |
| Academy site form | Staging academy hosts (`falcons-sites-staging`, `al-noor-fc-sites-staging`, `elite-sites-staging`) answer 503 "taking a short break"; the staging API answers 503. | Re-run once staging is back |
| Console form (sign-in email step) | `staging.console.academorix.com` answers 503 "taking a short break". A console bundle on another host renders only the offline shell ("Can't reach Academorix right now") with no sign-in form. | Re-run once staging is back |
| Phone app form | Box 2 has no simulator. | A Mac lane with the iOS simulator |

To finish the set: capture the console sign-in email step, an academy site's trial or contact form and the
phone app's sign-in in light and dark, English and Arabic, crop each to the form card the same way, and add a
row per picture above. Before pictures stay optional: the point of the issue (seeing the edge and the ledge in
a browser) is met for the landing.

## Findings

- The multi-select and the text area on the landing demo form use a grey fill, not the field well (ui.md
  "One field look", C4).
- On the landing at 1440, the cookie banner's "Accept all" also shows a ledge while "Book my demo" is in view,
  so two keys can be on screen at once (C1: one key per view). The banner's code gives both buttons the
  secondary variant, so the ledge likely comes from a shared rule.
- The landing ignores the browser's colour scheme: with `prefers-color-scheme: dark` it still renders Light
  until the footer switch is set. Intended or not, a dark-mode visitor first sees Light.
- The cookie banners on the landing and the console use an em dash ("never children's details"), which the
  voice rules forbid.
- The privacy line under the form still says details are stored "on Google Cloud in Doha, Qatar"; the owner
  moved hosting to AWS on 1 Dec 2026.
- A signed-out visitor on the console's offline shell sees "No access: your role can't see this page" instead
  of a sign-in step.
