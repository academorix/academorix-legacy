# ACA-1425 (AI-D26): native Arabic and Russian read of the AI sentences, consent wording and eval texts

**Who reviews:** one native Arabic reader and one native Russian reader. They only mark changes. This pack is **last** in the language order (owner rule).
**What we need back:** `sheet.csv` with "ar OK / Fix" and "ru OK / Fix" filled on every row, and the "change to" cell filled on every Fix. Arabic readers write the change with vowel marks (see below).
**By when:** TO SET.

Read `docs/reviews/lang-native-read/README.md` first. It explains the flags and the rules for the reader. This pack has one sheet, not one per language, because it is only Arabic and Russian.

Consent text is privacy-critical. This sheet is for the **language** only. Counsel reads the English meaning in the counsel pack (ACA-1444, `docs/reviews/ai-privacy-notice-2026-11-26/` and `docs/reviews/ai-inference-counsel-2026-11-26/`). Nothing here is legal advice.

## Amendment, 30 Nov 2026 (ACA-2872 r6 and r7, owner-approved)

Three part B rows were generated from the wording that was live on 26 Nov and are kept as the record of
what was read: `console.assistant.notice.to` (r6, 30 Nov), `mobile.safety.consentKind.ai.description` and `mobile.safety.consentKind.ai.descriptionSelf` (r7, 30 Nov). The live text no longer names a model ("running the GLM-5 model", "بنموذج GLM-5",
"модель GLM-5") and no longer says "if Academorix switches to it" ("إذا انتقلت Academorix إليه",
"если Academorix перейдёт на него"). Nothing else in those texts changed. The new English, Arabic and
Russian are in `docs/policies/ai-consent-texts.md` (A1 and "A2 and A2a, model-neutral"), marked DRAFT for
native read; a reader checks those, not the three rows. Do not regenerate the sheet to "fix" the rows: that
would erase what was sent for reading. `AI_NOTICE_VERSION` is 2026-11-30.1 and `AI_CONSENT_TEXT_VERSION` is
2026-11-30.1.

## What is on the sheet

`sheet.csv`, 86 rows. English, Arabic and Russian side by side, with where each text shows. Two sets of reader columns, one per language.

| Part | Rows | What it is |
| --- | --- | --- |
| A nothing found / cannot help | 35 | The sentences where Academorix AI or its screens say that nothing was found, that it cannot help, or that something is not available. 28 catalog keys, the server's local answers (`CANT_HELP`, `PUBLIC_CANT_HELP`, `MINOR_AI_OFF`), and the refusal table of `docs/standards/ai-voice-and-tone.md` section 7. |
| B consent wording | 34 | The Assistant first-open choice (`console.assistant.consent.*`), the notice an owner or admin accepts (`console.assistant.notice.*`), the per-child and adult AI consent (`mobile.safety.consentKind.ai.*`, `introSelf`, `followBodySelf`, `askAgainBodySelf`) and the settings that record them. |
| C eval texts | 17 | Every Arabic or Russian string in `services/insights/assistant/evals/cases/*.json`: the question asked, the scripted answer, the text an answer must contain. |

**What "nothing found" means here.** The issue does not list the sentences. TO CONFIRM: is this the set the owner meant? Part A is built from a fixed list of keys in `make.mjs` (`NOTHING_KEYS`). Add a key there and regenerate to widen it.

## Rules for this pack

- **Arabic vowels.** Modern Standard Arabic. When you write a change, add full vowel marks on possessive endings and on passive verbs (يُرسَل, حصّتُكِ). The flag `NO_VOWEL_MARKS` says the live cell has no vowel mark at all. It is a hint to look, not a demand to vowel every word. Eval texts: mark Fix when a native speaker would not ask or answer this way.
- **Digits.** Consent and legal text in Arabic uses Arabic-Indic digits (١٨, ٣٠). AI replies and figures use Latin digits (`docs/standards/ai-voice-and-tone.md` section 3). The sheet does not compare digits in parts A and B for this reason. The Arabic digit default is waiting for the reader's confirmation. Please say yes or no in `reader note` on the first row that has a digit.
- **The name of the AI.** The notice and the consent use «ذكاء Academorix الاصطناعي» (Arabic) and «ИИ Academorix» (Russian). Four live strings keep a Latin "Academorix AI" instead. They carry the flag `NAME_FORM`. `docs/policies/ai-consent-texts.md` A8 recommends the translated form everywhere in the app. The reader confirms one form.
- **Terms.** The consent file fixes one word per concept: guardian = وليّ الأمر / опекун, Consent Centre = مركز الموافقات / Центр согласий, shirt number = رقم القميص / номер на футболке. The app elsewhere says «родитель» for a parent. The reader confirms the guardian word for Russian. The glossary sheet has the rest.
- **Register.** Russian: lowercase «вы», neutral, polite. Arabic: respectful address. A guardian reads about their child. The text talks to the guardian, not to the child.

## Known gaps and facts to confirm

1. **The final English of ACA-1121 is not in the repo yet.** The decision (ACA-1121, 20 and 26 Nov): the form saves the answer record first, and a member who never chose is recorded as "not answered", never as `ask_first`. The lane drafts the English. The sheet shows the English that is in `en.json` today. TO CONFIRM: when the lane's English lands, regenerate the sheet (`make.mjs`) before the reader starts. Any new key then appears in part B.
2. **Where the data is hosted.** `console.assistant.notice.to` says the data is "hosted on Google Cloud in Doha, Qatar" (notice and consent version `2026-11-23.1`, `AI_NOTICE_VERSION` in `packages/academorix/domain/src/assistant.ts`, `AI_CONSENT_TEXT_VERSION` in `packages/academorix/domain/src/safety/consent.ts`). `docs/policies/ai-consent-texts.md` still says "stored in the UAE". The code is what people see, so the sheet follows the code. The two disagree. TO CONFIRM: counsel and the owner settle the English first (ACA-1444). The reader then reads the settled text. Read this row last.
3. **`MINOR_AI_OFF` is English only in code.** The Arabic and Russian on that row come from `docs/policies/ai-consent-texts.md` A5 (proposed). They are not in the product. TO CONFIRM: add them to code after the read.
4. **The refusal rows from the voice guide** are guidance for the model, not fixed strings in the product. A native reader still checks them, because they set the tone the model aims for. The guide says the examples are drafts for the owner's native read.
5. **Eval texts have no English side.** The eval files hold the Arabic and Russian text only. The reader judges whether it is natural. The English case name is in `reader note`.
6. **No native read is recorded in the repo** for any Arabic or Russian text of the AI. `docs/policies/ai-consent-texts.md` says so. A model review of 2026-11-12 (`NATIVE-READ-AI-AR-RU-2026-11-12`) made fixes, which are in the live text. It is not a native read.
7. **Other AI strings are not on this sheet.** Workflow push titles (`workflows/rules.ts`, `term-reports-rule.ts`), thread titles and the guide questions (`agent/tools/ui.ts`) have Arabic and Russian text too. The issue does not name them. TO CONFIRM: add them to a second round?

## After the read

```bash
node docs/reviews/ai-native-read-2026-11-26/make.mjs --status                       # counts per language
node docs/reviews/ai-native-read-2026-11-26/make.mjs --ingest returned.csv          # writes fixes.json
```

`fixes.json` is `{ "ar": { id: text }, "ru": { id: text } }`.

- Ids that are catalog keys go into `packages/figentra/i18n/locales/ar.json` and `ru.json`.
- `server:CANT_HELP` goes into `services/insights/assistant/agent/local-answers.ts`. `server:PUBLIC_CANT_HELP` goes into `services/insights/assistant/public-help-rule.ts`.
- `voice:*` goes into `docs/standards/ai-voice-and-tone.md` section 7 and, if the owner agrees, the model instructions.
- `eval:*` goes into `services/insights/assistant/evals/cases/<file>.json`, then run `pnpm --filter @academorix/backend evals`. The eval checks are on language (an Arabic answer must be Arabic), so a changed text must still pass them.
- **A change to a part B text needs a version bump** of `AI_NOTICE_VERSION` (notice) or `AI_CONSENT_TEXT_VERSION` (consent). An academy that accepted the old notice reads as off until an owner or admin accepts the new one. A member who gave consent against the old wording is asked again. The bump is a decision for the owner.
- This is privacy risk (consent). Per the repository's risk policy, a change to consent wording is high risk and needs the owner's word before it merges.
