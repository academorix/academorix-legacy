# Held draft: the "no DPO appointed" line, once FIG-84 signs (ACA-2014)

Prepared by Rania · Legal (AI), an AI role of the Figentra team, on 27 November 2026, on the CTO's decision of
26 November ("apply all recommendations"). This is a draft for outside reviewers. It is not legal advice and has not
been reviewed by a lawyer.

**Status: held.** Nothing here is live. The published Privacy policy and DPA keep the approved v1.0 sentence
("We have not appointed a data protection officer") until FIG-84 (the data protection officer service engagement)
is signed. When it signs, only two values are filled in, and the change ships as a new legal version (section 4).

## 1. The decision

Replace the "no DPO appointed" line in English, Arabic and Russian with:

> We have appointed [DPO service] as our data protection officer. You can reach them at [role address].

- `[DPO service]`: the name of the service engaged under FIG-84, as it appears in the signed engagement.
- `[role address]`: a role mailbox (for example a `dpo@` address), never a person's own mailbox.
- No personal phone number and no named individual.
- The two placeholders are the same tokens in all three languages, so one find and replace fills every copy. An
  email address is never translated. If the service has an official Arabic or Russian name, use it in that language;
  otherwise keep the Latin name.

## 2. Where the line appears today

| Document | Clause | Source (approved v1.0) | Rendered from |
| --- | --- | --- | --- |
| Privacy policy | 17. Contact | `apps/academorix/docs/src/internal/policies/legal/v1.0/privacy.en.md`, `privacy.ar.md` | `apps/web/lib/marketing/content/docs/legal-v1.generated.ts`, `ar/legal-v1.generated.ts` |
| Data processing agreement | 18. Contact | `apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md`, `dpa.ar.md` | the same two generated files |

Russian: v1.0 has no Russian translation yet (`apps/web/lib/marketing/content/ru/legal.ts` header), so the Russian
pages show the English v1.0 text. The Russian sentences below are ready for the Russian v1.x translation and replace
nothing today.

Stale copies outside v1.0: `apps/web/public/i18n/{bn,de,es,fa,fil,fr,hi,ml,pt-br,tr,ur,zh-hans}.json` still hold the
pre-v1.0 sentences ("Send privacy questions and requests to legal@academorix.com. We have not appointed…" and "Legal
and data protection: legal@academorix.com. We have not appointed…"). Their English keys no longer match the v1.0
text, so they are left over from the pre-v1.0 draft. They should be removed or retranslated with the next legal
version, not patched one by one.

## 3. Replacement text

### 3.1 Privacy policy, clause 17 (Contact), second paragraph

**English, now (v1.0):**

> Send privacy questions and requests to privacy@academorix.com. We have not appointed a data protection officer;
> this address reaches the team responsible for data protection. Report a security issue to security@academorix.com.

**English, held:**

> Send privacy questions and requests to privacy@academorix.com. We have appointed [DPO service] as our data
> protection officer. You can reach them at [role address]. Report a security issue to security@academorix.com.

**Arabic, now (v1.0):**

> أرسل أسئلتك وطلباتك المتعلقة بالخصوصية إلى privacy@academorix.com. لم نعيّن مسؤولاً لحماية البيانات؛ ويصل هذا
> العنوان إلى الفريق المسؤول عن حماية البيانات. وللإبلاغ عن أي مشكلة أمنية، راسلنا على security@academorix.com.

**Arabic, held:**

> أرسل أسئلتك وطلباتك المتعلقة بالخصوصية إلى privacy@academorix.com. عيّنّا [DPO service] مسؤولاً لحماية البيانات
> لدينا، ويمكنك التواصل معه على [role address]. وللإبلاغ عن أي مشكلة أمنية، راسلنا على security@academorix.com.

**Russian, held (for the Russian v1.x translation):**

> Направляйте вопросы и запросы, связанные с конфиденциальностью, на privacy@academorix.com. Мы назначили
> [DPO service] нашим ответственным за защиту данных. Связаться с ним можно по адресу [role address]. О проблемах
> безопасности сообщайте на security@academorix.com.

### 3.2 Data processing agreement, clause 18 (Contact), second paragraph

**English, now (v1.0):**

> Legal: legal@academorix.com. Data protection: privacy@academorix.com. Security reports: security@academorix.com.
> We have not appointed a data protection officer.

**English, held:**

> Legal: legal@academorix.com. Data protection: privacy@academorix.com. Security reports: security@academorix.com.
> We have appointed [DPO service] as our data protection officer. You can reach them at [role address].

**Arabic, now (v1.0):**

> الشؤون القانونية: legal@academorix.com. حماية البيانات: privacy@academorix.com. البلاغات الأمنية:
> security@academorix.com. لم نعيّن مسؤولاً لحماية البيانات.

**Arabic, held:**

> الشؤون القانونية: legal@academorix.com. حماية البيانات: privacy@academorix.com. البلاغات الأمنية:
> security@academorix.com. عيّنّا [DPO service] مسؤولاً لحماية البيانات لدينا، ويمكنك التواصل معه على [role address].

**Russian, held (for the Russian v1.x translation):**

> Юридические вопросы: legal@academorix.com. Защита данных: privacy@academorix.com. Сообщения о проблемах
> безопасности: security@academorix.com. Мы назначили [DPO service] нашим ответственным за защиту данных. Связаться с
> ним можно по адресу [role address].

### 3.3 Notes for the Arabic and Russian reviewers

- Arabic keeps the v1.0 term «مسؤول حماية البيانات» so the before and after read as the same office. «معه» agrees with
  «مسؤولاً» (grammatical masculine), not with the service's name.
- Russian uses «ответственный за защиту данных», the plain term for the GDPR / PDPL data protection officer role. It
  is not «лицо, ответственное за организацию обработки персональных данных» under Russian Federal Law 152-FZ, which
  is a different office; the reviewer should keep that distinction.

## 4. Applying it when FIG-84 signs

The v1.0 text is owner-approved and checked byte for byte (`apps/academorix/docs/src/internal/policies/legal/v1.0/SHA256SUMS`,
`node tools/scripts/legal-v1.mjs --check` in the web tests), so the line is not edited in place.

1. Fill `[DPO service]` and `[role address]` in section 3 from the signed engagement. Confirm the role mailbox
   receives mail before publishing.
2. Make the change as a new legal version (v1.1): copy `apps/academorix/docs/src/internal/policies/legal/v1.0/` to the new version folder, apply the
   English and Arabic paragraphs of 3.1 and 3.2 to `privacy.*.md` and `dpa.*.md`, update the version line and
   effective date, list the change in that version's `CHANGES.md`, and regenerate `SHA256SUMS`.
3. Run `node tools/scripts/legal-v1.mjs` (pointed at the new version) to regenerate
   `apps/web/lib/marketing/content/docs/legal-v1.generated.ts` and `ar/legal-v1.generated.ts`; never edit those
   files by hand.
4. Russian: add the 3.1 and 3.2 Russian sentences when the Russian translation of the legal pages lands
   (`apps/web/lib/marketing/content/ru/legal.ts`); until then the Russian page shows the new English text.
5. Remove the stale keys listed in section 2 from the twelve other locale files.
6. Tell academies about the change as clause 18 of the Privacy policy says (by email or in the console). Naming a
   DPO is not a material change to processing, so no advance notice period applies, but the change log on the page
   should show it.

## 5. For counsel later

- Whether the UAE PDPL (Federal Decree-Law No. 45 of 2021) and the Saudi PDPL require the DPO's contact details in
  the privacy notice, or only make them good practice. The draft publishes them either way.
- Whether the DPO should be the "contact point" a breach notice names (DPA clause 10, Personal data breaches), or
  whether that stays with the team behind privacy@academorix.com.
