# Sales collateral

Hand-outs for field reps and demo calls (REMAINING-TASKS row 9.5). Each file is the source copy; a
designer lays it out in the brand kit (`brand-kits/academorix`, outside this repo) for print or PDF.

| File | What it is | Source of truth it copies |
| --- | --- | --- |
| [pricing-sheet.md](pricing-sheet.md) | One-page price list, limits, fees, founding offer | `ACADEMY_PLANS` in `packages/academorix/domain/src/core/billing/academy-plans.ts`; landing terms in `apps/academorix/landing/src/constants/marketing/content/docs/land/pricing.constant.ts` |
| [child-safety-faq.md](child-safety-faq.md) | Questions guardians and academy owners ask about child safety | `apps/academorix/landing/src/constants/marketing/content/docs/safety.ts`; the PII table in `AGENTS.md` |
| [demo-cheat-sheet.md](demo-cheat-sheet.md) | Who to sign in as, what to show, in what order | `apps/academorix/docs/src/internal/standards/demo-accounts.md` |
| [athletes-import-template.csv](athletes-import-template.csv) | Roster template a prospect fills before onboarding | `ATHLETE_IMPORT_TEMPLATE_CSV` in `packages/academorix/domain/src/core/people/athlete-drafts.ts` (the console's "Download template"; tested) |
| [case-study-template.md](case-study-template.md) | Interview guide and write-up template for a design-partner academy | — |
| [whatsapp-clips.md](whatsapp-clips.md) | Short clip scripts and the message a rep sends with each | the product films (row 9.4) |

## Rules for every piece

- **Prices change in code first.** When `ACADEMY_PLANS` or the pricing page changes, update
  `pricing-sheet.md` in the same PR. The import CSV stays byte-identical to
  `ATHLETE_IMPORT_TEMPLATE_CSV`.
- **Words:** academy · programme · session · squad · fixture · family · guardian. Never "club",
  "customer" or "user" in outward copy.
- **Figures** carry a source and a date, or stay `[METRIC]`. Case studies are illustrative until a
  real academy signs off (row 9.11) — never publish one as real.
- **Only live features are sold as live.** Anything on the roadmap says "coming soon — not live".
- **Contact details:** the team inbox is `hello@academorix.com` (the address the landing publishes).
  `[Contact]` stays where a rep signs with their own name, phone and WhatsApp (demo cheat sheet,
  WhatsApp clips); those are the owner's to supply (row 9.6). Never invent one. The brand-kit
  one-pager's `[Contact]` is filled from the same facts.
- **Arabic and Russian** versions are drafts until native review (row 9.7); this folder holds the
  English source.
