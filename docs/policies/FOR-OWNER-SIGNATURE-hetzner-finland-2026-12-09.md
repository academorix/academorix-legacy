# For the owner's signature: hosting at Hetzner, Helsinki, Finland

9 December 2026 · ACA-4070 · Figentra Technologies FZ-LLC (Academorix)

**Status: SIGNED (D1 to D10, parts 1 to 12, as recommended), 9 Dec 2026. D11 signed separately (below).**

Signed by the owner in the CTO session chat, 9 Dec 2026 ~15:45Z: "yes do it" (asked: "Sign the Finland pack
(D1–D10)"). Applied on `production/hetzner` the same day (ACA-4070). The temporary hosting notice (part 13) is
not sent by this signature: it still needs its placeholders filled and the CTO's encryption point confirmed.

Owner ruling, 9 Dec 2026 (ACA-4070): Academorix production runs at Hetzner in Helsinki, Finland, as an interim
location while the AWS account (Milan, eu-south-1, signed 3 Dec) is blocked. Every public sentence about where data
is stored is a signed sentence, word for word. This pack holds every such sentence that must change, with the
current words and the proposed words in English and Arabic side by side.

Signature: signed by the owner in the CTO session chat, "yes do it". Date: 9 Dec 2026 ~15:45Z (all parts, D1 to D10).

---

## 0. Read this first

**What the current text is.**

- The Milan words the owner signed on 3 Dec (the interim EU hosting package, ACA-3137) sit on the branch
  `fix/aca-3137-eu-interim-texts-2026-12-03` (hub). In the copy read for this pack (last fetched 3 Dec 22:54 UTC;
  box 1 could not be reached today), that branch had **not** landed on `development`.
- `development` (and this worktree) still says **Google Cloud in Doha, Qatar** in the legal texts v1.0.4, the
  consents, the console notes and the website. Only the region display (`residency` namespace) and the interim entry
  in `data-regions.ts` name Milan there.
- So this pack replaces the **signed Milan sentences** (the "Now" column). The same keys carry the Doha words on
  `development`; the proposed Hetzner words replace those too, at the same keys, whichever branch lands first.

**How the words are built.**

- Provider: "Hetzner Online GmbH, a German company" in the legal texts, the sub-processor list and the notice. Short
  member lines say "Hetzner", as the signed Milan lines said "Amazon Web Services" (decision D9).
- Place: "Helsinki, Finland". Status: "for now" / "Active (temporary)", as signed for Milan.
- No cloud region code in public text. `eu-hel-1` is our own code; Hetzner calls the location `hel1` (decision D5).
- The Arabic keeps the brand and provider names in Latin letters, and keeps the digit style of the signed text it
  replaces (Eastern Arabic digits in the legal and consent texts).

**Count.** 137 sentences or labels: 87 in parts 1 to 10 (13 place words, 3 region display, 7 legal, 2
sub-processor, 5 consent, 1 AI notice, 5 product notes, 44 website, 4 help centre, 3 academy websites), 40 built
from the place words (part 11) and 10 console screenshot captions (part 12). Plus the hosting notice email (part
13), 10 version bumps (part 15) and 10 decisions (part 16).

---

## 1. The place words (one source, many pages)

These words feed most pages. Change them once and every page that reads them follows (part 11 lists each result).

### W1. `packages/academorix/domain/src/core/company-facts.ts`, `DATA_LOCATION`

| Field | Now (en) | Now (ar) | New (en) | New (ar) |
|---|---|---|---|---|
| `place` | Italy (Milan) | إيطاليا (ميلانو) | Finland (Helsinki) | فنلندا (هلسنكي) |
| `country` | Italy | إيطاليا | Finland | فنلندا |
| `short` | in Italy (Milan) | في إيطاليا (ميلانو) | in Finland (Helsinki) | في فنلندا (هلسنكي) |
| `outside` | outside Italy | خارج إيطاليا | outside Finland | خارج فنلندا |
| `label` | Stored in Italy (Milan) | مخزّنة في إيطاليا (ميلانو) | Stored in Finland (Helsinki) | مخزّنة في فنلندا (هلسنكي) |
| `long` | Academy data is stored in Italy (Milan), for now. It returns to the Gulf when service there resumes. | تُخزَّن بيانات الأكاديمية حالياً في إيطاليا (ميلانو)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. | Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |
| `processing` | unchanged | unchanged | unchanged | unchanged |

On `development` the same fields say "Qatar (Doha)" / «قطر (الدوحة)».

### W2. `data-regions.ts`, the `uae` region's `hosting` (console, phone, sign-up card, Ops)

| Field | | English | العربية |
|---|---|---|---|
| `name` | Now | Milan, Italy | ميلانو، إيطاليا |
| | New | Helsinki, Finland | هلسنكي، فنلندا |
| `stored` | Now | Data stored in Milan, Italy, for now | البيانات مخزّنة حالياً في ميلانو، إيطاليا |
| | New | Data stored in Helsinki, Finland, for now | البيانات مخزّنة حالياً في هلسنكي، فنلندا |
| `storedIn` | Now | data stored in Italy, for now | البيانات مخزّنة حالياً في إيطاليا |
| | New | data stored in Finland, for now | البيانات مخزّنة حالياً في فنلندا |

`country` becomes `FI`.

### W3. `data-regions.ts`, the interim entry `fi-helsinki` (already drafted in this worktree, unsigned)

| Field | | English | العربية |
|---|---|---|---|
| `note` | As drafted | Data stored in Helsinki, Finland (temporary) | البيانات مخزّنة في هلسنكي، فنلندا (مؤقتًا) |
| | New | Data stored in Helsinki, Finland (temporary) | البيانات مخزّنة في هلسنكي، فنلندا (مؤقتاً) |
| `stored` | New (as drafted) | Data stored in Helsinki, Finland | البيانات مخزّنة في هلسنكي، فنلندا |
| `storedIn` | New (as drafted) | data stored in Finland | البيانات مخزّنة في فنلندا |
| `label` | Operator label | EU (Finland) | الاتحاد الأوروبي (فنلندا) |

The only change to the draft: «مؤقتاً» spelled as in the signed Milan words. The `eu-milan` entry's words stay
as they are (they are shown only while a cell runs in Milan).

---

## 2. The region display (`residency` locale namespace)

`packages/academorix/domain/assets/lang/{en,ar}/residency.json`. Shown on /trust, in residency.json and on the Ops
banner.

### R1. New key `region.fi_helsinki`

| | English | العربية |
|---|---|---|
| New | European Union (Helsinki, Finland) | الاتحاد الأوروبي (هلسنكي، فنلندا) |

Replaces, as the active row, `region.eu_milan`: "European Union (Milan, Italy)" / «الاتحاد الأوروبي (ميلانو، إيطاليا)».

### R2. New key `city.fi_helsinki`

| | English | العربية |
|---|---|---|
| New | Helsinki | هلسنكي |

### R3. `fallback.line` (shown when a page cannot read where data is now)

| | English | العربية |
|---|---|---|
| Now | Academy data, including backups, is hosted with Amazon Web Services (AWS), in one location at a time. | تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، لدى Amazon Web Services (AWS)، في موقع واحد في كل مرة. |
| New | Academy data, including backups, is hosted in one location at a time. | تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، في موقع واحد في كل مرة. |

Why: this line must stay true whatever the current place is. With Hetzner now and AWS in the Gulf, it can no longer
name one provider.

The status words ("Active (temporary)", "Paused due to current circumstances") and the UAE, Bahrain and Saudi Arabia
labels stay as signed.

---

## 3. Legal texts: privacy notice, DPA, Terms (new version 1.0.6)

Source: `apps/academorix/docs/src/internal/policies/legal/v1.0.5/{privacy,dpa,terms}.{en,ar}.md` on the Milan branch,
rendered into `legal-v1.generated.ts` (en, ar) and the landing catalogue. Version 1.0.5 is a signed record and is
never edited, so the change is a new version, **1.0.6, material** (a new hosting provider and a new place). Each
version line reads "Version 1.0.6" / «الإصدار 1.0.6».

### G1. Summary bullet ("The short version"), privacy notice and DPA

| | English | العربية |
|---|---|---|
| Now | Academy data is hosted with Amazon Web Services. For now it is in Milan, Italy, because the Gulf locations are paused due to current circumstances. It returns to the Gulf when service resumes. | تُستضاف بيانات الأكاديميات لدى Amazon Web Services. وهي حالياً في ميلانو، إيطاليا، لأن المواقع الخليجية متوقّفة بسبب الظروف الراهنة، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Academy data is hosted with Hetzner Online GmbH, a German company. For now it is in Helsinki, Finland, because the Gulf locations are paused due to current circumstances. It returns to the Gulf when service resumes. | تُستضاف بيانات الأكاديميات لدى Hetzner Online GmbH، وهي شركة ألمانية. وهي حالياً في هلسنكي، فنلندا، لأن المواقع الخليجية متوقّفة بسبب الظروف الراهنة، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |

### G2. Hosting paragraph, opening (privacy section 10)

| | English | العربية |
|---|---|---|
| Now | Academy data, including backups, is hosted with Amazon Web Services (AWS), in one location at a time. Backups are kept in the same location as the data. On 3 December 2026, the locations and their status are: | تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، لدى Amazon Web Services (AWS)، في موقع واحد في كل مرة، وتُحفظ النسخ الاحتياطية في الموقع نفسه الذي تُحفظ فيه البيانات. وفي ٣ ديسمبر ٢٠٢٦، كانت المواقع وحالاتها كما يلي: |
| New | Academy data, including backups, is hosted in one location at a time. Backups are kept in the same location as the data. On 9 December 2026, the locations, their providers and their status are: | تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، في موقع واحد في كل مرة، وتُحفظ النسخ الاحتياطية في الموقع نفسه الذي تُحفظ فيه البيانات. وفي ٩ ديسمبر ٢٠٢٦، كانت المواقع ومزوّدوها وحالاتها كما يلي: |

The date is the day the owner signs.

### G3. Hosting paragraph, opening (DPA section 8)

| | English | العربية |
|---|---|---|
| Now | Customer Personal Data, including backups, is hosted with Amazon Web Services (AWS), in one location at a time. Backups are kept in the same location as the data. On 3 December 2026, the locations and their status are: | تُستضاف البيانات الشخصية للعميل، بما فيها النسخ الاحتياطية، لدى Amazon Web Services (AWS)، في موقع واحد في كل مرة، وتُحفظ النسخ الاحتياطية في الموقع نفسه الذي تُحفظ فيه البيانات. وفي ٣ ديسمبر ٢٠٢٦، كانت المواقع وحالاتها كما يلي: |
| New | Customer Personal Data, including backups, is hosted in one location at a time. Backups are kept in the same location as the data. On 9 December 2026, the locations, their providers and their status are: | تُستضاف البيانات الشخصية للعميل، بما فيها النسخ الاحتياطية، في موقع واحد في كل مرة، وتُحفظ النسخ الاحتياطية في الموقع نفسه الذي تُحفظ فيه البيانات. وفي ٩ ديسمبر ٢٠٢٦، كانت المواقع ومزوّدوها وحالاتها كما يلي: |

### G4. Location list, active row (privacy section 10 and DPA section 8)

| | English | العربية |
|---|---|---|
| Now | European Union: Milan, Italy (AWS region eu-south-1) — Active (temporary). | الاتحاد الأوروبي: ميلانو، إيطاليا (منطقة AWS eu-south-1) — نشِط (مؤقتاً). |
| New | European Union: Helsinki, Finland (Hetzner Online GmbH) — Active (temporary). | الاتحاد الأوروبي: هلسنكي، فنلندا (Hetzner Online GmbH) — نشِط (مؤقتاً). |

The Milan row is removed (decision D2). The UAE, Bahrain and Saudi Arabia rows stay word for word: they already name
AWS and their regions, and their status is unchanged.

### G5. "Home locations" paragraph (privacy section 10; DPA section 8 says "Customer Personal Data")

| | English | العربية |
|---|---|---|
| Now | Our home locations are in the Gulf. We use the location in Italy only while no Gulf location can be used because of a provider outage or the impairment of a region. When service resumes in the Gulf, we move academy data back to a Gulf location. The current status of each location is shown on our Trust page. When it changes, we update it there and tell academies in writing. | مواقعنا الأساسية في الخليج، ولا نستخدم الموقع في إيطاليا إلا ما دام تعذّر استخدام أي موقع خليجي بسبب انقطاع لدى المزوّد أو خلل في إحدى المناطق. وحين تُستأنف الخدمة في الخليج، نعيد بيانات الأكاديميات إلى موقع خليجي. وتُعرض الحالة الراهنة لكل موقع في صفحة الثقة لدينا، وعند تغيّرها نحدّثها هناك ونُبلغ الأكاديميات كتابياً. |
| New | Our home locations are in the Gulf. We use the location in Finland only while no Gulf location can be used because of a provider outage or the impairment of a region. When service resumes in the Gulf, we move academy data back to a Gulf location. The current status of each location is shown on our Trust page. When it changes, we update it there and tell academies in writing. | مواقعنا الأساسية في الخليج، ولا نستخدم الموقع في فنلندا إلا ما دام تعذّر استخدام أي موقع خليجي بسبب انقطاع لدى المزوّد أو خلل في إحدى المناطق. وحين تُستأنف الخدمة في الخليج، نعيد بيانات الأكاديميات إلى موقع خليجي. وتُعرض الحالة الراهنة لكل موقع في صفحة الثقة لدينا، وعند تغيّرها نحدّثها هناك ونُبلغ الأكاديميات كتابياً. |

The DPA version is the same with "Customer Personal Data" / «البيانات الشخصية للعميل» in place of "academy data".

### G6. Transfers paragraph (privacy section 10)

| | English | العربية |
|---|---|---|
| Now | Wherever it is hosted, academy data may be stored outside the academy's own country. Today it is stored in Italy, outside the UAE and Saudi Arabia. We rely on these safeguards: Italy is in the European Union, which has its own law protecting personal data; our contract with AWS binds AWS to process the data only on our instructions and to keep it secure; and each academy instructs us, in its agreement with us, to host its data in the locations above. | أينما استُضيفت بيانات الأكاديمية، فقد تُخزَّن خارج بلد الأكاديمية نفسه، وهي اليوم مخزّنة في إيطاليا، أي خارج الإمارات والمملكة العربية السعودية. ونعتمد في ذلك على الضمانات التالية: إيطاليا دولة في الاتحاد الأوروبي الذي له قانونه الخاص بحماية البيانات الشخصية؛ وعقدنا مع AWS يُلزمها بألا تعالج البيانات إلا وفق تعليماتنا وبأن تحافظ على أمنها؛ وكل أكاديمية تُوجّهنا، في اتفاقها معنا، إلى استضافة بياناتها في المواقع المذكورة أعلاه. |
| New | Wherever it is hosted, academy data may be stored outside the academy's own country. Today it is stored in Finland, outside the UAE and Saudi Arabia. We rely on these safeguards: Finland is in the European Union, which has its own law protecting personal data; our contract with Hetzner binds Hetzner to process the data only on our instructions and to keep it secure; and each academy instructs us, in its agreement with us, to host its data in the locations above. | أينما استُضيفت بيانات الأكاديمية، فقد تُخزَّن خارج بلد الأكاديمية نفسه، وهي اليوم مخزّنة في فنلندا، أي خارج الإمارات والمملكة العربية السعودية. ونعتمد في ذلك على الضمانات التالية: فنلندا دولة في الاتحاد الأوروبي الذي له قانونه الخاص بحماية البيانات الشخصية؛ وعقدنا مع Hetzner يُلزمها بألا تعالج البيانات إلا وفق تعليماتنا وبأن تحافظ على أمنها؛ وكل أكاديمية تُوجّهنا، في اتفاقها معنا، إلى استضافة بياناتها في المواقع المذكورة أعلاه. |

The "contract binds Hetzner" sentence is true only once Hetzner's data processing agreement is accepted on our
Hetzner account (decision D8).

### G7. Terms, section 12

| | English | العربية |
|---|---|---|
| Now | Customer Data, including backups, is hosted with Amazon Web Services, in the locations and with the status set out in section 8 of the DPA. | تُستضاف بيانات العميل، بما فيها النسخ الاحتياطية، لدى Amazon Web Services، في المواقع وبالحالات المبيّنة في البند ٨ من اتفاقية معالجة البيانات. |
| New | Customer Data, including backups, is hosted in the locations, with the providers and with the status set out in section 8 of the DPA. | تُستضاف بيانات العميل، بما فيها النسخ الاحتياطية، في المواقع ولدى المزوّدين وبالحالات المبيّنة في البند ٨ من اتفاقية معالجة البيانات. |

The other sentences of these sections (14 days' notice, 72 hours after a forced move, deletion within 90 days, the
academy's instruction, the "some sub-processors" paragraph) stay word for word.

---

## 4. Sub-processors

### P1. New line: Hetzner (privacy section 8 list says "section 10"; DPA Annex C says "section 8")

| | English | العربية |
|---|---|---|
| New | Hetzner Online GmbH (Germany) — application hosting, databases, file storage and backups, in Helsinki, Finland, with the status set out in section 10. | Hetzner Online GmbH (ألمانيا) — استضافة التطبيق، وقواعد البيانات، وتخزين الملفات، والنسخ الاحتياطية، في هلسنكي، فنلندا، وبالحالة المبيّنة في البند ١٠. |

### P2. The AWS hosting line

| | English | العربية |
|---|---|---|
| Now | Amazon Web Services — application hosting, databases, file storage and backups, in the locations and with the status set out in section 10. | Amazon Web Services — استضافة التطبيق، وقواعد البيانات، وتخزين الملفات، والنسخ الاحتياطية، في المواقع وبالحالات المبيّنة في البند ١٠. |
| New | Amazon Web Services — application hosting, databases, file storage and backups in our Gulf locations, which are paused due to current circumstances (section 10). It holds no academy data while they are paused. | Amazon Web Services — استضافة التطبيق، وقواعد البيانات، وتخزين الملفات، والنسخ الاحتياطية في مواقعنا الخليجية، المتوقّفة بسبب الظروف الراهنة (البند ١٠). ولا تحتفظ بأي بيانات للأكاديميات ما دامت متوقّفة. |

If Milan ever held academy data (D2), add: "It also holds the copies in Milan, Italy, until we delete them, within
90 days after the move to Helsinki." / «وتحتفظ أيضاً بالنسخ المحفوظة في ميلانو، إيطاليا، إلى أن نحذفها خلال ٩٠ يوماً
من النقل إلى هلسنكي.»

### P3. Amazon Bedrock line: unchanged

"Amazon Web Services (Amazon Bedrock) — Academorix AI ... Processed in the EU (Sweden); not used to train AI models."
stays word for word. The code still names Bedrock in `eu-north-1` (`processors.ts`, `ai.bedrock.region`). AWS stays a
sub-processor for Bedrock, for Amazon Textract (off) and for the paused Gulf locations. See D7: Bedrock cannot run
from the Hetzner host as built.

### P4. Where the list changes

| Place | Change |
|---|---|
| Privacy notice section 8 and DPA Annex C (en, ar), v1.0.6 | P1 added first; P2 replaces the AWS hosting line; P3 unchanged |
| `apps/academorix/docs/src/internal/policies/sub-processors.md` | New row: Hetzner Online GmbH, hosting, databases, file storage, backups, all Customer Personal Data, Helsinki, Finland, its data processing agreement; amendment 12 recording this change |
| `packages/academorix/domain/src/core/platform/processors.ts` | New `hetzner` row (storage, "Where the academy's data lives", location Helsinki, Finland); the `aws` row's note: the paused Gulf locations only |
| /trust providers table (`docs/land/trust.constant.ts`, "Core infrastructure") | S35 below |
| /safety providers table, row "Application hosting, databases, file storage and backups" | Provider "Amazon Web Services (AWS)" becomes "Hetzner Online GmbH" (en and ar) |
| /trust "Our providers, by name" tiles | Add "Hetzner"; keep "Amazon Web Services" (Bedrock) |
| Academy websites' provider rows (`services/sites/website`, migration 14) | K3 below |

**Notice duty.** DPA section 7 promises 30 days' notice before a new sub-processor, and section 8 allows a forced
move with notice within 72 hours. Which one applies to Hetzner is decision D3.

---

## 5. Consent texts (apps; en and ar catalogues, `packages/figentra/i18n/assets/lang/{en,ar}.json`)

Only the hosting sentence changes in each. The rest of every text stays word for word.

### C1. Video analysis consent

Keys: `mobile.safety.consentKind.video_analysis.description`, `mobile.safety.consentKind.video_analysis.descriptionSelf`.

| | English | العربية |
|---|---|---|
| Now | Video is hosted on Amazon Web Services in Milan, Italy, for now. It returns to the Gulf when service there resumes. | يُستضاف الفيديو حالياً على Amazon Web Services في ميلانو، إيطاليا، ويعود إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Video is hosted with Hetzner in Helsinki, Finland, for now. It returns to the Gulf when service there resumes. | يُستضاف الفيديو حالياً لدى Hetzner في هلسنكي، فنلندا، ويعود إلى الخليج حين تُستأنف الخدمة فيه. |

### C2. Skills challenges consent

Keys: `console.care.safety.kit.consentKindDescription.skills_challenges`,
`mobile.safety.consentKind.skills_challenges.description`, `mobile.safety.consentKind.skills_challenges.descriptionSelf`.

| | English | العربية |
|---|---|---|
| Now | Clips are hosted on Amazon Web Services in Milan, Italy, for now. They return to the Gulf when service there resumes. | تُستضاف المقاطع حالياً على Amazon Web Services في ميلانو، إيطاليا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Clips are hosted with Hetzner in Helsinki, Finland, for now. They return to the Gulf when service there resumes. | تُستضاف المقاطع حالياً لدى Hetzner في هلسنكي، فنلندا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |

### C3. Trial video consent

Keys: `console.trialVideo.consent.text.guardian`, `console.trialVideo.consent.text.trialist`.

| | English | العربية |
|---|---|---|
| Now | Video is hosted on Amazon Web Services in Milan, Italy, for now, and raw video is deleted 30 days after upload. | يُستضاف الفيديو حالياً على Amazon Web Services في ميلانو، إيطاليا، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. |
| New | Video is hosted with Hetzner in Helsinki, Finland, for now, and raw video is deleted 30 days after upload. | يُستضاف الفيديو حالياً لدى Hetzner في هلسنكي، فنلندا، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. |

### C4. AI consent (family and adult athlete)

Keys: `mobile.safety.consentKind.ai.description`, `mobile.safety.consentKind.ai.descriptionSelf`.

| | English | العربية |
|---|---|---|
| Now | The data itself is hosted on Amazon Web Services in Milan, Italy, for now. | وتُستضاف البيانات نفسها حالياً على Amazon Web Services في ميلانو، إيطاليا. |
| New | The data itself is hosted with Hetzner in Helsinki, Finland, for now. | وتُستضاف البيانات نفسها حالياً لدى Hetzner في هلسنكي، فنلندا. |

### C5. First-use family consent, storage point

Key: `familyConsent.point.storage.body`. The processing point (`familyConsent.point.processing.body`) names no hosting
place and stays.

| | English | العربية |
|---|---|---|
| Now | Your data is stored in Milan, Italy, for now. It returns to the Gulf when service there resumes. | تُخزَّن بياناتك حالياً في ميلانو، إيطاليا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Your data is stored in Helsinki, Finland, for now. It returns to the Gulf when service there resumes. | تُخزَّن بياناتك حالياً في هلسنكي، فنلندا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |

The community video consent names Cloudflare's network only, no hosting place: no change, no new version.

---

## 6. The academy AI notice (accepted by an owner or admin)

### A1. `console.assistant.notice.to`, the hosting sentence

| | English | العربية |
|---|---|---|
| Now | To whom: The data itself is hosted on Amazon Web Services in Milan, Italy, for now. | إلى من: وتُستضاف البيانات نفسها حالياً على Amazon Web Services في ميلانو، إيطاليا. |
| New | To whom: The data itself is hosted with Hetzner in Helsinki, Finland, for now. | إلى من: وتُستضاف البيانات نفسها حالياً لدى Hetzner في هلسنكي، فنلندا. |

The rest of the line (Anthropic in the United States, Amazon Bedrock in the EU, Sweden, no training) stays.

---

## 7. Product notes in the console and the app (not consents)

### U1. Where video is kept

Keys: `console.video.processedIn.body`, `mobile.video.processedIn.body`.

| | English | العربية |
|---|---|---|
| Now | Video is hosted on Amazon Web Services in Milan, Italy, for now. It returns to the Gulf when service there resumes. Only a temporary copy is sent for analysis, and it is deleted when the analysis ends. | يُستضاف الفيديو حالياً على Amazon Web Services في ميلانو، إيطاليا، ويعود إلى الخليج حين تُستأنف الخدمة فيه. تُرسَل نسخة مؤقتة فقط للتحليل، وتُحذف عند انتهاء التحليل. |
| New | Video is hosted with Hetzner in Helsinki, Finland, for now. It returns to the Gulf when service there resumes. Only a temporary copy is sent for analysis, and it is deleted when the analysis ends. | يُستضاف الفيديو حالياً لدى Hetzner في هلسنكي، فنلندا، ويعود إلى الخليج حين تُستأنف الخدمة فيه. تُرسَل نسخة مؤقتة فقط للتحليل، وتُحذف عند انتهاء التحليل. |

### U2. Match highlights privacy note

Key: `console.video.highlights.privacyNote`.

| | English | العربية |
|---|---|---|
| Now | Clips are cut from the private match video. Video is hosted on Amazon Web Services in Milan, Italy, for now. It returns to the Gulf when service there resumes. Players are found by shirt number, never by face, and the sound is removed. | تُقتطع المقاطع من فيديو المباراة الخاص. يُستضاف الفيديو حالياً على Amazon Web Services في ميلانو، إيطاليا، ويعود إلى الخليج حين تُستأنف الخدمة فيه. يُتعرَّف على اللاعبين برقم القميص، لا بالوجه أبدًا، ويُزال الصوت. |
| New | Clips are cut from the private match video. Video is hosted with Hetzner in Helsinki, Finland, for now. It returns to the Gulf when service there resumes. Players are found by shirt number, never by face, and the sound is removed. | تُقتطع المقاطع من فيديو المباراة الخاص. يُستضاف الفيديو حالياً لدى Hetzner في هلسنكي، فنلندا، ويعود إلى الخليج حين تُستأنف الخدمة فيه. يُتعرَّف على اللاعبين برقم القميص، لا بالوجه أبدًا، ويُزال الصوت. |

### U3. Trial video upload help

Key: `console.trialVideo.uploadHelp`.

| | English | العربية |
|---|---|---|
| Now | One video of the whole session, MP4 or MOV. It goes straight to private storage and is analysed on our own models; no outside AI sees it. Video is hosted on Amazon Web Services in Milan, Italy, for now, and raw video is deleted 30 days after upload. | فيديو واحد للحصة كاملة بصيغة MP4 أو MOV. يذهب مباشرة إلى تخزين خاص ويُحلَّل بنماذجنا الخاصة؛ ولا يراه أي ذكاء اصطناعي خارجي. يُستضاف الفيديو حالياً على Amazon Web Services في ميلانو، إيطاليا، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. |
| New | One video of the whole session, MP4 or MOV. It goes straight to private storage and is analysed on our own models; no outside AI sees it. Video is hosted with Hetzner in Helsinki, Finland, for now, and raw video is deleted 30 days after upload. | فيديو واحد للحصة كاملة بصيغة MP4 أو MOV. يذهب مباشرة إلى تخزين خاص ويُحلَّل بنماذجنا الخاصة؛ ولا يراه أي ذكاء اصطناعي خارجي. يُستضاف الفيديو حالياً لدى Hetzner في هلسنكي، فنلندا، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. |

### U4. How skills are counted

Keys: `console.skills.howNote`, `mobile.skills.howNote`.

| | English | العربية |
|---|---|---|
| Now | Counted by the video worker from body points and the ball, never by face or voice. Clips are hosted on Amazon Web Services in Milan, Italy, for now. They return to the Gulf when service there resumes. | يعدّها نظام تحليل الفيديو من نقاط الجسم والكرة، وليس من الوجه أو الصوت أبدًا. تُستضاف المقاطع حالياً على Amazon Web Services في ميلانو، إيطاليا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Counted by the video worker from body points and the ball, never by face or voice. Clips are hosted with Hetzner in Helsinki, Finland, for now. They return to the Gulf when service there resumes. | يعدّها نظام تحليل الفيديو من نقاط الجسم والكرة، وليس من الوجه أو الصوت أبدًا. تُستضاف المقاطع حالياً لدى Hetzner في هلسنكي، فنلندا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |

### U5. Privacy settings, region helper

Key: `console.settings.privacy.regionHelper`.

| | English | العربية |
|---|---|---|
| Now | Set when the academy was created. Your data is stored in Milan, Italy, for now. It returns to the Gulf when service there resumes. | حُدِّد عند إنشاء الأكاديمية. تُخزَّن بياناتك حالياً في ميلانو، إيطاليا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Set when the academy was created. Your data is stored in Helsinki, Finland, for now. It returns to the Gulf when service there resumes. | حُدِّد عند إنشاء الأكاديمية. تُخزَّن بياناتك حالياً في هلسنكي، فنلندا، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |

---

## 8. Website (academorix.com) and the Trust pages

English source: `apps/academorix/landing/src/constants/marketing/content/docs/land/*.constant.ts` (and `docs/*.constant.ts`).
Arabic: the matching `content/ar/**` dictionaries and `public/i18n/ar.json`. Labels used in several places are listed
once, with every place.

### S1. "Hosted in Milan, Italy, for now"

Where: company (chip, team value), roles (trust title), safety (title, chip), orgs (`STORED`, title), trust (chip,
label), ai (`sf-store` chip), OG image words (`og/words.function.ts`), CMS field hint (`cms/.../trust.constant.ts`).

| | English | العربية |
|---|---|---|
| Now | Hosted in Milan, Italy, for now | مستضافة حالياً في ميلانو، إيطاليا |
| New | Hosted in Helsinki, Finland, for now | مستضافة حالياً في هلسنكي، فنلندا |

### S2. "Personal data hosted in Milan, Italy, for now"

Where: shell (footer), home (`residency`), ai (chips), company (title), tours-grow.

| | English | العربية |
|---|---|---|
| Now | Personal data hosted in Milan, Italy, for now | البيانات الشخصية مستضافة حالياً في ميلانو، إيطاليا |
| New | Personal data hosted in Helsinki, Finland, for now | البيانات الشخصية مستضافة حالياً في هلسنكي، فنلندا |

### S3. platform

| | English | العربية |
|---|---|---|
| Now | Data hosted in Milan, Italy, for now | البيانات مستضافة حالياً في ميلانو، إيطاليا |
| New | Data hosted in Helsinki, Finland, for now | البيانات مستضافة حالياً في هلسنكي، فنلندا |

### S4. platform

| | English | العربية |
|---|---|---|
| Now | Personal data hosted in Milan, Italy, for now. See where each kind of data lives. | البيانات الشخصية مستضافة حالياً في ميلانو، إيطاليا. اطّلع على مكان حفظ كل نوع من البيانات. |
| New | Personal data hosted in Helsinki, Finland, for now. See where each kind of data lives. | البيانات الشخصية مستضافة حالياً في هلسنكي، فنلندا. اطّلع على مكان حفظ كل نوع من البيانات. |

### S5. ai

| | English | العربية |
|---|---|---|
| Now | Hosted in Milan, Italy, for now, with AI processed in the United States or the European Union | مستضافة حالياً في ميلانو، إيطاليا، ومعالجة الذكاء الاصطناعي في الولايات المتحدة أو الاتحاد الأوروبي |
| New | Hosted in Helsinki, Finland, for now, with AI processed in the United States or the European Union | مستضافة حالياً في هلسنكي، فنلندا، ومعالجة الذكاء الاصطناعي في الولايات المتحدة أو الاتحاد الأوروبي |

### S6. ai, map place name

| | English | العربية |
|---|---|---|
| Now | Milan, Italy (Amazon Web Services) | ميلانو، إيطاليا (Amazon Web Services) |
| New | Helsinki, Finland (Hetzner) | هلسنكي، فنلندا (Hetzner) |

### S7. ai, FAQ answer

| | English | العربية |
|---|---|---|
| Now | No. Your data is hosted on Amazon Web Services in Milan, Italy. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. Only the questions and the records needed to answer them are sent, and contact details and ID numbers are removed first. | لا. بياناتك مستضافة على Amazon Web Services في ميلانو، إيطاليا. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. ولا يُرسَل إلا الأسئلة والسجلات اللازمة للإجابة عنها، بعد إزالة بيانات التواصل وأرقام الهوية. |
| New | No. Your data is hosted with Hetzner in Helsinki, Finland. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. Only the questions and the records needed to answer them are sent, and contact details and ID numbers are removed first. | لا. بياناتك مستضافة لدى Hetzner في هلسنكي، فنلندا. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. ولا يُرسَل إلا الأسئلة والسجلات اللازمة للإجابة عنها، بعد إزالة بيانات التواصل وأرقام الهوية. |

### S8. company, map caption

| | English | العربية |
|---|---|---|
| Now | Map from Milan, Italy, where academy data is stored, to our office in Dubai. | خريطة من ميلانو بإيطاليا، حيث تُخزَّن بيانات الأكاديميات، إلى مكتبنا في دبي. |
| New | Map from Helsinki, Finland, where academy data is stored, to our office in Dubai. | خريطة من هلسنكي بفنلندا، حيث تُخزَّن بيانات الأكاديميات، إلى مكتبنا في دبي. |

### S9. company, map pin label and the "Where data is hosted" value

| | English | العربية |
|---|---|---|
| Now | Milan, Italy | ميلانو، إيطاليا |
| New | Helsinki, Finland | هلسنكي، فنلندا |

The flag beside the value changes from IT to FI.

### S10. flows (status page note)

| | English | العربية |
|---|---|---|
| Now | Every academy's personal data is hosted on Amazon Web Services in Milan, Italy (eu-south-1), for now. Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic). | تُستضاف البيانات الشخصية لكل أكاديمية حالياً على Amazon Web Services في ميلانو، إيطاليا (eu-south-1). تعالج بعض الميزات البيانات في أماكن أخرى أيضاً: ميزات الذكاء الاصطناعي في السويد (Amazon Bedrock) والولايات المتحدة (Anthropic). |
| New | Every academy's personal data is hosted with Hetzner in Helsinki, Finland, for now. Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic). | تُستضاف البيانات الشخصية لكل أكاديمية حالياً لدى Hetzner في هلسنكي، فنلندا. تعالج بعض الميزات البيانات في أماكن أخرى أيضاً: ميزات الذكاء الاصطناعي في السويد (Amazon Bedrock) والولايات المتحدة (Anthropic). |

### S11. founding, title

| | English | العربية |
|---|---|---|
| Now | Your data in Milan, Italy, for now | بياناتك حالياً في ميلانو، إيطاليا |
| New | Your data in Helsinki, Finland, for now | بياناتك حالياً في هلسنكي، فنلندا |

### S12. founding, body (first sentence; the 14-day and 72-hour sentences stay)

| | English | العربية |
|---|---|---|
| Now | Your academy's records, files and backups are hosted on Amazon Web Services in Milan, Italy, like every academy's. | تُستضاف سجلات أكاديميتك وملفاتها ونسخها الاحتياطية على Amazon Web Services في ميلانو، إيطاليا، مثل كل الأكاديميات. |
| New | Your academy's records, files and backups are hosted with Hetzner in Helsinki, Finland, like every academy's. | تُستضاف سجلات أكاديميتك وملفاتها ونسخها الاحتياطية لدى Hetzner في هلسنكي، فنلندا، مثل كل الأكاديميات. |

### S13. orgs, title

| | English | العربية |
|---|---|---|
| Now | Data in Milan, Italy, for now | البيانات حالياً في ميلانو، إيطاليا |
| New | Data in Helsinki, Finland, for now | البيانات حالياً في هلسنكي، فنلندا |

### S14. orgs, picture description

| | English | العربية |
|---|---|---|
| Now | Where your data is kept, checked today: records, files and video, backups and website form entries in Italy; the Assistant, when on, in the US or EU | أين تُحفظ بياناتك، تم التحقق اليوم: السجلات والملفات والفيديو والنسخ الاحتياطية وإدخالات نماذج الموقع في إيطاليا؛ والمساعد، عند تشغيله، في الولايات المتحدة أو الاتحاد الأوروبي |
| New | Where your data is kept, checked today: records, files and video, backups and website form entries in Finland; the Assistant, when on, in the US or EU | أين تُحفظ بياناتك، تم التحقق اليوم: السجلات والملفات والفيديو والنسخ الاحتياطية وإدخالات نماذج الموقع في فنلندا؛ والمساعد، عند تشغيله، في الولايات المتحدة أو الاتحاد الأوروبي |

### S15. orgs, `whereNote`

| | English | العربية |
|---|---|---|
| Now | Amazon Web Services eu-south-1 | Amazon Web Services eu-south-1 |
| New | Hetzner, Helsinki, Finland | Hetzner، هلسنكي، فنلندا |

### S16. roles (medical)

| | English | العربية |
|---|---|---|
| Now | Personal data, health records included, is hosted on Amazon Web Services in Milan, Italy. | تُستضاف البيانات الشخصية، ومنها السجلات الصحية، على Amazon Web Services في ميلانو، إيطاليا. |
| New | Personal data, health records included, is hosted with Hetzner in Helsinki, Finland. | تُستضاف البيانات الشخصية، ومنها السجلات الصحية، لدى Hetzner في هلسنكي، فنلندا. |

### S17. roles (medical FAQ)

| | English | العربية |
|---|---|---|
| Now | Personal data, health records included, is hosted on Amazon Web Services in Milan, Italy, for now. Health records are never sent to Academorix AI. | تُستضاف البيانات الشخصية، ومنها السجلات الصحية، حالياً على Amazon Web Services في ميلانو، إيطاليا. ولا تُرسَل السجلات الصحية إلى أكاديموريكس AI أبداً. |
| New | Personal data, health records included, is hosted with Hetzner in Helsinki, Finland, for now. Health records are never sent to Academorix AI. | تُستضاف البيانات الشخصية، ومنها السجلات الصحية، حالياً لدى Hetzner في هلسنكي، فنلندا. ولا تُرسَل السجلات الصحية إلى أكاديموريكس AI أبداً. |

### S18. roles (families FAQ)

| | English | العربية |
|---|---|---|
| Now | Personal data is hosted on Amazon Web Services in Milan, Italy. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. Your child's data goes to AI only with your consent. | تُستضاف البيانات الشخصية على Amazon Web Services في ميلانو، إيطاليا. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. ولا تصل بيانات طفلك إلى الذكاء الاصطناعي إلا بموافقتك. |
| New | Personal data is hosted with Hetzner in Helsinki, Finland. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. Your child's data goes to AI only with your consent. | تُستضاف البيانات الشخصية لدى Hetzner في هلسنكي، فنلندا. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. ولا تصل بيانات طفلك إلى الذكاء الاصطناعي إلا بموافقتك. |

### S19. roles (schools)

| | English | العربية |
|---|---|---|
| Now | Pupil data stays minimal: first name, class and medical notes where needed. Access is logged, and personal data is hosted on Amazon Web Services in Milan, Italy. | تبقى بيانات التلاميذ في حدها الأدنى: الاسم الأول والفصل والملاحظات الطبية عند الحاجة. يُسجَّل الاطلاع، وتُستضاف البيانات الشخصية على Amazon Web Services في ميلانو، إيطاليا. |
| New | Pupil data stays minimal: first name, class and medical notes where needed. Access is logged, and personal data is hosted with Hetzner in Helsinki, Finland. | تبقى بيانات التلاميذ في حدها الأدنى: الاسم الأول والفصل والملاحظات الطبية عند الحاجة. يُسجَّل الاطلاع، وتُستضاف البيانات الشخصية لدى Hetzner في هلسنكي، فنلندا. |

### S20. roles (FAQ)

| | English | العربية |
|---|---|---|
| Now | Personal data is hosted on Amazon Web Services in Milan, Italy. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. | تُستضاف البيانات الشخصية على Amazon Web Services في ميلانو، إيطاليا. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. |
| New | Personal data is hosted with Hetzner in Helsinki, Finland. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. | تُستضاف البيانات الشخصية لدى Hetzner في هلسنكي، فنلندا. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. |

### S21. safety, lede

| | English | العربية |
|---|---|---|
| Now | Pickup by one-time code, photo consent checked before sharing, verified coaches, ratio guard and an access log families read. Personal data is hosted in Milan, Italy, for now. | الاستلام برمز لمرة واحدة، وموافقة الصور تُفحص قبل أي مشاركة، ومدربون موثقون، وحارس للنسب، وسجل وصول تقرؤه العائلات. البيانات الشخصية مستضافة حالياً في ميلانو، إيطاليا. |
| New | Pickup by one-time code, photo consent checked before sharing, verified coaches, ratio guard and an access log families read. Personal data is hosted in Helsinki, Finland, for now. | الاستلام برمز لمرة واحدة، وموافقة الصور تُفحص قبل أي مشاركة، ومدربون موثقون، وحارس للنسب، وسجل وصول تقرؤه العائلات. البيانات الشخصية مستضافة حالياً في هلسنكي، فنلندا. |

### S22. safety, child record

| | English | العربية |
|---|---|---|
| Now | A child's record holds what the academy needs to run a session safely, and nothing it doesn't. Personal data is hosted on Amazon Web Services in Milan, Italy, it never feeds analytics, and families can take it or erase it. | سجل الطفل يحمل ما تحتاجه الأكاديمية لإدارة الحصة بأمان، ولا شيء غيره. البيانات الشخصية مستضافة على Amazon Web Services في ميلانو، إيطاليا، ولا تغذي التحليلات أبداً، ويمكن للعائلات أخذها أو محوها. |
| New | A child's record holds what the academy needs to run a session safely, and nothing it doesn't. Personal data is hosted with Hetzner in Helsinki, Finland, it never feeds analytics, and families can take it or erase it. | سجل الطفل يحمل ما تحتاجه الأكاديمية لإدارة الحصة بأمان، ولا شيء غيره. البيانات الشخصية مستضافة لدى Hetzner في هلسنكي، فنلندا، ولا تغذي التحليلات أبداً، ويمكن للعائلات أخذها أو محوها. |

### S23. Flag label (shell, demo)

| | English | العربية |
|---|---|---|
| Now | Flag of Italy | علم إيطاليا |
| New | Flag of Finland | علم فنلندا |

### S24. trust, map description

| | English | العربية |
|---|---|---|
| Now | A map of where data lives and who touches it: the academy's records are hosted on Amazon Web Services in Milan, Italy; families, coaches, medical staff, academy staff and Academorix support read them within their role; Resend, Twilio and PostHog help run the service; Anthropic (United States) processes Assistant questions only when it is on | خريطة توضح أين تعيش البيانات ومن يصل إليها: سجلات الأكاديمية مستضافة على Amazon Web Services في ميلانو، إيطاليا؛ والعائلات والمدربون والطاقم الطبي وموظفو الأكاديمية ودعم أكاديموريكس يقرؤونها ضمن أدوارهم؛ وتساعد Resend وTwilio وPostHog في تشغيل الخدمة؛ وتعالج Anthropic (الولايات المتحدة) أسئلة المساعد فقط حين يكون مفعلا |
| New | A map of where data lives and who touches it: the academy's records are hosted with Hetzner in Helsinki, Finland; families, coaches, medical staff, academy staff and Academorix support read them within their role; Resend, Twilio and PostHog help run the service; Anthropic (United States) processes Assistant questions only when it is on | خريطة توضح أين تعيش البيانات ومن يصل إليها: سجلات الأكاديمية مستضافة لدى Hetzner في هلسنكي، فنلندا؛ والعائلات والمدربون والطاقم الطبي وموظفو الأكاديمية ودعم أكاديموريكس يقرؤونها ضمن أدوارهم؛ وتساعد Resend وTwilio وPostHog في تشغيل الخدمة؛ وتعالج Anthropic (الولايات المتحدة) أسئلة المساعد فقط حين يكون مفعلا |

### S25. trust, card body

| | English | العربية |
|---|---|---|
| Now | Records, files, photos, video and backups. Amazon Web Services, Milan, Italy (eu-south-1). | السجلات والملفات والصور والفيديو والنسخ الاحتياطية. Amazon Web Services، ميلانو، إيطاليا (eu-south-1). |
| New | Records, files, photos, video and backups. Hetzner, Helsinki, Finland. | السجلات والملفات والصور والفيديو والنسخ الاحتياطية. Hetzner، هلسنكي، فنلندا. |

### S26. trust, flow step

| | English | العربية |
|---|---|---|
| Now | What you enter is hosted on Amazon Web Services in Milan, Italy, for now | ما تدخله يُستضاف حالياً على Amazon Web Services في ميلانو، إيطاليا |
| New | What you enter is hosted with Hetzner in Helsinki, Finland, for now | ما تدخله يُستضاف حالياً لدى Hetzner في هلسنكي، فنلندا |

### S27. trust, stored line

| | English | العربية |
|---|---|---|
| Now | Hosted in Milan, Italy, for now: records, files, backups | مستضافة حالياً في ميلانو، إيطاليا: السجلات والملفات والنسخ الاحتياطية |
| New | Hosted in Helsinki, Finland, for now: records, files, backups | مستضافة حالياً في هلسنكي، فنلندا: السجلات والملفات والنسخ الاحتياطية |

### S28. trust, stored line (data residency page)

| | English | العربية |
|---|---|---|
| Now | Hosted in Milan, Italy, for now: records, files, video, backups and logs | مستضافة حالياً في ميلانو، إيطاليا: السجلات والملفات والفيديو والنسخ الاحتياطية والسجلات |
| New | Hosted in Helsinki, Finland, for now: records, files, video, backups and logs | مستضافة حالياً في هلسنكي، فنلندا: السجلات والملفات والفيديو والنسخ الاحتياطية والسجلات |

### S29. trust, backups picture description

| | English | العربية |
|---|---|---|
| Now | Backups in the console's data settings: automatic backups of databases and files in Milan, Italy, point-in-time recovery on, restore rehearsal scheduled, and encryption in transit and at rest. | النسخ الاحتياطية في إعدادات البيانات بلوحة التحكم: نسخ احتياطي تلقائي لقواعد البيانات والملفات في ميلانو، إيطاليا، واستعادة إلى أي لحظة مفعلة، وتدريب على الاستعادة مجدول، وتشفير أثناء النقل وعند التخزين. |
| New | Backups in the console's data settings: automatic backups of databases and files in Helsinki, Finland, point-in-time recovery on, restore rehearsal scheduled, and encryption in transit and at rest. | النسخ الاحتياطية في إعدادات البيانات بلوحة التحكم: نسخ احتياطي تلقائي لقواعد البيانات والملفات في هلسنكي، فنلندا، واستعادة إلى أي لحظة مفعلة، وتدريب على الاستعادة مجدول، وتشفير أثناء النقل وعند التخزين. |

Sign only after the CTO confirms backups, point-in-time recovery and encryption at rest on the Hetzner host (D6).

### S30. trust, kinds of data picture description

| | English | العربية |
|---|---|---|
| Now | ... and backups and activity logs are stored and processed in Italy; Assistant questions are processed in the United States or European Union, with a switch to turn the Assistant off. | ... والنسخ الاحتياطية وسجلات النشاط، كلها مخزنة ومعالجة في إيطاليا؛ وأسئلة المساعد تعالج في الولايات المتحدة أو الاتحاد الأوروبي، مع مفتاح لإيقاف المساعد. |
| New | Where each kind of data is kept, checked today: athlete, family and staff records, attendance, schedule and money, documents, photos and files, video and video analysis, and backups and activity logs are stored and processed in Finland; Assistant questions are processed in the United States or European Union, with a switch to turn the Assistant off. | أين يحفظ كل نوع من البيانات، وقد فحص اليوم: سجلات اللاعبين والعائلات والموظفين، والحضور والجدول والمال، والمستندات، والصور والملفات، والفيديو وتحليله، والنسخ الاحتياطية وسجلات النشاط، كلها مخزنة ومعالجة في فنلندا؛ وأسئلة المساعد تعالج في الولايات المتحدة أو الاتحاد الأوروبي، مع مفتاح لإيقاف المساعد. |

### S31. trust, data region picture description

| | English | العربية |
|---|---|---|
| Now | Data hosted on Amazon Web Services in Milan, Italy, for all 3 branches, set at sign-up by the owner and changed only by migration with us; links to export all academy data, download the data report and see who viewed what. | البيانات مستضافة على Amazon Web Services في ميلانو، إيطاليا، وتشمل 3 فروع؛ يحدد المالك مكانها عند التسجيل ولا يتغير إلا بنقل نجريه معك؛ مع روابط لتصدير كل بيانات الأكاديمية وتنزيل تقرير البيانات ومعرفة من اطلع على ماذا. |
| New | Data hosted with Hetzner in Helsinki, Finland, for all 3 branches, set at sign-up by the owner and changed only by migration with us; links to export all academy data, download the data report and see who viewed what. | البيانات مستضافة لدى Hetzner في هلسنكي، فنلندا، وتشمل 3 فروع؛ يحدد المالك مكانها عند التسجيل ولا يتغير إلا بنقل نجريه معك؛ مع روابط لتصدير كل بيانات الأكاديمية وتنزيل تقرير البيانات ومعرفة من اطلع على ماذا. |

### S32. trust, location cell (name and body)

| | English | العربية |
|---|---|---|
| Now (name) | European Union: Milan, Italy | الاتحاد الأوروبي: ميلانو، إيطاليا |
| New (name) | European Union: Helsinki, Finland | الاتحاد الأوروبي: هلسنكي، فنلندا |
| Now (body) | Amazon Web Services eu-south-1. Records, files, video, backups and the audit log for every academy, with its own databases. | Amazon Web Services eu-south-1. السجلات والملفات والفيديو والنسخ الاحتياطية وسجل التدقيق لكل أكاديمية، بقواعد بياناتها الخاصة. |
| New (body) | Hetzner Online GmbH, Helsinki. Records, files, video, backups and the audit log for every academy, with its own databases. | Hetzner Online GmbH، هلسنكي. السجلات والملفات والفيديو والنسخ الاحتياطية وسجل التدقيق لكل أكاديمية، بقواعد بياناتها الخاصة. |

The cell's flag becomes FI. Its points stay word for word.

### S33. trust, regional cell body

| | English | العربية |
|---|---|---|
| Now | Amazon Web Services eu-south-1. Records, files, video and backups. | Amazon Web Services eu-south-1. السجلات والملفات والفيديو والنسخ الاحتياطية. |
| New | Hetzner, Helsinki, Finland. Records, files, video and backups. | Hetzner، هلسنكي، فنلندا. السجلات والملفات والفيديو والنسخ الاحتياطية. |

### S34. trust, data centre line

| | English | العربية |
|---|---|---|
| Now | Data centre: Amazon Web Services in Milan, Italy (region eu-south-1). | مركز البيانات: Amazon Web Services في ميلانو، إيطاليا (المنطقة eu-south-1). |
| New | Data centre: Hetzner in Helsinki, Finland. | مركز البيانات: Hetzner في هلسنكي، فنلندا. |

### S35. trust, providers table, first row (location and provider)

| | English | العربية |
|---|---|---|
| Now | Milan, Italy · eu-south-1 · Amazon Web Services | ميلانو، إيطاليا · eu-south-1 · Amazon Web Services |
| New | Helsinki, Finland · Hetzner Online GmbH | هلسنكي، فنلندا · Hetzner Online GmbH |

### S36. trust, hero title (and its highlighted words)

| | English | العربية |
|---|---|---|
| Now | Your data is hosted in Milan, Italy, for now (mark: "Milan, Italy") | بياناتك مستضافة حالياً في ميلانو، إيطاليا (mark: «في ميلانو، إيطاليا») |
| New | Your data is hosted in Helsinki, Finland, for now (mark: "Helsinki, Finland") | بياناتك مستضافة حالياً في هلسنكي، فنلندا (mark: «في هلسنكي، فنلندا») |

### S37. trust, place name and short name

| | English | العربية |
|---|---|---|
| Now | Italy | إيطاليا |
| New | Finland | فنلندا |

### S38. trust, provider region and list line

| | English | العربية |
|---|---|---|
| Now | Amazon Web Services, Milan (eu-south-1) / Hosted here: Amazon Web Services, Milan (eu-south-1) | Amazon Web Services، ميلانو (eu-south-1) / مستضافة هنا: Amazon Web Services، ميلانو (eu-south-1) |
| New | Hetzner, Helsinki / Hosted here: Hetzner, Helsinki | Hetzner، هلسنكي / مستضافة هنا: Hetzner، هلسنكي |

### S39. data residency page, hero title

| | English | العربية |
|---|---|---|
| Now | Where is your children's data? In Milan, Italy, for now. (mark: "In Milan, Italy") | أين بيانات أطفالكم؟ حالياً في ميلانو، إيطاليا. (mark: «في ميلانو، إيطاليا») |
| New | Where is your children's data? In Helsinki, Finland, for now. (mark: "In Helsinki, Finland") | أين بيانات أطفالكم؟ حالياً في هلسنكي، فنلندا. (mark: «في هلسنكي، فنلندا») |

### S40. data residency page, place card

| | English | العربية |
|---|---|---|
| Now (title) | Milan, Italy | ميلانو، إيطاليا |
| New (title) | Helsinki, Finland | هلسنكي، فنلندا |
| Now (body) | On Amazon Web Services (region eu-south-1) | على Amazon Web Services (المنطقة eu-south-1) |
| New (body) | With Hetzner Online GmbH | لدى Hetzner Online GmbH |
| Now (label) | Milan, Italy (eu-south-1) | ميلانو، إيطاليا (eu-south-1) |
| New (label) | Helsinki, Finland | هلسنكي، فنلندا |

The chip row `{ name: "Italy", chip: "Active (temporary)", flag: "IT" }` becomes Finland, FI (S37).

### S41. data residency page, map description

| | English | العربية |
|---|---|---|
| Now | A map of where data lives: Milan, Italy is active for now, Saudi Arabia is paused due to current circumstances, and the Assistant processes in the United States or the EU while it is on | خريطة توضح أين تعيش البيانات: ميلانو، إيطاليا نشِطة حالياً، والسعودية متوقّفة بسبب الظروف الراهنة، ويعالج المساعد في الولايات المتحدة أو الاتحاد الأوروبي ما دام مفعّلاً |
| New | A map of where data lives: Helsinki, Finland is active for now, Saudi Arabia is paused due to current circumstances, and the Assistant processes in the United States or the EU while it is on | خريطة توضح أين تعيش البيانات: هلسنكي، فنلندا نشِطة حالياً، والسعودية متوقّفة بسبب الظروف الراهنة، ويعالج المساعد في الولايات المتحدة أو الاتحاد الأوروبي ما دام مفعّلاً |

### S42. trust, locations section lede

| | English | العربية |
|---|---|---|
| Now | Academy data, including backups, is hosted with Amazon Web Services (AWS), in one location at a time. Backups are kept in the same location as the data. Our home locations are in the Gulf. We use the location in Italy only while no Gulf location can be used because of a provider outage or the impairment of a region. When service resumes in the Gulf, we move academy data back to a Gulf location. | تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، لدى Amazon Web Services (AWS)، في موقع واحد في كل مرة، وتُحفظ النسخ الاحتياطية في الموقع نفسه الذي تُحفظ فيه البيانات. مواقعنا الأساسية في الخليج، ولا نستخدم الموقع في إيطاليا إلا ما دام تعذّر استخدام أي موقع خليجي بسبب انقطاع لدى المزوّد أو خلل في إحدى المناطق. وحين تُستأنف الخدمة في الخليج، نعيد بيانات الأكاديميات إلى موقع خليجي. |
| New | Academy data, including backups, is hosted in one location at a time. Backups are kept in the same location as the data. For now that is Hetzner Online GmbH, a German company, in Helsinki, Finland. Our home locations are in the Gulf. We use the location in Finland only while no Gulf location can be used because of a provider outage or the impairment of a region. When service resumes in the Gulf, we move academy data back to a Gulf location. | تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، في موقع واحد في كل مرة، وتُحفظ النسخ الاحتياطية في الموقع نفسه الذي تُحفظ فيه البيانات. وهذا الموقع حالياً لدى Hetzner Online GmbH، وهي شركة ألمانية، في هلسنكي، فنلندا. مواقعنا الأساسية في الخليج، ولا نستخدم الموقع في فنلندا إلا ما دام تعذّر استخدام أي موقع خليجي بسبب انقطاع لدى المزوّد أو خلل في إحدى المناطق. وحين تُستأنف الخدمة في الخليج، نعيد بيانات الأكاديميات إلى موقع خليجي. |

### S43. trust, regional cells lede

| | English | العربية |
|---|---|---|
| Now | Each region has its own databases, files and backups. Between regions we share only a list of web addresses and the region each belongs to, with no names and no people. Academy data is hosted in one location at a time: for now in Milan, Italy, because the Gulf locations are paused due to current circumstances. It returns to the Gulf when service resumes. | لكل منطقة قواعد بياناتها وملفاتها ونسخها الاحتياطية. وبين المناطق نشارك فقط قائمة بعناوين الويب ومنطقة كل منها، دون أسماء ودون أشخاص. وتُستضاف بيانات الأكاديميات في موقع واحد في كل مرة: وهي حالياً في ميلانو، إيطاليا، لأن المواقع الخليجية متوقّفة بسبب الظروف الراهنة، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Each region has its own databases, files and backups. Between regions we share only a list of web addresses and the region each belongs to, with no names and no people. Academy data is hosted in one location at a time: for now in Helsinki, Finland, because the Gulf locations are paused due to current circumstances. It returns to the Gulf when service resumes. | لكل منطقة قواعد بياناتها وملفاتها ونسخها الاحتياطية. وبين المناطق نشارك فقط قائمة بعناوين الويب ومنطقة كل منها، دون أسماء ودون أشخاص. وتُستضاف بيانات الأكاديميات في موقع واحد في كل مرة: وهي حالياً في هلسنكي، فنلندا، لأن المواقع الخليجية متوقّفة بسبب الظروف الراهنة، وتعود إلى الخليج حين تُستأنف الخدمة فيه. |

### S44. trust and site, diagram description (`site.constant.ts`; the provider is typed in the template)

| | English | العربية |
|---|---|---|
| Now | Diagram: on Amazon Web Services in Italy (Milan) sit {stores}. Only opaque ids go to product analytics; children's names, photos and medical notes never go to product analytics. | مخطط: على Amazon Web Services في إيطاليا (ميلانو) توجد {stores}. لا يذهب إلى تحليلات المنتج إلا معرّفات مجهولة؛ ولا تذهب أسماء الأطفال وصورهم وملاحظاتهم الطبية إلى تحليلات المنتج أبداً. |
| New | Diagram: with Hetzner in Finland (Helsinki) sit {stores}. Only opaque ids go to product analytics; children's names, photos and medical notes never go to product analytics. | مخطط: لدى Hetzner في فنلندا (هلسنكي) توجد {stores}. لا يذهب إلى تحليلات المنتج إلا معرّفات مجهولة؛ ولا تذهب أسماء الأطفال وصورهم وملاحظاتهم الطبية إلى تحليلات المنتج أبداً. |

The legal pages on the website (`legal-v1.generated.ts`, en and ar) carry part 3 and part 4 as generated from
v1.0.6; nothing is typed there by hand.

---

## 9. Help centre (`apps/academorix/docs/src/content/docs/start/privacy/where-data-is-stored{,.ar}.mdx`)

### H1. Page description

| | English | العربية |
|---|---|---|
| Now | Academorix hosts academy and family data with Amazon Web Services in Milan, Italy, for now. Here is what that covers, and the exceptions. | يستضيف أكاديموريكس بيانات الأكاديمية والعائلات حالياً لدى Amazon Web Services في ميلانو، إيطاليا. إليك ما يشمله ذلك والاستثناءات. |
| New | Academorix hosts academy and family data with Hetzner in Helsinki, Finland, for now. Here is what that covers, and the exceptions. | يستضيف أكاديموريكس بيانات الأكاديمية والعائلات حالياً لدى Hetzner في هلسنكي، فنلندا. إليك ما يشمله ذلك والاستثناءات. |

### H2. Heading

| | English | العربية |
|---|---|---|
| Now | Hosted in Milan, Italy, for now | مستضافة حالياً في ميلانو، إيطاليا |
| New | Hosted in Helsinki, Finland, for now | مستضافة حالياً في هلسنكي، فنلندا |

### H3. First paragraph

| | English | العربية |
|---|---|---|
| Now | Your academy's data, and the data of its staff, families and athletes, including backups, is **hosted with Amazon Web Services in Milan, Italy, for now**. That includes your records and the files you upload. The Gulf locations are paused due to current circumstances, and the data returns to the Gulf when service there resumes. | بيانات أكاديميتك، وبيانات طاقمها وعائلاتها ورياضييها، بما فيها النسخ الاحتياطية، **مستضافة حالياً لدى Amazon Web Services في ميلانو، إيطاليا**. ويشمل ذلك سجلاتك والملفات التي ترفعها. المواقع الخليجية متوقّفة بسبب الظروف الراهنة، وتعود البيانات إلى الخليج حين تُستأنف الخدمة فيه. |
| New | Your academy's data, and the data of its staff, families and athletes, including backups, is **hosted with Hetzner Online GmbH, a German company, in Helsinki, Finland, for now**. That includes your records and the files you upload. The Gulf locations are paused due to current circumstances, and the data returns to the Gulf when service there resumes. | بيانات أكاديميتك، وبيانات طاقمها وعائلاتها ورياضييها، بما فيها النسخ الاحتياطية، **مستضافة حالياً لدى Hetzner Online GmbH، وهي شركة ألمانية، في هلسنكي، فنلندا**. ويشمل ذلك سجلاتك والملفات التي ترفعها. المواقع الخليجية متوقّفة بسبب الظروف الراهنة، وتعود البيانات إلى الخليج حين تُستأنف الخدمة فيه. |

### H4. Location table, first row

| | English | العربية |
|---|---|---|
| Now | European Union (Milan, Italy) · Active (temporary) | الاتحاد الأوروبي (ميلانو، إيطاليا) · نشِط (مؤقتاً) |
| New | European Union (Helsinki, Finland) · Active (temporary) | الاتحاد الأوروبي (هلسنكي، فنلندا) · نشِط (مؤقتاً) |

The assistant's help corpora (`services/academorix/assistant/.../generated/*help-corpus.ts`) are regenerated from
these pages; nothing is typed there.

---

## 10. Academy websites (each academy's own site)

### K1. Privacy policy seed (`services/academorix/marketing/.../site-policy-seed.function.ts`)

| | English | العربية |
|---|---|---|
| Now | Only {academy} staff who need them see your details. Academorix, the service that runs this website, stores them in Italy (Milan) for now. Every look by Academorix staff is logged. | لا يطّلع على بياناتك إلا موظفو {academy} الذين يحتاجون إليها. تخزّنها أكاديموريكس، الخدمة التي تشغّل هذا الموقع، حالياً في إيطاليا (ميلانو). يُسجَّل كل اطلاع من موظفي أكاديموريكس. |
| New | Only {academy} staff who need them see your details. Academorix, the service that runs this website, stores them in Finland (Helsinki) for now. Every look by Academorix staff is logged. | لا يطّلع على بياناتك إلا موظفو {academy} الذين يحتاجون إليها. تخزّنها أكاديموريكس، الخدمة التي تشغّل هذا الموقع، حالياً في فنلندا (هلسنكي). يُسجَّل كل اطلاع من موظفي أكاديموريكس. |

### K2. Demo site content seed (`services/platform/service-kit/seed/site-content-elite.ts`)

| | English | العربية |
|---|---|---|
| Now | When you book a trial or register, your details go to the academy through Academorix and are stored in Italy (Milan), for now. | عند حجز تجربة أو التسجيل، تصل بياناتكم إلى الأكاديمية عبر أكاديموريكس وتُحفظ حالياً في إيطاليا (ميلانو). |
| New | When you book a trial or register, your details go to the academy through Academorix and are stored in Finland (Helsinki), for now. | عند حجز تجربة أو التسجيل، تصل بياناتكم إلى الأكاديمية عبر أكاديموريكس وتُحفظ حالياً في فنلندا (هلسنكي). |

### K3. Provider row shown on academy sites and in Ops (`services/sites/website`, a new migration after 14)

English only (a stored value).

| | English |
|---|---|
| Now (`aws` row) | EU: Milan, Italy (AWS eu-south-1), for now; the UAE, Bahrain and Saudi Arabia are paused due to current circumstances |
| New (new `hetzner` row) | EU: Helsinki, Finland (Hetzner Online GmbH), for now; the UAE, Bahrain and Saudi Arabia are paused due to current circumstances |
| New (`aws` row) | The UAE, Bahrain and Saudi Arabia (AWS), paused due to current circumstances |

---

## 11. Sentences built from the place words (W1): signed as results

These are not typed one by one; they change when W1 changes. They appear on the website, in the apps store pages,
the trust pages and the sales deck. Listed so the owner signs each result.

| # | New (en) | New (ar) |
|---|---|---|
| B1 | Your data, stored in Finland (Helsinki) | بياناتك مخزّنة في فنلندا (هلسنكي) |
| B2 | Your data stays in Finland (Helsinki) | بياناتك تبقى في فنلندا (هلسنكي) |
| B3 | Access is scoped to each person's role, medical details are shown only to the right staff, families can see who viewed their child's data, and child data stays out of product analytics. Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. Some AI and video processing runs in the EU or the US, with consent. The Trust centre has the detail. | يُحدَّد الوصول بحسب دور كل شخص، ولا تظهر التفاصيل الطبية إلا للموظفين المناسبين، وتستطيع العائلات معرفة من اطّلع على بيانات طفلها، وتبقى بيانات الأطفال خارج تحليلات المنتج. تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. وتجري بعض عمليات المعالجة بالذكاء الاصطناعي ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة، بعد الموافقة. التفاصيل في مركز الثقة. |
| B4 | QuickBooks, Xero and Odoo are on the way. An app that processes data outside Finland needs an owner's yes first. | QuickBooks وXero وOdoo قادمة. أي تطبيق يعالج البيانات خارج فنلندا يحتاج أولاً إلى موافقة المالك. |
| B5 | Accounting apps QuickBooks, Xero and Odoo, each marked coming, with the note that an app processing data outside Finland needs an owner's yes | تطبيقات المحاسبة QuickBooks وXero وOdoo، كلٌّ منها موسوم بأنه قريب، مع ملاحظة أن أي تطبيق يعالج البيانات خارج فنلندا يحتاج إلى موافقة المالك |
| B6 | Anyone on staff can ask. The request waits in Requests, and only an owner adds a paid app or allows one that processes data outside Finland. | يستطيع أي موظف أن يطلب. ويبقى الطلب في الطلبات، ولا يضيف تطبيقاً مدفوعاً أو يسمح بتطبيق يعالج البيانات خارج فنلندا إلا المالك. |
| B7 | Accounting providers: Xero and QuickBooks process in the United States and need an owner to allow that first; and a staff request for QuickBooks waiting for the owner, with the switch that allows apps outside Finland | مزودو المحاسبة: يعالج Xero وQuickBooks البيانات في الولايات المتحدة ويحتاجان أولاً إلى سماح من المالك؛ وطلب موظف لـ QuickBooks بانتظار المالك، مع المفتاح الذي يسمح بتطبيقات خارج فنلندا |
| B8 | Apps outside Finland need an owner's yes | التطبيقات خارج فنلندا تحتاج موافقة المالك |
| B9 | Apps that process data outside Finland need an owner's yes first, and name their country. | التطبيقات التي تعالج البيانات خارج فنلندا تحتاج أولاً إلى موافقة المالك، وتذكر اسم دولتها. |
| B10 | An owner allows apps outside Finland, once | يسمح المالك بالتطبيقات خارج فنلندا، مرة واحدة |
| B11 | Academorix stores your records in Finland (Helsinki). QuickBooks processes what it receives in the United States, which is why an owner allows it first. | تخزّن أكاديموريكس سجلاتك في فنلندا (هلسنكي). وتعالج QuickBooks ما تتلقاه في الولايات المتحدة، ولهذا يوافق المالك أولاً. |
| B12 | Academorix stores your records in Finland (Helsinki). Xero processes what it receives in its own country, which an owner allows first. | تخزّن أكاديموريكس سجلاتك في فنلندا (هلسنكي). وتعالج Xero ما تتلقاه في دولتها، ولهذا يوافق المالك أولاً. |
| B13 | Academorix stores your records in Finland (Helsinki). Odoo processes what it receives in its own country, which an owner allows first. | تخزّن أكاديموريكس سجلاتك في فنلندا (هلسنكي). وتعالج Odoo ما تتلقاه في دولتها، ولهذا يوافق المالك أولاً. |
| B14 | One organization above every academy and branch you run. Figures add up across them, each academy keeps its own records, and every record is stored in Finland (Helsinki). | منظمة واحدة فوق كل أكاديمية وفرع تديره. الأرقام تُجمع عبرها، وتحتفظ كل أكاديمية بسجلاتها، وكل سجل مخزّن في فنلندا (هلسنكي). |
| B15 | Stored in Finland (Helsinki), opened on the record | مخزّنة في فنلندا (هلسنكي)، وتُفتح بسجل |
| B16 | Stored in Finland (Helsinki) | مخزّنة في فنلندا (هلسنكي) |
| B17 | Records, files and backups are stored in Finland (Helsinki). We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason. | تُخزَّن السجلات والملفات والنسخ الاحتياطية في فنلندا (هلسنكي). نُرسل إلى الأكاديميات إشعاراً كتابياً قبل ١٤ يوماً على الأقل من أي نقل مخطّط له إلى موقع آخر، نذكر فيه الموقع والتاريخ. وإذا فرض انقطاعٌ أو خللٌ في إحدى المناطق نقلَ البيانات، نُبلغها كتابياً خلال ٧٢ ساعة من بدء النقل، مع ذكر الموقع والسبب. |
| B18 | Records, files and backups are stored in Finland (Helsinki). Academorix AI requests are processed in the United States or the European Union, and are not used to train models. | تُخزَّن السجلات والملفات والنسخ الاحتياطية في فنلندا (هلسنكي). تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. |
| B19 | Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. Child data is never sent to analytics tools. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. ولا تُرسل بيانات الأطفال إلى أدوات التحليلات أبداً. |
| B20 | Data is backed up automatically in Finland (Helsinki), with point-in-time recovery, and restores are rehearsed rather than assumed. | تُنسخ البيانات احتياطياً تلقائياً في فنلندا (هلسنكي) مع استعادة إلى أي لحظة، ونتدرب على الاستعادة بدل أن نفترض نجاحها. |
| B21 | Backed up automatically in Finland (Helsinki), with point-in-time recovery | نسخ احتياطي تلقائي في فنلندا (هلسنكي) مع استعادة إلى أي لحظة |
| B22 | Data is backed up automatically in Finland (Helsinki). | تُنسخ البيانات احتياطياً تلقائياً في فنلندا (هلسنكي). |
| B23 | are stored in Finland (Helsinki), like the records, with point-in-time recovery. | تُخزَّن في فنلندا (هلسنكي) مثل السجلات، مع استعادة إلى أي لحظة. |
| B24 | Assistant questions leave Finland only while the Assistant is on. It is on from day one, and one switch turns it off | أسئلة المساعد لا تغادر فنلندا إلا والمساعد مفعّل. وهو مفعّل من اليوم الأول، ومفتاح واحد يوقفه |
| B25 | The answer comes back. Your academy's records stay stored in Finland (Helsinki). Turning the Assistant off stops all AI processing in the United States. | تعود الإجابة. وتبقى سجلات أكاديميتك مخزنة في فنلندا (هلسنكي). وإيقاف المساعد يوقف كل معالجة الذكاء الاصطناعي في الولايات المتحدة. |
| B26 | Academy records, files, video and backups are stored in Finland (Helsinki). What leaves Finland, and why. | سجلات الأكاديمية وملفاتها وفيديوهاتها ونسخها الاحتياطية مخزّنة في فنلندا (هلسنكي). ما الذي يغادر فنلندا ولماذا. |
| B27 | Your data is stored in Finland (Helsinki). Records, files, video and backups stay there. Some AI and video processing runs in the EU or the US, with consent. This page names everything that leaves Finland, and why. | تُخزَّن بياناتك في فنلندا (هلسنكي). وتبقى السجلات والملفات والفيديو والنسخ الاحتياطية هناك. وتجري بعض عمليات المعالجة بالذكاء الاصطناعي ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة، بعد الموافقة. وتسمّي هذه الصفحة كل ما يغادر فنلندا، ولماذا. |
| B28 | What leaves Finland, and why | ما يغادر فنلندا، ولماذا |
| B29 | Email addresses and ID numbers are stripped before anything leaves Finland. | تحذف عناوين البريد وأرقام الهوية قبل أن يغادر أي شيء فنلندا. |
| B30 | Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. Switch the Assistant off and all AI processing stops, while everything else keeps working. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. أوقف المساعد فتتوقف كل معالجة الذكاء الاصطناعي، ويستمر كل شيء آخر بالعمل. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. |
| B31 | Processed only, not kept: the question is answered and the records stay in Finland (Helsinki). | تُعالَج فقط ولا يُحتفظ بها: يُجاب عن السؤال وتبقى السجلات في فنلندا (هلسنكي). |
| B32 | Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. نُرسل إلى الأكاديميات إشعاراً كتابياً قبل ١٤ يوماً على الأقل من أي نقل مخطّط له إلى موقع آخر، نذكر فيه الموقع والتاريخ. وإذا فرض انقطاعٌ أو خللٌ في إحدى المناطق نقلَ البيانات، نُبلغها كتابياً خلال ٧٢ ساعة من بدء النقل، مع ذكر الموقع والسبب. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. |
| B33 | Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. Some AI and video processing runs in the EU or the US, with consent. Nothing sent is used to train AI models, and every use is in the audit log with counts, never the text. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. وتجري بعض عمليات المعالجة بالذكاء الاصطناعي ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة، بعد الموافقة. ولا يُستخدم أي شيء يُرسل لتدريب نماذج الذكاء الاصطناعي، وكل استخدام مسجّل في سجل التدقيق بالأعداد لا بالنص. |
| B34 | Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. Some AI and video processing runs in the EU or the US, with consent. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. وتجري بعض عمليات المعالجة بالذكاء الاصطناعي ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة، بعد الموافقة. تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج. |
| B35 | Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. Some AI and video processing runs in the EU or the US, with consent. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. وتجري بعض عمليات المعالجة بالذكاء الاصطناعي ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة، بعد الموافقة. |
| B36 | Sales deck (`apps/academorix/pitch/.../academorix-sales.{en,ar}.json`): Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes. Some AI and video processing runs in the EU or the US, with consent. Every academy is isolated at the database level. | تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه. وتجري بعض عمليات المعالجة بالذكاء الاصطناعي ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة، بعد الموافقة. وكل أكاديمية معزولة على مستوى قاعدة البيانات. |
| B37 | Pitch site (`apps/academorix/pitch/public/{,ar/,ru/}index.html`): the same hosting line as B35 | as B35 |
| B38 | Console sign-up card subline and data region row (W2 `stored`): Data stored in Helsinki, Finland, for now | البيانات مخزّنة حالياً في هلسنكي، فنلندا |
| B39 | Console and app "Personal data hosted in" place (W2 `name`): Helsinki, Finland | هلسنكي، فنلندا |
| B40 | Ops region tooltip (W2 `storedIn`): data stored in Finland, for now | البيانات مخزّنة حالياً في فنلندا |

---

## 12. Console screenshots on the website (`landing/src/components/land/kit/live-shot-hosting.ts`)

English only: the captions drawn over the console captures. Each "Now" is the Milan caption.

| # | Now | New |
|---|---|---|
| X1 | Map: your academy's data is hosted on Amazon Web Services in Milan, Italy; | Map: your academy's data is hosted with Hetzner in Helsinki, Finland; |
| X2 | Milan · hosted | Helsinki · hosted |
| X3 | Italy (flag label) | Finland (flag FI) |
| X4 | Turning it off stops all processing outside Italy. | Turning it off stops all processing outside Finland. |
| X5 | Amazon Web Services in Milan, Italy (under "Data hosted in") | Hetzner in Helsinki, Finland |
| X6 | Databases and files, in Milan, Italy | Databases and files, in Helsinki, Finland |
| X7 | the switch that allows apps outside Italy / Outside Italy | the switch that allows apps outside Finland / Outside Finland |
| X8 | Outside-Italy apps allowed / Allow apps outside Italy | Outside-Finland apps allowed / Allow apps outside Finland |
| X9 | An app that processes data outside Italy needs | An app that processes data outside Finland needs |
| X10 | An owner allows any processing outside Italy first. | An owner allows any processing outside Finland first. |

The map pin moves from Milan to Helsinki (a drawing change, no words).

---

## 13. The temporary hosting notice (email to academies; academies forward it to families)

Replaces part 1 of the signed Milan notice. Before sending: fill `{Academy}`, `{move date}` and
`{expected duration}`; keep or drop the bracketed sentences as marked; the CTO confirms the marked point. Nothing is
sent with a placeholder left in it.

<table>
<tr><th>English</th><th>العربية</th></tr>
<tr><td>

**A temporary change to where {Academy}'s data is stored**

**What happened.** Our cloud provider in the Gulf, Amazon Web Services (AWS), has an outage there. Its UAE region
cannot reliably run customer services right now, and its Bahrain region cannot be reached. To keep Academorix
running safely, we now host it with Hetzner Online GmbH, a German company, in the European Union.

[Only if the Milan notice was sent (D2): On {Milan date} we told you we had moved to AWS in Milan, Italy. We cannot
use AWS in the European Union for now either, so we have moved again.]

**Where the data is now.** From {move date}, {Academy}'s data on Academorix is stored with Hetzner in Helsinki,
Finland. That includes children's records, medical and safeguarding records, video and backups.
[If the academy had no data with us before: Nothing was copied from anywhere else. The data was imported straight
into Helsinki.]

| Location | Status |
|---|---|
| European Union (Helsinki, Finland) | Active (temporary) |
| United Arab Emirates | Paused due to current circumstances |
| Bahrain | Paused due to current circumstances |
| Saudi Arabia | Paused due to current circumstances |

**What stays the same.**
- The same people see the same data. Medical and safeguarding records keep their strict access rules, and every
  look at them is still logged.
- The data is encrypted while it is stored and while it is sent. **[CTO: confirm on the Hetzner servers, and where
  the keys are kept]**
- Hetzner may use the data only on our instructions, under its data processing agreement with us.
- Finland is in the European Union, which has its own law protecting personal data.
- We do not sell the data, use it for advertising or use it to train AI models.

**How long.** This is temporary. We expect it to last {expected duration}, but that depends on when AWS restores its
Gulf regions. While it lasts, we will write to {Academy} every 30 days with an update.

**Coming back.** When service resumes in the Gulf, we will move the data back to a Gulf location and tell {Academy}
in writing before we do. Once the move back is complete, we will delete the copies in Finland, backups included,
within 90 days, and confirm the deletion in writing.

[Only if Milan held data (D2): We will delete the copies in Italy, backups included, within 90 days of this move,
and confirm the deletion in writing.]

**Questions or objections:** privacy@academorix.com. Families can also ask their academy.

Figentra Technologies FZ-LLC, which operates Academorix

</td><td dir="rtl" lang="ar">

**تغيير مؤقت في مكان تخزين بيانات {Academy}**

**ما الذي حدث.** يتعرّض مزوّد الخدمات السحابية الذي نعتمد عليه في الخليج، Amazon Web Services (AWS)، لانقطاع
هناك. فمنطقته في الإمارات لا تستطيع حالياً تشغيل خدمات العملاء بصورة موثوقة، ومنطقته في البحرين يتعذّر الوصول
إليها. وحرصاً على استمرار عمل أكاديموريكس بأمان، أصبحنا نستضيفه لدى Hetzner Online GmbH، وهي شركة ألمانية، داخل
الاتحاد الأوروبي.

[فقط إن كان إشعار ميلانو قد أُرسل: أبلغناكم في {Milan date} بأننا نقلنا الاستضافة إلى AWS في ميلانو، إيطاليا. ولأنّ
استخدام AWS في الاتحاد الأوروبي متعذّر علينا حالياً أيضاً، نقلناها مرة أخرى.]

**أين البيانات الآن.** ابتداءً من {move date}، تُخزَّن بيانات {Academy} على أكاديموريكس لدى Hetzner في هلسنكي،
فنلندا. ويشمل ذلك سجلات الأطفال، والسجلات الطبية وسجلات الحماية، والفيديو، والنسخ الاحتياطية.
[إن لم تكن للأكاديمية بيانات لدينا من قبل: لم يُنسخ شيء من أي مكان آخر، بل استُوردت البيانات مباشرةً إلى هلسنكي.]

| الموقع | الحالة |
|---|---|
| الاتحاد الأوروبي (هلسنكي، فنلندا) | نشِط (مؤقتاً) |
| الإمارات العربية المتحدة | متوقّف بسبب الظروف الراهنة |
| البحرين | متوقّف بسبب الظروف الراهنة |
| المملكة العربية السعودية | متوقّف بسبب الظروف الراهنة |

**ما الذي يبقى كما هو.**
- يطّلع على البيانات الأشخاص أنفسهم كما في السابق. وتبقى السجلات الطبية وسجلات الحماية خاضعة لقواعد الوصول
  الصارمة نفسها، ويُسجَّل كل اطّلاع عليها.
- البيانات مشفّرة أثناء تخزينها وأثناء نقلها.
- لا يحق لـ Hetzner استخدام البيانات إلا وفق تعليماتنا، بموجب اتفاقية معالجة البيانات المبرمة معها.
- فنلندا دولة في الاتحاد الأوروبي، وللاتحاد قانونه الخاص بحماية البيانات الشخصية.
- لا نبيع البيانات، ولا نستخدمها للإعلان، ولا لتدريب نماذج الذكاء الاصطناعي.

**إلى متى.** هذا ترتيب مؤقت، ونتوقّع أن يستمر {expected duration}، لكن ذلك مرهون بموعد استعادة AWS لمناطقها في
الخليج. وما دام قائماً، سنكتب إلى {Academy} كل ٣٠ يوماً بآخر المستجدات.

**العودة إلى الخليج.** حين تُستأنف الخدمة في الخليج، نعيد البيانات إلى موقع خليجي، ونُبلغ {Academy} كتابياً قبل
ذلك. وبعد اكتمال العودة، نحذف النسخ المحفوظة في فنلندا، بما فيها النسخ الاحتياطية، خلال ٩٠ يوماً، ونؤكّد الحذف
كتابياً.

[فقط إن احتفظت ميلانو ببيانات: سنحذف النسخ المحفوظة في إيطاليا، بما فيها النسخ الاحتياطية، خلال ٩٠ يوماً من هذا
النقل، ونؤكّد الحذف كتابياً.]

**للأسئلة أو الاعتراض:** privacy@academorix.com، ويمكن للعائلات أيضاً التواصل مع أكاديميتها.

Figentra Technologies FZ-LLC، الشركة المشغّلة لأكاديموريكس

</td></tr>
</table>

No other email template names where data is stored (checked `packages/academorix/emails`).

---

## 14. Places checked with nothing to sign

- **Store disclosures.** `apps/academorix/mobile/src/content/store/{app-privacy,play-console}.md` and
  `store-disclosures.mjs` name no hosting place: the store forms do not ask. They name Amazon Bedrock in Sweden and
  Anthropic in the United States for AI, which stays. `REGION_COUNTRY` already maps `eu-hel-1` to Finland in this
  worktree (code). Two operator notes are out of date: "HELD until the AWS cutover" in both files, and "Hosting:
  production is in Doha, Qatar" in `.claude/launch-store/listing-en-1.1.0.md` and `privacy-labels-1.1.0.md` (main
  checkout, untracked). They should say Helsinki, Finland, before the next submission.
- **Community video consent** (`COMMUNITY_VIDEO_CONSENT_TEXT_VERSION`): names Cloudflare's network only. No change.
- **Family consent, processing point**: names no hosting place. No change.
- **Photo, season reel, Footbar, marketing, assistant channel consents**: no hosting place. No change.
- **Other languages.**
  - Russian has its own written copies of most website lines (`content/ru/**`, `public/i18n/ru.json`), and the
    `ru` forms in W1, W2 and W3. They are not drafted here; a native writer updates them, or the pages show English
    until then.
  - The twelve on-demand website languages carry no Milan sentence: they show English.
  - In the apps, consent and legal texts show the approved English in every language without a native review, so
    only English and Arabic are written.
- **Operator text (outside the hold, still to change in code):** Ops "Milan, waiting for capacity"
  (`apps/academorix/ops/assets/lang/{en,ar,fr,tr,fil}/video.ops.json`, `settings.video.json`; flat
  `ops.video.runs.kind.blur`, `setting.video.metering.cloudRunMicrosPerHour.description`); the Ops banner
  ("Interim EU hosting ({place}, {cloudRegion})"); the flag label in `flags.ts`; the guard patterns in
  `landing/.../legal-text.constant.ts` (they look for Doha and Milan, not Helsinki); internal records
  (`ai-consent-texts.md`, the DPIAs, `interim-eu-hosting-2026-12-03.md`, the pilot agreement, which still says Doha).

---

## 15. Version bumps (each once, before production opens or any import)

| Text | Constant | On `development` | On the Milan branch | New |
|---|---|---|---|---|
| Legal documents | `LEGAL_VERSION`, `LEGAL_VERSIONS` | 1.0.4 | 1.0.5 (material) | **1.0.6, material, supersedes 1.0.5** |
| DPA version recorded at founding | `DPA_VERSION` | v1.0.4 | v1.0.5 | **v1.0.6** |
| Family consent wording | `FAMILY_CONSENT_WORDING_VERSION` | 2026-11-29.1 | 2026-12-03.1 | **2026-12-09.1** |
| Family consent (asked of every guardian) | `FAMILY_CONSENT_VERSION` | 1.0.3+2026-11-29.1 | 1.0.5+2026-12-03.1 | **1.0.6+2026-12-09.1** |
| AI consent | `AI_CONSENT_TEXT_VERSION` | 2026-11-30.2 | 2026-12-03.1 | **2026-12-09.1** |
| Video analysis consent | `VIDEO_ANALYSIS_CONSENT_TEXT_VERSION` | 2026-11-27.1 | 2026-12-03.1 | **2026-12-09.1** |
| Skills challenges consent | `SKILLS_CHALLENGES_CONSENT_TEXT_VERSION` | 2026-11-27.1 | 2026-12-03.1 | **2026-12-09.1** |
| Trial video consent | `TRIAL_VIDEO_CONSENT_TEXT_VERSION` | trial-video-v2 | trial-video-v3 | **trial-video-v4** |
| Academy AI notice | `AI_NOTICE_VERSION` | 2026-11-30.1 | 2026-12-03.1 | **2026-12-09.1** |
| Community video consent | `COMMUNITY_VIDEO_CONSENT_TEXT_VERSION` | 2026-12-03.1 | 2026-12-03.2 | no change |

Effect: every academy accepts the legal texts again (material), every guardian sees the family consent again, and
each feature consent above asks again on next use. If production holds no academy yet (it starts empty), nobody is
asked twice.

---

## 16. Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | The signed Milan words (ACA-3137) never landed on `development`. Publish them first, or go straight to the Hetzner words? | Go straight to Hetzner. Keep v1.0.5 as a signed, never-served record; serve v1.0.6. |
| D2 | Did Milan (or Doha) production ever hold academy data? | If not: drop the Milan row (G4), the Milan clause (P2) and both Milan brackets in the notice. If yes: keep them, with deletion within 90 days. |
| D3 | The DPA promises 30 days' notice of a new sub-processor; the forced-move rule allows 72 hours. Which applies to Hetzner? | If no academy has accepted a DPA yet, v1.0.6 covers it on first acceptance. If any has (Oryx pilot), ask counsel; until then use the forced-move notice and the right to object. |
| D4 | What reason do we give in public for not using AWS in the EU? | Name the Gulf outage only (as drafted). Add the variant B sentence only if the Milan notice was sent. Do not mention the account block. |
| D5 | Show a region code on /trust? Our code `eu-hel-1` is not Hetzner's (Hetzner says `hel1`). | No code in public text (as drafted). Needs a small code change: the trust page now appends the cloud region code to the active place. |
| D6 | Are backups, point-in-time recovery and encryption at rest in place on the Hetzner host, and are backups kept in Helsinki too? | CTO confirms each before S29, B17, B20 to B23 and the notice's encryption line are signed. If not, those lines change first. |
| D7 | The Hetzner host has no AWS identity, and static AWS keys are refused by rule. So Amazon Bedrock, Textract, SES and the GuardDuty file scan cannot run from it. Requests with athlete data are then refused, not sent elsewhere. | Keep the Bedrock lines as they are (still a permitted processor; the consent stays true). CTO decides whether Bedrock is reached some other way. The file-scan row on /trust ("Scans every uploaded file for malware", "Runs inside the region") needs a CTO fact check. |
| D8 | Hetzner's data processing agreement must be accepted on our Hetzner account before G6 ("our contract with Hetzner binds Hetzner") is true. Hetzner's own sub-processor for its Finnish site is to be read from its DPA. | Owner or CTO accepts it in the Hetzner console and records the date, before signing G6. |
| D9 | Short member lines name the provider ("hosted with Hetzner in Helsinki, Finland"), as the signed Milan lines named AWS. Alternative: the place only. | Keep the provider, as drafted. |
| D10 | Russian copies (website, place words) | Native writer updates them, or the Russian pages show English until then. |

---

## 17. After signing (for the builder, not for signing)

- Apply part 1 to part 12 word for word; generate `legal-v1.generated.ts` and the landing catalogues from them.
- Code that must follow the words: `residency-display.ts` needs `fi-helsinki` in `LABEL_KEY` and `CITY_KEY` (as it is
  in this worktree, the `satisfies Record<InterimRegionKey, …>` check fails typecheck); the trust map needs a
  Helsinki pin and an FI flag (`geo.ts`, `country-flag.tsx`); the wire types `CellInterimWire` and
  `OperatorInterimRegionWire` add `fi-helsinki`; `residency-signed-words.test.ts` pins the new signed words.
- Record the signature in Linear ACA-4070 and in the decision log.

---

## D11: Academorix AI notice 2026-12-09.1

**Status: SIGNED, 9 Dec 2026.** Signed by the owner in the CTO session chat, 9 Dec 2026 ~15:50Z: "okay draft
publish where the data currently stored". Applied on `production/hetzner` the same day: the "New" words below
in `packages/figentra/i18n/assets/lang/{en,ar}.json` and `AI_NOTICE_VERSION` `2026-12-09.1`
(`packages/academorix/domain/src/core/assistant/assistant.ts`).

**Why.** The notice an owner or admin accepts before turning on Academorix AI still says the data is hosted on Google
Cloud in Doha, Qatar, and names Amazon Bedrock (AWS) in Sweden as a second processor. The facts on 9 Dec 2026:

- Production is hosted with Hetzner in Helsinki, Finland: interim EU hosting, owner ruling 9 Dec 2026 (ACA-4070).
- AI requests go only to Anthropic (the Claude API) in the United States. Bedrock is off in production
  (`ai.provider.bedrock` defaults off since 9 Dec, commit 90e54b0ccd), and academies no longer choose a provider.
- Data sent to AI is not used to train models.

**This replaces A1.** A1 (part 6) changed only the hosting sentence and kept "Amazon Bedrock in the EU, Sweden",
which is no longer true. Sign D11 instead of A1. The version in part 15 ("Academy AI notice", `2026-12-09.1`) is the
version of D11.

**What was checked.** Every key of the notice: `console.assistant.notice.title`, `.sent`, `.to`, `.children`,
`.staff`, `.accept`, `.confirm`, `.cancel`. Only `.to` names Doha, Google Cloud or Bedrock. The other seven stay
word for word.

### D11.1 `console.assistant.notice.to`, the "To whom" line

| | English | العربية |
|---|---|---|
| Now (live, 2026-11-30.1) | To whom: your data is hosted on Google Cloud in Doha, Qatar. To answer a request, the facts it needs are processed outside Qatar by Academorix's sub-processors: Anthropic (the Claude API) in the United States, or Amazon Bedrock (AWS) in the EU (Sweden). It is not used to train AI models. | إلى من: تُستضاف بياناتك على Google Cloud في الدوحة، قطر. وللإجابة عن الطلب، تُعالَج الحقائق التي يحتاجها خارج قطر لدى معالجين فرعيين لأكاديموريكس: Anthropic (واجهة Claude البرمجية) في الولايات المتحدة، أو Amazon Bedrock (من AWS) في الاتحاد الأوروبي (السويد). ولا تُستخدم لتدريب نماذج الذكاء الاصطناعي. |
| New (proposed, 2026-12-09.1) | To whom: your data is hosted with Hetzner in Helsinki, Finland, for now. To answer a request, the facts it needs are processed in the United States by Academorix's sub-processor Anthropic (the Claude API). It is not used to train AI models. | إلى من: تُستضاف بيانات الأكاديمية حالياً لدى Hetzner في هلسنكي، فنلندا. وللإجابة عن الطلب، تُعالَج الحقائق التي يحتاجها في الولايات المتحدة لدى معالج فرعي لأكاديموريكس هو Anthropic (واجهة Claude البرمجية). ولا تُستخدَم لتدريب نماذج الذكاء الاصطناعي. |

What changes in the words:

- Place and provider: "Google Cloud in Doha, Qatar" becomes "Hetzner in Helsinki, Finland, for now", built like the
  other Hetzner lines in this pack (D9: name the provider; "for now" because the hosting is interim).
- One processor, not two: the Bedrock clause goes, and "sub-processors" becomes "sub-processor".
- "outside Qatar" goes. The sentence now says where the facts are processed: the United States.
- "It is not used to train AI models." stays word for word.

Arabic notes:

- This is screen text, not a voice script. The repo's rule for full vowels covers Arabic voice scripts
  (`apps/academorix/docs/src/internal/standards/docs.md`, Video). For screen text the AI voice guide asks for vowel
  marks only where a word could be misread (`apps/academorix/docs/src/internal/standards/ai-voice-and-tone.md`), so
  the catalogue line marks the passive verbs (تُستضاف، تُعالَج، تُستخدَم), as the signed line does.
- The possessive «بياناتك» becomes «بيانات الأكاديمية». A possessive ending would need a mark, and the mark would
  choose a gender for the reader. The academy wording avoids both and matches who accepts the notice (an owner or
  admin, for the academy).
- Brand and provider names stay in Latin letters (Hetzner, Anthropic, Claude), and «أكاديموريكس» stays as in the
  signed line.

Fully vowelled reading copy, for a voice-over or a native read only (the catalogue keeps the line above):

> إِلَى مَنْ: تُسْتَضَافُ بَيَانَاتُ الْأَكَادِيمِيَّةِ حَالِيًّا لَدَى Hetzner فِي هِلْسِنْكِي، فِنْلَنْدَا. وَلِلْإِجَابَةِ عَنِ الطَّلَبِ، تُعَالَجُ الْحَقَائِقُ الَّتِي يَحْتَاجُهَا فِي الْوِلَايَاتِ الْمُتَّحِدَةِ لَدَى مُعَالِجٍ فَرْعِيٍّ لِأَكَادِيمُورِيكْس هُوَ Anthropic (وَاجِهَةُ Claude الْبَرْمَجِيَّةُ). وَلَا تُسْتَخْدَمُ لِتَدْرِيبِ نَمَاذِجِ الذَّكَاءِ الِاصْطِنَاعِيِّ.

### D11.2 Facts to confirm before signing

- **Athlete data.** Requests that use athlete data are refused today, not sent: Bedrock is off in production,
  and the code sends athlete data to the Claude API only for an academy that chose the Claude API itself AND
  while the operator gate `ai.provider.anthropicAthleteData` is on (counsel-gated, ACA-2554). Since academies no
  longer choose a provider (commit 90e54b0ccd), turning the gate on alone does not change that: it needs a code
  change too (CTO). The line stays true either way: it says where facts go when a request is answered.
- **No training.** Anthropic's commercial terms for the Claude API are the basis of "not used to train AI models".
  CTO confirms the account is on those terms.
- **Hosting.** Same as D6 and D8: the Hetzner DPA accepted on our account, and backups kept in Helsinki.

### D11.3 What changes when signed

1. `console.assistant.notice.to` in `en.json` and `ar.json` takes the "New" words above, word for word.
2. `AI_NOTICE_VERSION` moves from `2026-11-30.1` to **`2026-12-09.1`**, in the same commit as the words, with a dated
   comment: hosting Hetzner Helsinki, Finland; one processor, Anthropic (Claude API) in the United States; Bedrock
   removed; no training unchanged.
3. **Re-acceptance.** AI runs for an academy only while its accepted version equals `AI_NOTICE_VERSION` (`aiRuns`).
   An academy that accepted `2026-11-30.1` reads as paused (`noticeOutdated: true` in `GET /ai/settings`) until an
   owner or admin accepts `2026-12-09.1` in Settings, AI. Each acceptance is recorded (who, when, version) in the
   `ai_settings.changed` audit event. Production on Hetzner started empty and the demo seed does not accept the
   notice, so if no academy has accepted yet, nobody is asked twice.
4. The pin test `packages/figentra/i18n/src/core/check/__tests__/ai-notice-model-neutral.test.ts` holds the
   `2026-11-30.1` words. It gets a new baseline (`2026-11-30.1` as old, `2026-12-09.1` as new) in the same commit.
5. Other languages: only `en` and `ar` carry this key today. Any other language gets native text after signing, never
   a copy of the English.
6. Records: `apps/academorix/docs/src/internal/policies/ai-consent-texts.md` (A9), the US inference DPIA addendum,
   the decision log and Linear ACA-4070.

### D11.4 Not in D11: other texts that still name Bedrock or Doha for AI

These are separate signed texts with their own versions, and they need their own decision (a D12) if Bedrock is
dropped from them:

- AI consent for families and adult athletes (C4): `mobile.safety.consentKind.ai.description` and `.descriptionSelf`
  name "Amazon Bedrock in the EU (Sweden)" and "outside Qatar" (`AI_CONSENT_TEXT_VERSION`).
- First-use family consent, processing point: `familyConsent.point.processing.body` names "AI features in Sweden
  (Amazon Bedrock)" (`FAMILY_CONSENT_WORDING_VERSION`).
- The Bedrock sub-processor line (P3), the website and Trust lines that name Bedrock (S10 and others), and the store
  disclosures (part 14).
- Product notes in Settings, AI (not signed text, but no longer true with Bedrock off):
  `console.assistant.settings.retention.athleteData` ("Requests that use athlete information run on Amazon Bedrock")
  and `console.assistant.settings.retention.amazonBedrock`.

Signature for D11: signed by the owner in the CTO session chat, "okay draft publish where the data currently
stored". Date: 9 Dec 2026 ~15:50Z.

---

## Recorded after signing (9 Dec 2026, for the CTO; nothing here changes a signed sentence)

- **D6, checked on the Hetzner host.** Backups are a nightly `pg_dump` of every database into
  `/work/academorix-prod/backups` on the same server (7 days kept; off-box copies wait for the owner's storage
  decision). There is no point-in-time recovery and no disk encryption on the host. So the signed place words are
  applied, but these lines still claim what the host does not do yet: S29 ("point-in-time recovery on", "encryption
  ... at rest"), B20, B21 and B23 ("with point-in-time recovery"), and the notice's encryption line (part 13, not
  sent). Either the host gets them, or those lines change first through a new signature.
- **D2.** Applied as "Milan never held academy data" (production starts empty): the Milan row and the Milan clauses
  are left out.
- **D10.** The Russian copies were changed by a mechanical place swap (Milan, Italy to Helsinki, Finland, with their
  cases; the provider and region code where the sentence named them), so no Russian page names Milan. A native
  writer still reads them.
