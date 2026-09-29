# @academorix/emails

React Email templates for the notification center, styled with the Academorix brand tokens
(converted to hex in `src/tokens.ts` — email clients don't support `oklch()`; a test fails
when they drift from `@academorix/brand/tokens.css`).

| Template         | Used for                               | Mandatory |
| ---------------- | -------------------------------------- | --------- |
| `announcement`   | console "Send announcement"            | no        |
| `session-change` | session moved / cancelled              | no        |
| `payment-due`    | invoice reminder                       | no        |
| `payment-failed` | failed card payment (dunning)          | **yes**   |
| `pickup-notice`  | safeguarding pickup record             | **yes**   |
| `digest`         | daily digest built by `batchDigests()` | no        |

**Frame (brand kit, 2026-09-29):** every template uses the kit's family-email frame
(`email/<lang>/{fee-invoice,receipt,schedule-change,attendance}.html`) — paper page, night
header band with a volt rule carrying the academy's crest (`academy.logoUrl`) and name, a white
sheet with a keyline, a ruled facts table, the volt button with the graphite keyline, and a
footer on the paper ground ending "Powered by" + the Academorix wordmark PNG. The wordmark PNGs
are served by the marketing site from `apps/web/public/brand/email/`
(`BRAND_EMAIL_ASSETS` in `components/layout.tsx`); they appear once that site is deployed.
With no crest the band shows the name alone — the kit's labelled crest slot is never sent.

Mandatory templates replace "Manage notifications" with the reason they can't be turned off.
Props are pre-formatted strings (money via `formatMoney`, times in the recipient's zone). Pass
`locale: "ar"` for right-to-left.

```bash
pnpm --filter @academorix/emails preview   # React Email preview server on :3300
pnpm --filter @academorix/emails test      # renders every template + token drift check
```

```ts
import { renderEmail } from "@academorix/emails";
const { subject, html, text } = await renderEmail("payment-failed", props);
```

## Sending (not wired yet)

Resend is wired in the notification service later. The API key is an **application secret
named `ResendApiKey`**, declared with `secret("ResendApiKey")` in the service; a human sets the
value per environment. It is never written into this package, a test, or a fixture.
