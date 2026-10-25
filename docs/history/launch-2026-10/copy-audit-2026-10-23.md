# Console copy audit — 2026-10-23 (origin/main fbdd030a, read-only)

Linked from launch-feedback #36. Source: audit agent report.

## Top fixes

1. Academy profile: "Brand" card + "Branding" row → one "Branding" row linking to /settings/branding (row is also a dead link today).
2. Invoicing & tax: "Business entities" + "Invoicing entities" show the same list → keep one; fix stale helper ("Settings → Organization").
3. Plan vs Billing: same plan/status/usage rows; price written "/ month" and "a month" → one "Plan & billing" page.
4. Invoice numbering edited in 3 places (General, Sales & billing, Invoicing & tax) + ZATCA prefix → one editor in Sales & invoicing.
5. Payments + Wallets both render the merchant wallet ("Merchant wallet" vs "Merchant balance") → Payments only.
6. App icon on Branding AND Appearance; light/dark mode on both → Branding owns academy defaults, Appearance = "Your view".
7. Settings money items (Billing, Sales & billing, Payments, Invoicing & tax, Wallets, Memberships) → three: Plan & billing · Sales & invoicing · Payments.
8. One refund policy (Policies page + Documents & PDFs both have one).

## One concept, one term

| Concept                                                    | Pick                                                                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Brand / Branding / Academy branding                        | Branding                                                                                 |
| Settings → Organization (really the account)               | Account (keep "Organization" for the sub-brand scope level)                              |
| Workspace address / Address / web address / Domain         | Web address (slug) + Custom domain; nav "Web address & domains"; "Address" = street only |
| Plan / Subscription / Billing                              | Plan & billing (card "Subscription")                                                     |
| Billing (you pay us) vs Sales & billing (families pay you) | Plan & billing vs Sales & invoicing                                                      |
| Plan collisions                                            | Academorix plan · Membership plan · Instalment plan                                      |
| Families / Guardians / Payers / Households / Parents       | Families (group), Guardian (person); Payer only in finance; drop Parents/Households      |
| Staff / Members / Users                                    | Staff (nav "Staff & access")                                                             |
| Dashboard / Overview / Home                                | Overview (rename "Development overview")                                                 |
| Sign in / Log in / login                                   | Sign in (verb); "staff account" (noun)                                                   |
| e-mail                                                     | email                                                                                    |
| AI requests / credits                                      | Credits                                                                                  |
| Ways to pay / Payment methods                              | Payment methods                                                                          |
| Settings "Safeguarding" → opens Ratios & pickup            | "Ratios & pickup"; cases page "Safeguarding cases"; "Injuries"                           |
| Sports & programmes vs Sports & terminology                | Sports & terminology                                                                     |
| Locations & facilities / Facilities & resources / Venues   | Facilities (resources), Venue (branch site); "Venues & facilities"                       |
| Documents & PDFs (framework page)                          | Invoice PDFs                                                                             |
| Notification settings / templates                          | Notifications                                                                            |
| Pro-rate / Prorate                                         | Prorate                                                                                  |
| Privacy / Data & privacy                                   | Data & privacy                                                                           |

## Spelling (en.json counts) — catalog is ~90% UK

US outliers: organiz* 55 (UK 6), enroll* 68 (UK 8), customiz* 4 (UK 1), center 3 (UK 14), program 2 (path examples). Everything else already UK (colour 44/0, summarise 29/0, cancelled 76/0, programme 21, licence 7, instalment 20, enquire 10, behaviour 7…).
UK = ~130 strings to change; US = ~300.

## Clean-up

- Dead copy shadowed by coded routes: console.settings.specs.referrals._, specs.invoicing.einvoicing_/zatca*/showTaxNumber, specs.memberships.discountsTitle/siblingPct, specs.payments.methodsTitle/cards; invoicing/memberships/notifications/calendar specs never render.
- Registry English fallbacks out of sync with the catalog (general, sales-billing descriptions).
- Framework settings with no page: payments groups booking, autopay, credits, residents, revenue, receipts; branding.* keys (email sender name, push name).
- Stale link: Sales & billing "Business entities and VAT numbers" → /settings/organization (now /settings/invoicing).
