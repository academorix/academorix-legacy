# Arabic glossary (product text)

One word per concept in the console, the apps, emails and notifications. Modern Standard Arabic,
written first-hand, never word-for-word from English. Backlog U4 (2026-11-11). When a sport's own
terminology (`terminology()` / `sport(key)` in `@academorix/domain`) gives a word, that word wins
inside that sport's screens.

| English | Arabic | Not | Notes |
| --- | --- | --- | --- |
| Academorix (product name) | Academorix | أكاديموركس, أكاديمورِكس | Always in Latin script, also inside Arabic sentences. |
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
  does enforce two rows for `locales/ar/oversight.json`: Academorix in Latin script, and رياضي for an athlete (never لاعب).
- The owner's native read list for new strings lives with each workstream's report.
