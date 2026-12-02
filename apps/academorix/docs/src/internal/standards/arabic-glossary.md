# Arabic glossary (product text)

One word per concept in the console, the apps, emails and notifications. Modern Standard Arabic,
written first-hand, never word-for-word from English. Backlog U4 (2026-11-11). When a sport's own
terminology (`terminology()` / `sport(key)` in `@academorix/domain`) gives a word, that word wins
inside that sport's screens.

| English | Arabic | Not | Notes |
| --- | --- | --- | --- |
| Academorix (product name) | أكاديموريكس | Academorix in Arabic running text, أكاديموركس, أكاديمورِكس | Owner, 30 Nov 2026 (ACA-2947): the spelling of the Arabic wordmark; name rules CTO 2 Dec 2026 (FIG-88). In Arabic running text the brand alone is أكاديموريكس. A product name is the Arabic brand, then the product's own word in Latin: أكاديموريكس Pay, أكاديموريكس Oversight, أكاديموريكس Ops, أكاديموريكس AI (the Help Centre's form). Latin stays in the lock-ups ("X by Academorix"), store names and listings, the "Powered by" badge «بدعم من Academorix», Latin-script text, legal company names, domains, addresses and handles, logos, code identifiers and the published, versioned legal documents (frozen records, ACA-2958 C4: the owner ruled the Arabic name in them on 2 Dec 2026, and it arrives with the next legal version folder he approves). The landing's legal pages (cookies, account deletion, child safety) write it in Arabic. A prefix joins it directly: وأكاديموريكس, لأكاديموريكس. |
| "Academorix AI" (the AI's name: bylines, chat, launchers, settings, emails, consent texts) | أكاديموريكس AI (the Arabic brand, then the Latin "AI"); the launcher «اسأل أكاديموريكس AI» | ذكاء أكاديموريكس, ذكاء Academorix الاصطناعي, a Latin Academorix AI in Arabic text | Owner, 2 Dec 2026 (FIG-88, ACA-2947); replaces the CTO's 2 Dec «ذكاء أكاديموريكس» row. "AI" is plain Latin, never with bidi characters. Example: «كتبه أكاديموريكس AI». Checked by `packages/figentra/i18n/src/core/check/__tests__/arabic-ai-name.test.ts`. Same table: ui.md 5g.9 and the brand's logo rules. |
| "Assistant" / "Academorix Assistant" (the feature) | مساعد أكاديموريكس | Academorix Assistant in Arabic text | Unchanged by the 2 Dec ruling. |
| plan names (Starter, Pro, Business, Enterprise) | Starter, Pro, Business, Enterprise | البداية, الاحترافية, الأعمال, المؤسسات, المبتدئين | Plan tiers stay in Latin script inside Arabic text: they are SKUs on invoices and receipts. Write خطة Pro, في Business, وEnterprise; a sentence never starts with a bare tier (خطة Pro أو أعلى). Prices never change with the wording. The product brand keeps its own row. CTO ruling 2 Dec 2026 (ACA-3138). |
| athlete | رياضي (plural رياضيون / الرياضيين) | لاعب | لاعب only where the sport's terminology says "player" (football, basketball ...). Recommended by the launch plan; an Arabic writer confirms before the bulk change. |
| check-in (arrival at a session or the gate) | تسجيل الحضور | تسجيل الدخول (that is sign-in), تسجيل الوصول | "Gate check-in": تسجيل الحضور عند البوابة. |
| sign in | تسجيل الدخول | | Account sign-in only. |
| push notifications | الإشعارات الفورية | إشعارات الدفع (reads as "payment notifications") | Short channel label: إشعارات فورية. |
| submit the register | إرسال السجل | تسليم السجل | The register is sent to be locked and counted. |
| register (attendance) | سجل الحضور | | |
| session (training) | حصة | | Plural حصص. |
| guardian | ولي الأمر | | Plural أولياء الأمور. |
| invoice | فاتورة | | |
| wallet | المحفظة | | |
| refund | استرداد | | |
| founding offer | عرض التأسيس | | |

## How to use it

- New strings follow the table. A string that needs a word not in the table: add the word here in the
  same change, with the English and the reason.
- `packages/figentra/i18n/scripts/check.mjs` does not enforce this table yet; reviewers do.
  The Oversight catalogue check (`oversight-catalogs.mjs --check`, part of `pnpm --filter @academorix/i18n check`)
  does enforce two rows for `locales/ar/oversight.json`: the brand is أكاديموريكس (row 1: never the Latin "Academorix"
  outside the "Powered by" badge, a lock-up or an address, never a misspelling), and رياضي for an athlete (never لاعب).
- `packages/figentra/i18n/src/core/check/__tests__/arabic-ai-name.test.ts` enforces the AI row and row 1 (the brand,
  ACA-2947 brand sweep, CTO 2 Dec 2026) in the Arabic catalogues, the landing's Arabic content and dictionary, the Help
  Centre, the emails and the Arabic strings of the services. The Latin brand stays only where row 1 keeps it: an
  address, a domain, a handle or code; the "Powered by" badge («بدعم من Academorix») and the other lock-ups; a
  store name or a sentence about a store listing (App Store, Google Play, Shopify, WordPress); the name the device
  shows («باسم Academorix», the desktop tray's label); and the test's `KEPT_LATIN` list, each entry with its reason.
- The owner's native read list for new strings lives with each workstream's report.
