# Ad pixels on the landing: wording draft (25 Nov 2026)

**DRAFT. Nothing here is live and nothing here is published.** The production words need the owner's yes
(and legal's read of the Arabic). Until then `docs/legal/v1.0/*` is unchanged and the new pixels stay
off: no id is set, so the banner does not even offer them.

## What changed in the code

Three new recipients, each behind the visitor's separate **Advertising** yes, on the landing only
(`apps/web`, `packages/figentra/analytics/src/adapters/`):

| Recipient | Env name (public id) | What is sent |
| --- | --- | --- |
| Snap Pixel (Snap Inc.) | `NEXT_PUBLIC_SNAP_PIXEL_ID` | page view (masked route by our call; the library also reads the page address) and one conversion `SIGN_UP` when a sign-up button is clicked |
| TikTok Pixel (TikTok Technology Limited / TikTok Inc.) | `NEXT_PUBLIC_TIKTOK_PIXEL_ID` | page view and one conversion `ClickButton` when a sign-up button is clicked |
| LinkedIn Insight Tag (LinkedIn Ireland Unlimited Company) | `NEXT_PUBLIC_LINKEDIN_PARTNER_ID` (+ `NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID`) | the page the tag loaded on, and one conversion when a sign-up button is clicked |

Rules, enforced in code and by `apps/web/scripts/analytics-rules.test.mjs`:

- nothing loads or fires before the Advertising yes, and never on a private path (pay, join, share,
  signing, certificate, check, magic link): the guard keeps them off and forces a full page load if one is
  already loaded;
- the only conversion is the sign-up button click; events carry no property, no name, email, phone, id of
  ours or academy name; no advanced matching, no `identify`;
- withdrawing the yes stops every event from our side at once (TikTok also gets `revokeConsent`); Snap and
  LinkedIn offer no revoke call, so their library stays in the page until the next page load;
- there is no server-side conversion to Snap, TikTok or LinkedIn (Meta and GA4 keep theirs);
- **no Google Tag Manager**: a container lets anyone add a tag past the consent and PII rules. Any new
  recipient is an adapter, a test and a line in this policy.

Settings the owner must switch off in each vendor's own console (they are not controllable from our code):
Snap: Advanced Matching off. TikTok: Automatic Advanced Matching and automatic events off. LinkedIn:
automatic (URL-based) conversion rules off for the website, enhanced matching off.

## Cookie list (additions)

Set only after the Advertising yes. Measured 25 Nov in headless Chromium on the landing with test ids
(`context.cookies()` and `localStorage` after "Accept all"; with "Necessary only" nothing but our own
consent key `academorix.landing.consent` is stored). The vendors can change these without notice: repeat
the capture with the real ids on staging before publishing.

| Cookie / storage | Where | Set by | Purpose |
| --- | --- | --- | --- |
| `_scid`, `_scid_r` (cookies); `u_sclid`, `u_sclid_r` (local storage) | our domain | Snap | tells visitors apart to measure Snap ads |
| `_ttp` | `.tiktok.com` | TikTok | measures TikTok ads |
| `bcookie`, `li_gc`, `lidc`, `__cf_bm` | `.linkedin.com` | LinkedIn | measures LinkedIn ads, security and load balancing |
| `_gcl_au` (cookie); `_gcl_ls` (local storage) | our domain | Google Ads | Google's conversion measurement (already in use; check the current cookie policy lists them) |

Documented by the vendors but NOT seen in the capture (a run before a real sign-in, a real id or a campaign
click may set them): Snap `sc_at`, `_sctr`; TikTok `_tt_enable_cookie`; LinkedIn `UserMatchHistory`,
`AnalyticsSyncHistory`, `li_sugr`. Do not list a cookie that was not seen without confirming it.

Unchanged from before: `amx_ad` and `amx_gclid` (our own, 90 days, only after the yes).

## Privacy policy (section 3, 5, 9: suggested sentences)

Section 3, advertising data (replaces the Meta and Google clause):

> advertising data, only if you say yes to advertising on our website: the advertising tags of Meta,
> Google, Snap, TikTok and LinkedIn on our website, which tell them that a page was viewed and that a
> sign-up button was pressed, so they can measure our ads. When you sign up an academy, a one-way hashed
> copy of your email address and an event id are also sent to Meta and Google. We send no name, phone
> number or academy name to any of them, and the tags never run on pages that carry a personal link.

Section 5, recipients:

> advertising platforms (Meta, Google, Snap, TikTok and LinkedIn), only if you say yes to advertising on
> our website, as section 3 describes. They receive no academy records and nothing about children.

Section 9, cookies and analytics:

> ... advertising tags on the website (Meta Pixel, Google Ads, Snap Pixel, TikTok Pixel and LinkedIn
> Insight Tag) ... run only after you say yes, and you can change your choice at any time with "Privacy
> choices" in the footer. If you withdraw, we stop sending at once; the tag's script may stay in the page
> until you load another page.

Section 10 (transfers), add: Snap, TikTok and LinkedIn operate international networks and process the
tag's data in several countries under their own terms; this is why each sits behind its own yes.

Legal basis line (section 4): "to measure our own advertising on our website: your consent" (unchanged;
it already covers the new recipients).

## Sub-processor / recipient wording

These are **independent controllers** of what their own tag collects, as Meta and Google are today, not
sub-processors of an academy's data: they never receive academy records. List them where Meta and Google
are listed, with that wording:

> - Snap Inc. — advertising measurement on our website, only with your consent. Receives page views and
>   the sign-up button press from the tag. No academy data.
> - TikTok Technology Limited and TikTok Inc. — advertising measurement on our website, only with your
>   consent. Receives page views and the sign-up button press from the tag. No academy data.
> - LinkedIn Ireland Unlimited Company — advertising measurement on our website, only with your consent.
>   Receives the page the tag loaded on and the sign-up button press. No academy data.

`docs/legal/v1.0/dpa.en.md` section 182 (sub-processors) needs **no** line: no academy data reaches them.
Say so in the change note to customers if the owner asks.

## To do before any of this goes live (owner)

1. Yes or change to the words above; legal reads the Arabic version (`privacy.ar.md`).
2. Vendor accounts and public ids; vendor consoles set as listed above.
3. `docs/legal/v1.0/*` re-versioned (`CHANGES.md`), site content regenerated, banner copy checked:
   the banner's Advertising row names the platforms (`settings.consent` copy) and must add the three.
4. A capture of the live cookies against the table above.
