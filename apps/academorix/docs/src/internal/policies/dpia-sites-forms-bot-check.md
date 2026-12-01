# DPIA note: the bot check on academy website forms (SITE-T35, ACA-1059)

Status: **decided by the CTO under the owner's "apply all recommendations" (26 Nov 2026).** The
first-party check is the default everywhere. Cloudflare Turnstile is an opt-in residency exception
that Ops may allow only after counsel confirms it (see "Counsel and Ops" below). Decision record:
ADR 0021 §10 (amendment 2026-11-26).

## What runs

The setting `sites.forms.botCheck` (`services/platform/forms/src/modules/forms/functions/settings-definitions.function.ts`) picks the
check. Ops holds the global value; an academy may only tighten it (first-party is the strictest
option), and there is no "off" value.

| Item | `first-party` (default) | `turnstile` (opt-in exception) |
| --- | --- | --- |
| Purpose | Tell people from bots on an academy website's forms (trial requests, enquiries) | Same |
| Checks | Honeypot field; challenge signed per render and per host (HMAC, secret `SitesFormSigningKey`); refused under 3 s, over 2 h or on reuse; proof of work in the browser (SHA-256, 16 zero bits); rate limits per visitor network (5 / 10 min) and per site host (60 / h) | Cloudflare Turnstile replaces the proof of work; every other first-party check still runs |
| Data in | The visitor's IP address (for the limit, kept only as a rate-limit counter), the hidden fields | Also: the visitor's IP address and browser signals, seen by Cloudflare in its network; the widget token sent to Cloudflare `siteverify` (secret `TurnstileSecretKey`); no visitor IP is sent to `siteverify` (1 Dec 2026) |
| Where | Our own hosts, in the region that holds academy data (Doha, Qatar today; ACA-2125); **no third party** | Cloudflare's global network, **outside our hosting region** |
| Pages | Form pages; the page policy is unchanged (`script-src 'self'`) | Form pages only: `https://challenges.cloudflare.com` in `script-src` and `frame-src` there and nowhere else (`formPageContentSecurityPolicy`); `connect-src` stays `'self'` |
| Subjects | Visitors to an academy website, who may include guardians and children | Same |
| Recipient | None outside Academorix | Cloudflare, Inc. as a processor (already a listed sub-processor) |
| Retention | The used nonce, 2 h; rate-limit counters for their window; nothing logged | Same on our side; Cloudflare's own retention under its DPA |
| Lawful basis | Legitimate interest: keeping the academy's forms and inbox free of abuse | Legitimate interest, plus the transfer note below |

## Risks and controls

- **Transfer to Cloudflare's network.** Only with `turnstile`, only on form pages, only after Ops allows it
  globally and the academy keeps it. A missing, unknown or unreadable value reads as
  `first-party` (`botCheckMode`, `siteBotCheck`), so an outage never sends data to a third party.
- **Transparency.** The notice above every form's send button says which check runs (en / ar / ru,
  `apps/sites/sites/src/functions/bot-check.function.ts`). With `turnstile` it names Cloudflare and says the IP address and
  browser details go to Cloudflare's global network. The console's setting text says the same before an academy
  switches. The public sub-processor table (`/safety`) lists the Turnstile row with "Cloudflare's global
  network".
- **Children.** No form field, name or message body is sent to Cloudflare; Turnstile sees only
  network and browser signals. The first-party default avoids even that.
- **Fail closed.** With `turnstile`, no token, no verifier, a failed check or an unreachable
  Cloudflare refuses the post; it never passes silently.
- **No logging.** The check answers reason codes only (`rate_limited`, `honeypot`, `challenge`,
  `host`, `too_fast`, `expired`, `replayed`, `work`, `turnstile`); nothing the visitor typed is
  logged or stored by the check.
- **Accountability.** Every change to the setting is in its history (who and when), which is the
  record of the academy's choice and of Ops' global value.

## Transfer note (Turnstile only)

Cloudflare is named in the v1.0 privacy policy and the DPA Annex C ("protection against attacks";
"Stripe, Cloudflare, … operate international networks"), so no legal version changes. Counsel
confirms that this listing covers the Turnstile purpose for UAE PDPL cross-border transfers before
Ops switches the global value to `turnstile`.

## Counsel and Ops

1. Counsel confirms the exception (the listing above and the notice text). Until then the global
   value stays `first-party` and no academy can switch Turnstile on.
2. Ops sets the global value to `turnstile`. Each academy may keep the first-party check.
3. If counsel refuses, nothing changes: the first-party check is the fallback and already the
   default.
