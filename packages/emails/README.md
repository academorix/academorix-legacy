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
