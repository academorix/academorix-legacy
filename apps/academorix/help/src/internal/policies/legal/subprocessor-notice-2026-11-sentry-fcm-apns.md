# 30-day sub-processor notice: Sentry, Google FCM, Apple APNs (ACA-2266)

**Draft for counsel review.** This is not legal advice. Nothing has been sent.

| | |
| --- | --- |
| Who reviews | Counsel or the data protection officer (DPO), once. Then the owner says "send" on ACA-2266. |
| What we need back | (1) OK or Fix on the notice text in English (section 3) and Arabic (section 4). (2) A choice between paragraph A and paragraph B in section 3. (3) An answer to each question in section 6. |
| By when | TO SET. The notice must go out at least 30 days before the effective date (DPA §7). |
| Prepared | 26 November 2026, by the CTO's drafting agent, from `apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md` and `dpa.ar.md` (DPA v1.0, effective 1 December 2026) and the code on `development` (commit `8b099f243c`). Where a fact is not in the code or the documents, the text says "TO CONFIRM". |
| Decision behind it | CTO on ACA-2266, 26 November 2026: the notice is prepared so the owner only approves sending. Sending a legal notice to customers is the owner's call. |

Files that go with this note (in `cbc6fc6270:docs/history/reviews/subprocessor-notice-2026-11-26/`):

- `recipients.sql`: the read-only query that lists the academies to notify, ids and counts only.
- `notified-record.csv`: the record of who was notified and when (empty; one row per academy at send time).
- `make.mjs` and `wording-check.md`: checks that every sentence this notice quotes from the DPA is word for word the
  DPA's own, in English and Arabic. Re-run `node cbc6fc6270:docs/history/reviews/subprocessor-notice-2026-11-26/make.mjs` after any edit.

## 1. What changed and why the notice is due

Commit `169c655ae0` (25 November 2026, ACA-2113) added three lines to DPA Annex C, Privacy §8 and the Trust page, so the
list matches the store privacy answers (`apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md` §12):

| Sub-processor | What it does (Annex C words) | Data it receives | Where |
| --- | --- | --- | --- |
| Sentry | Crash and error reports from our apps and websites, without names, email addresses or academy records | Crash and error reports, no personal data (ADR 0008: no user, IP, screenshots or replay) | EU (Annex C; ADR 0008 amendment of 18 Oct 2026: "One Sentry org in the EU region"). **TO CONFIRM**: `packages/academorix/domain/src/processors.ts` and `data-regions.ts` still say `us` for Sentry. Fix one or the other before sending. |
| Google (Firebase Cloud Messaging) | Delivery of push notifications to Android devices, through Expo | The device token and the notification text | Not stated (Trust page: "Not stated in our DPA"). TO CONFIRM. |
| Apple (Apple Push Notification service) | Delivery of push notifications to iPhones and iPads, through Expo | The device token and the notification text | Not stated. TO CONFIRM. |

DPA §7, second paragraph, sets the notice: "We will give at least 30 days' notice of a new or replacement
sub-processor, by email and in our Trust Center." Annex C ends: "Before we add or replace a sub-processor, we update
this list and give the notice our DPA sets out." CHANGES.md §12 last line: "Adding processors to DPA Annex C starts
the 30-day notice to academies (DPA section 7): owner or ops to send."

**Intercom is not part of this notice.** The owner decided on 25 November 2026 that Intercom stays off for mobile
1.1.0, and the owner rule is that Intercom is never a sub-processor of ours (`CHANGES.md` §12).

## 2. Channels and recipients

| Channel | Required by | How | Status |
| --- | --- | --- | --- |
| Email | DPA §7 | To the academy's account administrator's email address (Terms: "Notices to the Academy go to its account administrator's email address."). For a Founding Academy, also to the notice email in its signed pilot agreement (pilot agreement v1.7, clause 11.3). | Text ready (sections 3 and 4). TO CONFIRM: the sending tool. No email template for a legal notice exists in `packages/academorix/emails`; the closest is `announcement.tsx`, which is academy-to-family. Recommended: send from privacy@academorix.com as a plain email, one per academy. |
| Trust Center | DPA §7 | A dated line on `academorix.com/trust` (section 5). The Annex C table there already lists the three processors. | Text ready (section 5). Not on the page yet: the build lane adds it on the send date. |
| Console notice | Not required by the DPA (the issue says "if there is one") | The console has no home for a legal notice today: the app-strip `AcademyNotice` shows support grants only, and "What's new" shows release notes (`apps/console/src/components/platform/shell/notice-homes.ts`). | Not planned. TO CONFIRM by the owner: email and Trust Center are enough. |

**Recipients.** The Terms say the DPA forms part of them, so every academy that signed up is a party to the DPA. The
code keeps no record of which Terms or DPA version an academy accepted (the sign-up form only links the Terms and the
Privacy Policy, `apps/console/src/components/signup/account-step.tsx`). So `recipients.sql` lists every real academy
(not the App Store review academy, not test copies, not erased). It returns academy ids, status, notice language and
counts; no name and no email. The emails are looked up at send time and never written to the repo.

| Count | Value |
| --- | --- |
| Academies to notify | TO CONFIRM: run `recipients.sql` query 2 on production on the send date |
| Of which notice in Arabic | TO CONFIRM (same query) |
| Founding Academies with a signed pilot agreement | TO CONFIRM (query 3) |

## 3. The notice, English

**Subject:** Notice of new sub-processors under your Data Processing Agreement

> To the administrator of {academy}
>
> We are adding three sub-processors to Annex C of our Data Processing Agreement (DPA) with {academy}. We send you
> this notice under section 7 of the DPA, which says:
>
> "We will give at least 30 days' notice of a new or replacement sub-processor, by email and in our Trust Center. The Academy may object on reasonable data protection grounds within that period. If we cannot resolve the objection, the Academy may end the affected part of the Service, and we will refund prepaid fees for the period after it ends."
>
> **The new sub-processors**, as Annex C lists them:
>
> - Sentry — crash and error reports from our apps and websites, without names, email addresses or academy records. Hosted in the EU.
> - Google (Firebase Cloud Messaging) — delivery of push notifications to Android devices, through Expo. It receives the device token and the notification text.
> - Apple (Apple Push Notification service) — delivery of push notifications to iPhones and iPads, through Expo. It receives the device token and the notification text.
>
> **Effective date:** {effective date}, 30 days after this notice.
>
> [Paragraph A or B, chosen by counsel: see below.]
>
> **If you object:** reply to this email, or write to privacy@academorix.com, before {effective date}. Tell us your
> data protection grounds. We will work with you to resolve the objection. If we cannot, you may end the affected part
> of the Service, and we will refund prepaid fees for the period after it ends.
>
> **If you agree,** you do not need to do anything. The updated list is in Annex C of our DPA at
> academorix.com/legal/dpa and on our Trust Center at academorix.com/trust#sub-processors.
>
> Figentra Technologies FZ-LLC, which operates Academorix

**Paragraph A** (use only if counsel confirms that none of the three has processed Customer Personal Data before the
effective date):

> From {effective date}, crash reports from our apps go to Sentry, and push notifications to phones reach Google and
> Apple through Expo.

**Paragraph B** (use if they are already in use; the code says they are, see question 2):

> Push notifications to phones are delivered through Expo, which is already in Annex C. Expo passes each notification
> to Google (for Android) or Apple (for iPhone and iPad), the only way a push can reach a phone. We now name Google and
> Apple in the list. Sentry has received crash reports from our apps since {Sentry start date}; the reports carry no
> names, email addresses or academy records.

## 4. The notice, Arabic

The sentences quoted from the DPA (section 7 and the three Annex C lines) are the DPA's own Arabic, word for word
(`apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.ar.md`). The other sentences are new and need a native reader.

<div dir="rtl" lang="ar">

**الموضوع:** إشعار بإضافة معالِجين فرعيين جدد بموجب اتفاقية معالجة البيانات

> إلى مسؤول حساب {academy}
>
> نضيف ثلاثة معالِجين فرعيين إلى الملحق (ج) من اتفاقية معالجة البيانات المبرمة مع {academy}. ونرسل إليكم هذا الإشعار وفقاً للبند 7 من الاتفاقية، الذي ينص على ما يلي:
>
> "سنرسل إشعاراً قبل 30 يوماً على الأقل من الاستعانة بمعالِج فرعي جديد أو بديل، عبر البريد الإلكتروني وفي مركز الثقة لدينا. ويجوز للأكاديمية الاعتراض خلال تلك المدة لأسباب معقولة تتعلق بحماية البيانات. وإذا تعذر علينا معالجة الاعتراض، جاز للأكاديمية إنهاء الجزء المتأثر من الخدمة، وسنردّ الرسوم المدفوعة مقدماً عن الفترة التالية لإنهائه."
>
> **المعالِجون الفرعيون الجدد**، كما يرد في الملحق (ج):
>
> - Sentry — تقارير الأعطال والأخطاء من تطبيقاتنا ومواقعنا الإلكترونية، دون أسماء أو عناوين بريد إلكتروني أو سجلات أكاديميات. مستضاف في الاتحاد الأوروبي.
> - Google (Firebase Cloud Messaging) — إرسال الإشعارات الفورية إلى أجهزة أندرويد عبر Expo. تستقبل رمز الجهاز ونص الإشعار.
> - Apple (Apple Push Notification service) — إرسال الإشعارات الفورية إلى أجهزة آيفون وآيباد عبر Expo. تستقبل رمز الجهاز ونص الإشعار.
>
> **تاريخ السريان:** {effective date}، أي بعد 30 يوماً من هذا الإشعار.
>
> [الفقرة (أ) أو (ب) حسب اختيار المستشار القانوني.]
>
> **إذا رغبتم في الاعتراض:** ردّوا على هذه الرسالة، أو راسلونا على privacy@academorix.com، قبل {effective date}، مع بيان أسباب الاعتراض المتعلقة بحماية البيانات. وسنعمل معكم على معالجة الاعتراض. وإذا تعذّر ذلك، جاز لكم إنهاء الجزء المتأثر من الخدمة، وسنردّ الرسوم المدفوعة مقدماً عن الفترة التالية لإنهائه.
>
> **إذا كنتم موافقين،** فلا يلزمكم اتخاذ أي إجراء. القائمة المحدّثة منشورة في الملحق (ج) من اتفاقية معالجة البيانات على academorix.com/ar/legal/dpa وفي مركز الثقة لدينا على academorix.com/ar/trust#sub-processors.
>
> إذا اختلفت أي ترجمة عن النسخة الإنجليزية، تكون النسخة الإنجليزية هي المعتمدة.
>
> Figentra Technologies FZ-LLC، المشغّلة لـAcademorix

**الفقرة (أ):**

> اعتباراً من {effective date}، تُرسَل تقارير الأعطال من تطبيقاتنا إلى Sentry، وتصل الإشعارات الفورية إلى الهواتف عبر Google وApple من خلال Expo.

**الفقرة (ب):**

> تُرسَل الإشعارات الفورية إلى الهواتف عبر Expo، المدرج أصلاً في الملحق (ج). ويُمرّر Expo كل إشعار إلى Google (لأجهزة أندرويد) أو إلى Apple (لأجهزة آيفون وآيباد)، وهي الطريقة الوحيدة لوصول الإشعار إلى الهاتف. ونذكر الآن Google وApple بالاسم في القائمة. وتتلقى Sentry تقارير الأعطال من تطبيقاتنا منذ {Sentry start date}، ولا تحمل هذه التقارير أسماء أو عناوين بريد إلكتروني أو سجلات أكاديميات.

</div>

The Arabic links use the `/ar` prefix, as the console's sign-up links do (`account-step.tsx`: `/ar/legal/...`); both
`legal` and `trust` are locale routes (`apps/web/app/[locale]/legal`, `apps/web/app/[locale]/trust`).

## 5. The Trust Center line

Added to the sub-processor section of `academorix.com/trust` on the send date, in English and Arabic.

| | |
| --- | --- |
| English | {send date}: we added Sentry, Google (Firebase Cloud Messaging) and Apple (Apple Push Notification service) to our sub-processors, with effect from {effective date}. Academies with a DPA were told by email on {send date} and may object until {effective date}. |
| Arabic | {send date}: أضفنا Sentry وGoogle (Firebase Cloud Messaging) وApple (Apple Push Notification service) إلى قائمة المعالِجين الفرعيين، اعتباراً من {effective date}. وأبلغنا الأكاديميات التي أبرمت اتفاقية معالجة البيانات بالبريد الإلكتروني في {send date}، ويحق لها الاعتراض حتى {effective date}. |

## 6. Questions for counsel or the DPO

1. **Who must get it.** DPA v1.0 (effective 1 December 2026) already names the three in Annex C. Must an academy that
   joined on v1.0 still get this notice, or only academies that joined before the list changed on 25 November? The
   code cannot tell which version an academy accepted, so the safe default is to notify every academy. Is that right?
2. **Already in use.** `packages/academorix/domain/src/processors.ts` marks Sentry and Expo push as `live`, and every
   push already passes through Google or Apple behind Expo, which is listed. Is a notice "before" the change still
   the right instrument, or should the notice say plainly that they are in use and are now named (paragraph B)?
   TO CONFIRM: the date Sentry first received production reports.
3. **Sentry and personal data.** Sentry receives no user, IP, screenshot or replay (ADR 0008). If it receives no
   Customer Personal Data at all, is it a sub-processor that needs this notice, or listed for transparency only?
4. **Google and Apple as sub-processors.** They act for Expo, which acts for us. Are they our sub-processors, Expo's
   sub-processors, or independent providers of the phone platforms? Does the answer change what the notice says?
5. **Locations.** Must the notice state where Google and Apple process the data? Neither location is stated in our
   DPA (CHANGES.md §10, item 16).
6. **Objection outcome.** If an academy objects and we cannot resolve it, "the affected part of the Service" would be
   push notifications (Google, Apple) or error reporting (Sentry). Can push be switched off for one academy? TO
   CONFIRM with the build lane before sending.
7. **Address for objections.** privacy@academorix.com (DPA §18, "Data protection") or legal@academorix.com (Terms,
   "Notices to us")? The draft uses privacy@ and accepts a reply to the email.

## 7. Steps after counsel's OK

1. Owner says "send" on ACA-2266.
2. Run `recipients.sql` on production; put the ids and the language in `notified-record.csv` (no names, no emails).
3. Publish the Trust Center line (section 5).
4. Send the email per academy in its language (section 3 or 4, with the chosen paragraph).
5. Fill `email_sent_at_utc` and the message id per row; record any objection and its outcome.
6. On the effective date, close ACA-2266 with the counts from `notified-record.csv`.
