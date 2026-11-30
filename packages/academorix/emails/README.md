# @academorix/emails

React Email templates for the notification center, styled with the Academorix brand tokens
(converted to hex in `src/core/tokens.ts` — email clients don't support `oklch()`; a test fails
when they drift from `@academorix/brand/tokens.css`).

Every email Academorix sends is one of these templates — one frame, one set of body parts,
English and Arabic (RTL) copy in each. The full inventory (who sends what, languages, flows,
open items) is `assets/docs/standards/EMAILS.md`; it also has the "how to add an email" steps.

| Template           | Frame      | Used for                                                 | Mandatory |
| ------------------ | ---------- | -------------------------------------------------------- | --------- |
| `verify-email`     | Academorix | confirm the address after sign-up                        | yes       |
| `magic-link`       | Academorix | one-time sign-in link                                    | yes       |
| `account-exists`   | Academorix | sign-up with an address that already has an account      | yes       |
| `reset-password`   | Academorix | "Forgot password?" link                                  | yes       |
| `new-sign-in`      | Academorix | security alert: a new browser / device                   | yes       |
| `sign-in-attempts` | Academorix | security alert: repeated wrong passwords paused password sign-in | yes |
| `factor-changed`   | Academorix | security alert: a 2FA factor or passkey was added or removed | yes     |
| `trial-reminder`   | Academorix | the academy's trial is ending                            | yes       |
| `staff-invite`     | academy    | invite a coach / head coach / front desk                 | yes       |
| `announcement`     | academy    | console "Send announcement", fallback for other kinds    | no        |
| `session-change`   | academy    | session moved / cancelled                                | no        |
| `payment-due`      | academy    | invoice reminder                                         | no        |
| `payment-failed`   | academy    | failed card payment (dunning)                            | **yes**   |
| `payment-receipt`  | academy    | payment received, refund decided, wallet credit          | no        |
| `document-request` | academy    | document expiring / returned, form to sign               | no        |
| `pickup-notice`    | academy    | safeguarding pickup record                               | **yes**   |
| `incident-report`  | academy    | incident awaiting sign-off (no child name, no detail)    | **yes**   |
| `digest`           | academy    | daily digest built by `batchDigests()`                   | no        |
| `report-digest`    | academy    | scheduled report                                         | no        |
| `lead-message`     | academy    | CRM message to a lead                                    | yes       |

**Frame (owner, 26 Nov 2026; `assets/docs/standards/EMAILS.md` "The design"):** one surface. On a phone it runs
edge to edge (the inline default); from 600 px it is one centred card on the paper page
(`components/frame.ts`). A compact header holds the sender's mark and name in one row with the
slanted bars at the end edge, then the message, then a footer under a hairline. Academy mail
carries the academy's crest (`academy.logoUrl`) and name and ends "Sent for <academy> by
ACADEMORIX"; Academorix's own mail (`academy: null`) carries the app icon
(`https://academorix.com/apple-touch-icon.png`, `ACADEMORIX_ICON` in `components/layout.tsx`)
and "Academorix", and the legal line in the footer. With no crest the header shows the name
alone; the kit's labelled crest slot is never sent.

Mandatory templates replace "Manage notifications" with the reason they can't be turned off.
Props are pre-formatted strings (money via `formatMoney`, times in the recipient's zone). Pass
`locale: "ar"` for Arabic, right-to-left; `emailLocale(tag)` maps any language tag to `en` / `ar`.

```bash
pnpm --filter @academorix/emails preview   # React Email preview server on :3300
pnpm --filter @academorix/emails test      # every template in EN + AR, escaping, token drift
```

```ts
import { renderEmail } from "@academorix/emails";
const { subject, html, text } = await renderEmail("payment-failed", { ...props, locale: "ar" });
```

## Sending

`services/platform/notifications/src/modules/notifications/services/channels.service.ts` `sendEmail()` (Resend). The API key is an **application
secret named `ResendApiKey`**, declared with `secret("ResendApiKey")` in the service; a human sets
the value per environment. It is never written into this package, a test, or a fixture.
