# AI consent and notice texts

Status: **draft for the owner.** One place for every consent and notice text about AI, in English,
Arabic and Russian. Plan: `docs/plans/ai-full-scope-2026-11-11.md` section 10, item 2.

- **Part A, Academorix AI: live.** Copied word for word from the code on 2026-11-12. The source of
  each text is named. If this file and the code differ, the code is what people see.
- **Part B, video analysis: DRAFT — for owner and counsel.** The texts follow
  `docs/policies/dpia-video-analysis.md` and its proposed defaults (raw video 30 days, video stored
  and analysed only on Google Cloud in Doha, Qatar (me-central1), no face recognition). Redrafted
  2026-11-27 for ADR 0073: every region sentence in part B names Doha only. The live texts in code
  (text version `2026-11-23.1`) still carry the earlier region wording until a new text version is
  adopted. If the owner changes a default, the texts change with it.
- **Part C, on-device dictation: new.** Not built. Plan section 4: "dictation on mobile (on-device
  speech to text, text only is sent)".

**Every Arabic and Russian text in this file is a DRAFT for the owner's native read**, including the
live ones in part A: the repo records no native read of them. Arabic is Modern Standard Arabic, with
vowel marks only where a word could be misread (mostly passive verbs such as يُرسَل).

**Digits in Arabic (default applied 2026-11-12, waiting for Qossai's read).** Consent and legal text
uses Arabic-Indic digits (١٨, ٣٠), as the approved strings do. AI replies and figures use Latin digits,
as the product does (`docs/standards/ai-voice-and-tone.md` section 3 says the same).

Model review 2026-11-12 (`NATIVE-READ-AI-AR-RU-2026-11-12`): its fixes and judgement defaults are
applied below. They are still drafts for Qossai's native read.

**One term per concept** in this file:

| Concept | English | Arabic | Russian |
| --- | --- | --- | --- |
| The AI | Academorix AI | ذكاء Academorix الاصطناعي | ИИ Academorix |
| Guardian | guardian | وليّ الأمر | опекун |
| Consent Centre | Consent Centre | مركز الموافقات | Центр согласий |
| Video analysis | video analysis | تحليل الفيديو | видеоанализ |
| Raw video | raw video | الفيديو الخام | исходное видео |
| Clip | clip | مقطع | клип |
| Shirt number | shirt number | رقم القميص | номер на футболке |
| Face recognition | face recognition | التعرّف على الوجه | распознавание лиц |
| Dictation | dictation | الإملاء | диктовка |

---

## Part A. Academorix AI (live)

**Where processing happens (owner decision 2026-11-12).** Academorix AI is on from day 1 for every
academy, UAE included, once the owner signs the AI addendum. Data is stored in the UAE. AI processing
runs outside the UAE as a recorded exception to the owner's data rule. There are exactly two
providers: the Anthropic Claude API directly (AI SDK, no gateway, `inference_geo` "us", United
States), and Amazon Bedrock running Z.ai GLM-5 only (hosted by AWS, eu-north-1 Stockholm only,
in-region) only while `ai.provider.bedrock` is on. The owner confirmed this directly to the launch
session on 2026-11-12: AI on for every academy, UAE included; processing outside the UAE is the
recorded exception; storage stays in the UAE; defaults off until signed. GLM-5 is text-only, so web search, image steps and prompt caching stay on
the Claude API. See section 1a of `docs/policies/dpia-ai-agent-addendum.md`.

**A9 is in code since 2026-11-13 (branch backlog/ai-w2-notice).** The A1, A2 and A2a lines below
that said "the United States" only are replaced in code by the A9 wording (English final; Arabic and
Russian DRAFT for native read): the data is stored in the UAE and processed outside it by the Claude
API (United States) or Amazon Bedrock (EU, Sweden). `AI_NOTICE_VERSION` is `2026-11-13.1`, and every
new `ai` consent decision records `AI_CONSENT_TEXT_VERSION` (`2026-11-13.1`). Sections A1, A2 and A2a
keep the earlier lines as the record of what was accepted before that date.

### A1. Academy notice (owner or admin turns AI on)

Shown in the console under Settings → AI before AI can be turned on
(`apps/console/src/components/dashboard/settings/ai-page.tsx`). Keys `console.assistant.notice.*` in
`packages/figentra/i18n/locales/{en,ar,ru}.json`. The server refuses to turn AI on unless the admin
accepted the current version, `AI_NOTICE_VERSION = "2026-11-13.1"` (was `"2026-11-11.3"` for the
text below; `packages/academorix/domain/src/assistant.ts`). **Any change to these texts needs a
version bump.** An academy that accepted an older version reads as off until an owner or admin
accepts the new one; Settings → AI says the notice changed (`noticeOutdated`, decision D3).
The current version is `2026-11-30.1` (see the A9 block "model-neutral"; the lines below are the earlier record).

**English**

- Title: Before you turn on Academorix AI
- What is sent: only the facts a request needs, such as sessions, attendance, assessments and a
  child's first name, age and teams. Never medical, safeguarding or message records.
- To whom: Anthropic (the Claude API) processes it in the United States as Academorix's
  sub-processor. It is not used to train AI models.
- Children: a child's data is used only after their guardian says yes to AI for that child.
- Staff must not type health or safeguarding details into AI.
- Checkbox: I have read this and accept it for the academy
- Button: Turn on Academorix AI · Cancel

**Arabic (DRAFT for native read; live)**

- العنوان: قبل تشغيل ذكاء Academorix الاصطناعي
- ما يُرسَل: الحقائق التي يحتاجها الطلب فقط، مثل الحصص والحضور والتقييمات والاسم الأول للطفل وعمره
  وفرقه. لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل.
- إلى من: تعالجها Anthropic (واجهة Claude البرمجية) في الولايات المتحدة بصفتها معالجاً فرعياً لـ
  Academorix. ولا تُستخدم لتدريب نماذج الذكاء الاصطناعي.
- الأطفال: لا تُستخدم بيانات الطفل إلا بعد موافقة وليّ أمره على استخدام الذكاء الاصطناعي لهذا الطفل.
- يجب ألا يكتب الموظفون أي تفاصيل صحية أو تتعلق بحماية الأطفال في الذكاء الاصطناعي.
- مربع الاختيار: قرأتُ هذا وأوافق عليه نيابةً عن الأكاديمية
- الزر: تشغيل ذكاء Academorix الاصطناعي · إلغاء

**Russian (DRAFT for native read; live)**

- Заголовок: Прежде чем включить ИИ Academorix
- Что передаётся: только факты, нужные для запроса, например занятия, посещаемость, оценки, а также
  имя, возраст и команды ребёнка. Никогда — медицинские записи, записи о защите детей или сообщения.
- Кому: Anthropic (Claude API) обрабатывает их в США как субобработчик Academorix. Данные не
  используются для обучения моделей ИИ.
- Дети: данные ребёнка используются только после того, как его опекун разрешит ИИ для этого ребёнка.
- Сотрудникам нельзя вводить в ИИ сведения о здоровье и о защите детей.
- Флажок: Я прочитал(а) это и принимаю от имени академии
- Кнопка: Включить ИИ Academorix · Отмена

### A2. Per-child consent (Consent Centre, kind `ai`)

Opt-in: no decision means no. A guardian decides for a child; an athlete from 18 decides their own.

**From 18, AI is stricter than every other kind, on purpose (CTO ruling (2), ACA-2584 r8, 28 Nov).**
For every other Consent Centre kind the guardian's answer from the athlete's childhood stands until
the athlete answers (R6). For `ai` it does not: a guardian's answer stops counting on the 18th
birthday, and Academorix AI stays off for the athlete until they answer themself in their own
Consent Centre. This is the intended rule, not a gap: an adult's data goes to AI only on the
adult's own yes. Code: `GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS` and `adultCountedEntries` in
`packages/academorix/domain/src/safety/consent.ts`, applied by safety's `consentEntriesFor`;
domain test "intended exception: a guardian's AI answer stops counting at 18 and AI stays off until
the adult answers, while every other kind keeps the childhood answer".

English source: `CONSENT_CENTER_LABELS.ai` in `packages/academorix/domain/src/safety/consent.ts`.
Catalog keys: `mobile.safety.consentKind.ai.label`, `mobile.safety.consentKind.ai.description`,
`mobile.safety.consentKind.ai.descriptionSelf`, `console.care.safety.kit.consentKind.ai`.

The text below is the fix/ai-launch version (review F8, 2026-11-12). It changed after the owner's
11-11 approval: it now also names squad role, shirt number, register status, session balances,
invoice lines and answers the family reads. **People accept this text, so it needs Qossai's native
read before it ships.**

**English**

- Label: Academorix AI
- Description: Your child's first name, age, teams, squad role and shirt number, attendance and
  register status, assessment results, and your session balances and invoice lines may be sent to
  Academorix AI (Anthropic's Claude API, in the United States). It drafts briefs and suggestions for
  coaches, and answers you read directly in the app. Never medical, safeguarding or message records,
  and never used to train AI.

**Arabic (DRAFT for native read; fix/ai-launch)**

- التسمية: ذكاء Academorix الاصطناعي
- الوصف: قد يُرسَل الاسم الأول لطفلك وعمره وفرقه ودوره في الفريق ورقم قميصه وحضوره وحالته في سجل
  الحضور ونتائج تقييماته، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء Academorix الاصطناعي (واجهة Claude
  البرمجية من Anthropic، في الولايات المتحدة). يصوغ موجزات واقتراحات للمدرّبين، وإجابات تقرؤها مباشرة
  في التطبيق. لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب
  الذكاء الاصطناعي.

**Russian (DRAFT for native read; fix/ai-launch)**

- Название: ИИ Academorix
- Описание: Имя ребёнка, возраст, команды, роль в составе и номер на футболке, посещаемость и отметки
  в журнале, результаты оценок, а также ваш остаток занятий и позиции счетов могут передаваться ИИ
  Academorix (Claude API компании Anthropic, в США). Он готовит сводки и рекомендации для тренеров и
  ответы, которые вы читаете прямо в приложении. Никогда — медицинские записи, записи о защите детей
  или сообщения, и никогда для обучения ИИ.

**A2a. Adult athlete wording (fix/ai-launch, review F12).** An athlete from 18 decides their own `ai`
consent (Settings → Privacy → "Academorix AI and my data"), in the first person. Keys
`mobile.safety.consentKind.ai.descriptionSelf`, `mobile.safety.consents.introSelf`,
`mobile.safety.consents.followBodySelf`.

- English: Your first name, age, teams, squad role and shirt number, attendance and register status,
  assessment results, and your session balances and invoice lines may be sent to Academorix AI
  (Anthropic's Claude API, in the United States). It drafts briefs and suggestions for your coaches,
  and answers you read directly in the app. Never medical, safeguarding or message records, and never
  used to train AI.
- Arabic (DRAFT for native read): قد يُرسَل اسمك الأول وعمرك وفرقك ودورك في الفريق ورقم قميصك وحضورك
  وحالتك في سجل الحضور ونتائج تقييماتك، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء Academorix الاصطناعي
  (واجهة Claude البرمجية من Anthropic، في الولايات المتحدة). يصوغ موجزات واقتراحات لمدرّبيك، وإجابات
  تقرؤها مباشرة في التطبيق. لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم
  أبداً لتدريب الذكاء الاصطناعي.
- Russian (DRAFT for native read): Ваше имя, возраст, команды, роль в составе и номер на футболке,
  посещаемость и отметки в журнале, результаты оценок, а также ваш остаток занятий и позиции счетов
  могут передаваться ИИ Academorix (Claude API компании Anthropic, в США). Он готовит сводки и
  рекомендации для ваших тренеров и ответы, которые вы читаете прямо в приложении. Никогда —
  медицинские записи, записи о защите детей или сообщения, и никогда для обучения ИИ.
- Intro, English: Decide whether Academorix AI may use your data. Every change is recorded with who
  and when.
- Intro, Arabic (DRAFT for native read): قرّر ما إذا كان يجوز لذكاء Academorix الاصطناعي استخدام
  بياناتك. يُسجَّل كل تغيير مع اسم من أجراه ووقته.
- Intro, Russian (DRAFT for native read): Решите, может ли ИИ Academorix использовать ваши данные.
  Каждое изменение записывается с указанием, кто и когда его внёс.
- After a change, English: The academy follows this for you from now on.
- After a change, Arabic (DRAFT for native read): ستلتزم الأكاديمية بهذا بخصوصك من الآن فصاعدًا.
- After a change, Russian (DRAFT for native read): С этого момента академия будет соблюдать это
  решение в отношении вас.

### A3. Line under every AI text box

Keys `console.assistant.freeTextGuard`, `mobile.ai.freeTextGuard`.

- English: Do not include health or safeguarding details.
- Arabic (DRAFT for native read; live): لا تكتب أي تفاصيل صحية أو تتعلق بحماية الأطفال.
- Russian (DRAFT for native read; live): Не указывайте сведения о здоровье и о защите детей.

### A4. AI not allowed for this athlete

Keys `console.assistant.error.noConsent`, `mobile.ai.error.noConsent`.

- English: Academorix AI isn't allowed for this athlete. A guardian (or the athlete, from 18) can
  allow it in the Consent Centre.
- Arabic (DRAFT for native read; live): ذكاء Academorix الاصطناعي غير مسموح به لهذا الرياضي. يمكن
  لوليّ الأمر (أو للرياضي نفسه من سن ١٨) السماح به في مركز الموافقات.
- Russian (DRAFT for native read; live): ИИ Academorix не разрешён для этого спортсмена. Опекун (или
  сам спортсмен с 18 лет) может разрешить его в Центре согласий.

### A5. Athletes under 18

Server string `MINOR_AI_OFF` in `services/insights/assistant/minors.ts` (English only today).

- English (live): Academorix AI is not available for athletes under 18
- Arabic (DRAFT for native read; new): ذكاء Academorix الاصطناعي غير متاح للرياضيين دون سن ١٨
- Russian (DRAFT for native read; new): ИИ Academorix недоступен спортсменам младше 18 лет

### A6. Health, injury or safeguarding questions

`CANT_HELP` in `services/insights/assistant/chat-agent.ts` (`agent/local-answers.ts` on
backlog/ai-phase0, where the name below is applied). The Arabic and Russian are already marked "DRAFT
for native read" in the code. The name follows open decision 1 (default applied).

- English: Academorix AI can't help with health, injury or safeguarding questions. Please contact the
  academy directly.
- Arabic (DRAFT for native read; live): لا يستطيع ذكاء Academorix الاصطناعي المساعدة في الأسئلة
  المتعلقة بالصحة أو الإصابات أو حماية الأطفال. يُرجى التواصل مع الأكاديمية مباشرة.
- Russian (DRAFT for native read; live): ИИ Academorix не может помочь с вопросами о здоровье, травмах
  или защите детей. Пожалуйста, обратитесь в академию напрямую.

### A7. What AI never sees (mobile)

Keys `mobile.ai.error.denied`, `mobile.ai.sheet.privateScreen`. Proposed wording with the name from
open decision 1 (default applied); the live catalog still says "Academorix AI".

- English: Academorix AI never looks at safeguarding or medical records. · Academorix AI never sees
  safeguarding or medical information, so it has nothing to offer on this screen.
- Arabic (DRAFT for native read): لا يطّلع ذكاء Academorix الاصطناعي أبدًا على سجلات الحماية أو
  السجلات الطبية. · لا يطّلع ذكاء Academorix الاصطناعي أبدًا على معلومات الحماية أو المعلومات الطبية،
  لذلك ليس لديه ما يقدّمه في هذه الشاشة.
- Russian (DRAFT for native read): ИИ Academorix никогда не смотрит записи о защите детей и
  медицинские данные. · ИИ Academorix никогда не видит сведения о защите детей и медицинские данные,
  поэтому на этом экране он ничем не поможет.

### A8. Notes on the live texts (for the owner)

1. **The name drifts in Arabic and Russian.** The notice and the consent use ذكاء Academorix الاصطناعي
   and ИИ Academorix. Other live strings (A6, A7, `settings.item.ai.description`,
   `mobile.wallet.ai.description`) keep "Academorix AI" untranslated. Recommended: use the notice and
   consent form everywhere, because those are the texts people accept. Applied 2026-11-12 in this
   file (A6, A7), on backlog/ai-phase0 (`CANT_HELP`, workflow inbox titles, `mobile.ai.steps.label`)
   and on fix/ai-launch-followups (`setting.ai.noticeAccepted.description`); the public website keeps
   «Academorix AI».
2. **Wearable data is not named.** `docs/AI.md` section 2.3 allows wearable aggregates (consented
   only) in the coach brief. The AI services do not read wearable data today. If they start to, the
   consent description (A2) and the notice (A1) must name it, and `AI_NOTICE_VERSION` must change.
3. **Adult athletes** have their own first-person text on fix/ai-launch (A2a).

### A9. Corrected wording for where processing happens (in code 2026-11-13)

Owner decision 2026-11-12 (Part A note above). Each text names both places processing can run, so it
stays true if `ai.provider.bedrock` is turned on later, and says the data is stored in the UAE. Only
the lines that change are shown; the rest of A1, A2 and A2a stay as they are.

**Versions (shipped 2026-11-13).** A1: `AI_NOTICE_VERSION` bumped from `2026-11-11.3` to
`2026-11-13.1`; addendum decision D3 applies (an academy that accepted the old version reads as off
until an owner or admin accepts the new one, and Settings → AI says why). A2 and A2a: the consent
ledger (`consents.text_version`, safety migration 6) now records which wording each new decision
was given against, `AI_CONSENT_TEXT_VERSION = "2026-11-13.1"`; decisions recorded before carry none.
The same answer given again to a newer wording is recorded as a new decision. The mobile consent
history shows the version. The Bedrock wording says "the EU (Sweden)": Bedrock runs only in
eu-north-1 (Stockholm). The public AI page (`apps/web/lib/marketing/content/docs/ai.ts`) changed its
three "processed in the United States" lines in the same change (Arabic and Russian DRAFT).

**A1, the "To whom" line**

- English (final): To whom: your data is stored in the UAE. To answer a request, the facts it needs
  are processed outside the UAE by Academorix's sub-processors: Anthropic (the Claude API) in the
  United States, or Amazon Bedrock (AWS, running the GLM-5 model) in the EU (Sweden), if Academorix
  switches to it. It is not used to train AI models.
- Arabic (DRAFT for native read): إلى من: تُخزَّن بياناتك في الإمارات. وللإجابة عن الطلب، تُعالَج
  الحقائق التي يحتاجها خارج الإمارات لدى معالجين فرعيين لـ Academorix: Anthropic (واجهة Claude
  البرمجية) في الولايات المتحدة، أو Amazon Bedrock (من AWS، بنموذج GLM-5) في الاتحاد الأوروبي (السويد)
  إذا انتقلت Academorix إليه. ولا تُستخدم لتدريب نماذج الذكاء الاصطناعي.
- Russian (DRAFT for native read): Кому: ваши данные хранятся в ОАЭ. Чтобы ответить на запрос,
  нужные факты обрабатываются за пределами ОАЭ субобработчиками Academorix: Anthropic (Claude API) в
  США или Amazon Bedrock (AWS, модель GLM-5) в ЕС (Швеция), если Academorix перейдёт на него. Данные не
  используются для обучения моделей ИИ.

**A1, the "To whom" line, model-neutral (ACA-2872 r6, 2026-11-30; HELD for owner sign-off)**

The three lines above are the record of the 2026-11-13 wording. The text in code before this change
was the 2026-11-23.1 wording (ACA-2125: hosted on Google Cloud in Doha, Qatar, not "stored in the
UAE"). It still said "running the GLM-5 model" and "if Academorix switches to it", both stale:
production runs on Amazon Bedrock since 2026-11-26 (ACA-2391) with several model tiers. The new
text names no model and has no "switches to" clause, so it stays true however the model tiers
change. Every processor, place, hosting and no-training statement is word for word the same; only
the model clause changed. A model is never named in the notice: a change of model is not a change
of processor, place or purpose.

**Version.** `AI_NOTICE_VERSION` moves from `2026-11-23.1` to `2026-11-30.1`, one bump
(`packages/academorix/domain/src/assistant.ts`). Addendum decision D3 applies: every academy whose
stored `ai.noticeAccepted` is not `2026-11-30.1` reads as AI off until an owner or admin accepts the
new notice in Settings → AI (`noticeOutdated`). `AI_CONSENT_TEXT_VERSION` (the guardians' consent
ledger, `2026-11-23.1`) is not changed: this change touches the academy notice only.

- English (old, in code until this change): To whom: your data is hosted on Google Cloud in Doha,
  Qatar. To answer a request, the facts it needs are processed outside Qatar by Academorix's
  sub-processors: Anthropic (the Claude API) in the United States, or Amazon Bedrock (AWS, running
  the GLM-5 model) in the EU (Sweden), if Academorix switches to it. It is not used to train AI
  models.
- English (new): To whom: your data is hosted on Google Cloud in Doha, Qatar. To answer a request,
  the facts it needs are processed outside Qatar by Academorix's sub-processors: Anthropic (the
  Claude API) in the United States, or Amazon Bedrock (AWS) in the EU (Sweden). It is not used to
  train AI models.
- Arabic (new, DRAFT for native read): إلى من: تُستضاف بياناتك على Google Cloud في الدوحة، قطر.
  وللإجابة عن الطلب، تُعالَج الحقائق التي يحتاجها خارج قطر لدى معالجين فرعيين لـ Academorix:
  Anthropic (واجهة Claude البرمجية) في الولايات المتحدة، أو Amazon Bedrock (من AWS) في الاتحاد
  الأوروبي (السويد). ولا تُستخدم لتدريب نماذج الذكاء الاصطناعي.
- Russian (new, DRAFT for native read): Кому: ваши данные размещены в Google Cloud в Дохе, Катар.
  Чтобы ответить на запрос, нужные факты обрабатываются за пределами Катара субобработчиками
  Academorix: Anthropic (Claude API) в США или Amazon Bedrock (AWS) в ЕС (Швеция). Данные не
  используются для обучения моделей ИИ.

Only `console.assistant.notice.to` changes, in `en.json`, `ar.json` and `ru.json`: the three
catalogues that carry it. The twelve newer languages keep it out and fall back to English until a
native reader translates a hosting text (ACA-2125, `data-hosting-claims.test.ts`). Not changed here
(same stale clause, separate decisions): the guardian and adult-athlete consent descriptions
(`mobile.safety.consentKind.ai.description` and `.descriptionSelf`, A2 and A2a below),
`docs/policies/sub-processors.md` and the DPIA addendum. (Closed by ACA-2872 r7: see "A2 and A2a,
model-neutral" below, `sub-processors.md` and the amendment note in the DPIA addendum.)

**A2, the guardian's description**

- English (final): Your child's first name, age, teams, squad role and shirt number, attendance and
  register status, assessment results, and your session balances and invoice lines may be sent to
  Academorix AI, outside the UAE: Anthropic's Claude API in the United States, or Amazon Bedrock in
  the EU (Sweden) if Academorix switches to it. The data itself stays stored in the UAE. It drafts briefs
  and suggestions for coaches, and answers you read directly in the app. Never medical, safeguarding
  or message records, and never used to train AI.
- Arabic (DRAFT for native read): قد يُرسَل الاسم الأول لطفلك وعمره وفرقه ودوره في الفريق ورقم قميصه
  وحضوره وحالته في سجل الحضور ونتائج تقييماته، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء Academorix
  الاصطناعي خارج الإمارات: واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon Bedrock في
  الاتحاد الأوروبي (السويد) إذا انتقلت Academorix إليه. وتبقى البيانات نفسها مخزّنة في الإمارات. يصوغ
  موجزات واقتراحات للمدرّبين، وإجابات تقرؤها مباشرة في التطبيق. لا تُرسَل أبداً السجلات الطبية أو سجلات
  الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء الاصطناعي.
- Russian (DRAFT for native read): Имя ребёнка, возраст, команды, роль в составе и номер на футболке,
  посещаемость и отметки в журнале, результаты оценок, а также ваш остаток занятий и позиции счетов
  могут передаваться ИИ Academorix за пределы ОАЭ: в Claude API компании Anthropic в США или, если
  Academorix перейдёт на него, в Amazon Bedrock в ЕС (Швеция). Сами данные хранятся в ОАЭ. ИИ готовит
  сводки и рекомендации для тренеров и ответы, которые вы читаете прямо в приложении. Никогда —
  медицинские записи, записи о защите детей или сообщения, и никогда для обучения ИИ.

**A2a, the adult athlete's description**

- English (final): Your first name, age, teams, squad role and shirt number, attendance and register
  status, assessment results, and your session balances and invoice lines may be sent to Academorix
  AI, outside the UAE: Anthropic's Claude API in the United States, or Amazon Bedrock in the EU
  (Sweden) if Academorix switches to it. Your data itself stays stored in the UAE. It drafts briefs and
  suggestions for your coaches, and answers you read directly in the app. Never medical, safeguarding
  or message records, and never used to train AI.
- Arabic (DRAFT for native read): قد يُرسَل اسمك الأول وعمرك وفرقك ودورك في الفريق ورقم قميصك وحضورك
  وحالتك في سجل الحضور ونتائج تقييماتك، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء Academorix الاصطناعي خارج
  الإمارات: واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon Bedrock في الاتحاد
  الأوروبي (السويد) إذا انتقلت Academorix إليه. وتبقى بياناتك نفسها مخزّنة في الإمارات. يصوغ موجزات
  واقتراحات لمدرّبيك، وإجابات تقرؤها مباشرة في التطبيق. لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية
  أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء الاصطناعي.
- Russian (DRAFT for native read): Ваше имя, возраст, команды, роль в составе и номер на футболке,
  посещаемость и отметки в журнале, результаты оценок, а также ваш остаток занятий и позиции счетов
  могут передаваться ИИ Academorix за пределы ОАЭ: в Claude API компании Anthropic в США или, если
  Academorix перейдёт на него, в Amazon Bedrock в ЕС (Швеция). Сами ваши данные хранятся в ОАЭ. ИИ
  готовит сводки и рекомендации для ваших тренеров и ответы, которые вы читаете прямо в приложении.
  Никогда — медицинские записи, записи о защите детей или сообщения, и никогда для обучения ИИ.

These texts carry no digits, so the Arabic-Indic digit rule has nothing to apply to here.

**A2 and A2a, model-neutral (ACA-2872 r7, 2026-11-30; owner-approved, DRAFT for native read in ar and ru)**

The A2 and A2a lines above are the 2026-11-13 record (stored in the UAE). The text in code before
this change was the 2026-11-23.1 wording (ACA-2125: hosted on Google Cloud in Doha, Qatar). Neither
description names a model, but both still said "if Academorix switches to it": production runs on
Amazon Bedrock since 2026-11-26 (ACA-2391), so the condition is stale. The new texts drop that
clause and nothing else, the same correction r6 made for the academy notice (A1, "model-neutral"
above). Every processor, place, hosting and no-training statement is word for word the same, in en,
ar and ru. A model is never named here: a change of model is not a change of processor, place or
purpose.

**Version.** `AI_CONSENT_TEXT_VERSION` moves from `2026-11-23.1` to `2026-11-30.1`, one bump
(`packages/academorix/domain/src/safety/consent.ts`); A2 and A2a share it because they share the
consent ledger. A yes recorded against `2026-11-23.1` no longer counts as current
(`consentGrantCurrent`), so Academorix AI runs without that child's (or that athlete's) data until
the guardian or the adult athlete answers again in the Consent Centre; the ledger keeps the old
decision with the version it was given against. The mechanism is unchanged. `AI_NOTICE_VERSION` is
not changed again (`2026-11-30.1` from r6): the academy notice text is not touched here. The domain
text `CONSENT_CENTER_LABELS.ai.description` carries the same new English as
`mobile.safety.consentKind.ai.description`.

**Integration with 22d (ACA-2630, 30 Nov 2026).** r7 and the ACA-2499 match video passage (A11,
`2026-11-28.1`) reached development on two branches. The integrated text is the r7 text followed by
the match video passage, in en and ar, so `AI_CONSENT_TEXT_VERSION` moves to `2026-11-30.2`: a yes
to `2026-11-28.1` (still with the condition) or to `2026-11-30.1` (without the passage) asks again.
Russian has no native review recorded (CTO ruling 29 Nov, i18n `legalTexts`), so ru carries neither
description, nor the r6 notice line, and its readers get the approved English.

- **A2, the guardian's description**
  - English (old, in code until this change): Your child's first name, age, teams, squad role and
    shirt number, attendance and register status, assessment results, and your session balances and
    invoice lines may be sent to Academorix AI, outside Qatar: Anthropic's Claude API in the United
    States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it. The data itself is
    hosted on Google Cloud in Doha, Qatar. It drafts briefs and suggestions for coaches, and answers
    you read directly in the app. Never medical, safeguarding or message records, and never used to
    train AI.
  - English (new): Your child's first name, age, teams, squad role and shirt number, attendance and
    register status, assessment results, and your session balances and invoice lines may be sent to
    Academorix AI, outside Qatar: Anthropic's Claude API in the United States, or Amazon Bedrock in
    the EU (Sweden). The data itself is hosted on Google Cloud in Doha, Qatar. It drafts briefs and
    suggestions for coaches, and answers you read directly in the app. Never medical, safeguarding
    or message records, and never used to train AI.
  - Arabic (new, DRAFT for native read): قد يُرسَل الاسم الأول لطفلك وعمره وفرقه ودوره في الفريق
    ورقم قميصه وحضوره وحالته في سجل الحضور ونتائج تقييماته، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء
    Academorix الاصطناعي خارج قطر: واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon
    Bedrock في الاتحاد الأوروبي (السويد). وتُستضاف البيانات نفسها على Google Cloud في الدوحة، قطر.
    يصوغ موجزات واقتراحات للمدرّبين، وإجابات تقرؤها مباشرة في التطبيق. لا تُرسَل أبداً السجلات
    الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء الاصطناعي.
  - Russian (new, DRAFT for native read): Имя ребёнка, возраст, команды, роль в составе и номер на
    футболке, посещаемость и отметки в журнале, результаты оценок, а также ваш остаток занятий и
    позиции счетов могут передаваться ИИ Academorix за пределы Катара: в Claude API компании
    Anthropic в США или в Amazon Bedrock в ЕС (Швеция). Сами данные размещены в Google Cloud в Дохе,
    Катар. ИИ готовит сводки и рекомендации для тренеров и ответы, которые вы читаете прямо в
    приложении. Никогда — медицинские записи, записи о защите детей или сообщения, и никогда для
    обучения ИИ.
- **A2a, the adult athlete's description**
  - English (old, in code until this change): Your first name, age, teams, squad role and shirt
    number, attendance and register status, assessment results, and your session balances and
    invoice lines may be sent to Academorix AI, outside Qatar: Anthropic's Claude API in the United
    States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Your data itself is
    hosted on Google Cloud in Doha, Qatar. It drafts briefs and suggestions for your coaches, and
    answers you read directly in the app. Never medical, safeguarding or message records, and never
    used to train AI.
  - English (new): Your first name, age, teams, squad role and shirt number, attendance and register
    status, assessment results, and your session balances and invoice lines may be sent to
    Academorix AI, outside Qatar: Anthropic's Claude API in the United States, or Amazon Bedrock in
    the EU (Sweden). Your data itself is hosted on Google Cloud in Doha, Qatar. It drafts briefs and
    suggestions for your coaches, and answers you read directly in the app. Never medical,
    safeguarding or message records, and never used to train AI.
  - Arabic (new, DRAFT for native read): قد يُرسَل اسمك الأول وعمرك وفرقك ودورك في الفريق ورقم قميصك
    وحضورك وحالتك في سجل الحضور ونتائج تقييماتك، وأرصدة حصصك وبنود فواتيرك، إلى ذكاء Academorix
    الاصطناعي خارج قطر: واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو Amazon Bedrock في
    الاتحاد الأوروبي (السويد). وتُستضاف بياناتك نفسها على Google Cloud في الدوحة، قطر. يصوغ موجزات
    واقتراحات لمدرّبيك، وإجابات تقرؤها مباشرة في التطبيق. لا تُرسَل أبداً السجلات الطبية أو سجلات
    الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء الاصطناعي.
  - Russian (new, DRAFT for native read): Ваше имя, возраст, команды, роль в составе и номер на
    футболке, посещаемость и отметки в журнале, результаты оценок, а также ваш остаток занятий и
    позиции счетов могут передаваться ИИ Academorix за пределы Катара: в Claude API компании
    Anthropic в США или в Amazon Bedrock в ЕС (Швеция). Сами ваши данные размещены в Google Cloud в
    Дохе, Катар. ИИ готовит сводки и рекомендации для ваших тренеров и ответы, которые вы читаете
    прямо в приложении. Никогда — медицинские записи, записи о защите детей или сообщения, и никогда
    для обучения ИИ.

The removed clauses, per language: English " if Academorix switches to it" (no comma before it in
these two texts, unlike the notice, so the sentence now ends "in the EU (Sweden)."); Arabic " إذا
انتقلت Academorix إليه"; Russian ", если Academorix перейдёт на него," (so "в США или, если
Academorix перейдёт на него, в Amazon Bedrock" becomes "в США или в Amazon Bedrock"). Only the three
catalogues that carry the keys change (`en.json`, `ar.json`, `ru.json`): the other twelve languages
do not hold `mobile.safety.consentKind.ai.description` or `.descriptionSelf` and fall back to
English until a native reader translates a hosting text (ACA-2125, `data-hosting-claims.test.ts`).
The Arabic and Russian are the old texts with the clause removed: natural and grammatical, but not a
fresh native rewrite. These texts carry no digits.

### A10. What the phase 4 features add to A2 (DRAFT for the owner, not in code)

The 2026-11-13 safety review found that phase 4 sends children's data that A2 does not name yet:
match facts for the half-time talk points and match reports (minutes played, goals, assists,
substitutions), story captions (a first name in a caption written by AI, only with photo consent as
well), coaches' Studio session drafts (a child's name on a board token) and the finance tools
(invoice lines with the child's first name and team, already in A2 as "invoice lines"). Each feature
already sends a child's data only with that child's AI yes, and its flag is off everywhere. **No live
string changes here**: A2 stays as `backlog/ai-w2-notice` leaves it. Before any of those flags turns
on in production, the owner decides whether A2 names them. Proposed English addition, after
"assessment results,":

- English (proposed): "match minutes, goals and assists, their first name in a team story caption
  (only with photo consent too),"
- Arabic and Russian: written after the owner approves the English, then a native read (Qossai).

**Decision taken, 26 Nov 2026 (CTO, "apply all recommendations"; ACA-1419).** A2 and A2a name the
phase 4 data. The texts below go to counsel and the owner in the AI sign pack
(`docs/reviews/ai-sign-pack-2026-11-26/README.md`, part C); still not in code. They ship together
with the "Ask about this match" passage (`draft-video-ask-consent-wording-2026-11-17.md`) as one new
text version, proposed `AI_CONSENT_TEXT_VERSION = "2026-11-26.1"`. Each is inserted after
"assessment results," (Arabic: after «ونتائج تقييماته» / «ونتائج تقييماتك»; Russian: after
«результаты оценок,»).

**A2 addition, guardian**

- English (final for counsel): match minutes, goals and assists, their first name in a team story
  caption (only with photo consent too),
- Arabic (DRAFT for native read): ودقائق لعبه في المباريات وأهدافه وتمريراته الحاسمة، واسمه الأول في
  تعليق على قصة الفريق (فقط إذا وُجدت موافقة على الصور أيضاً)،
- Russian (DRAFT for native read): минуты на поле в матчах, голы и голевые передачи, имя ребёнка в
  подписи к истории команды (только при наличии и согласия на фото),

**A2a addition, adult athlete**

- English (final for counsel): your match minutes, goals and assists, your first name in a team story
  caption (only with photo consent too),
- Arabic (DRAFT for native read): ودقائق لعبك في المباريات وأهدافك وتمريراتك الحاسمة، واسمك الأول في
  تعليق على قصة الفريق (فقط إذا وُجدت موافقة على الصور أيضاً)،
- Russian (DRAFT for native read): ваши минуты на поле в матчах, голы и голевые передачи, ваше имя в
  подписи к истории команды (только при наличии и согласия на фото),

Earlier yes answers stay in force and the new words show at the family's next Consent Centre visit,
unless counsel rules that a fresh yes is needed (sign pack part C, question 1).

If the wording changes, the consent ledger should record a text version with each decision first
(A9), so a guardian's earlier yes can be matched to the words they saw.

### A11. Match video passage in A2 and A2a (in code 2026-11-28, ACA-2499)

CTO decision of 26 Nov 2026 on ACA-1422 (owner, "apply all recommendations"): video questions are
allowed for academies outside the US behind the academy setting `ai.video.ask.outsideUs` (off by
default; an owner or admin turns it on in Settings → AI after accepting
`setting.ai.video.ask.outsideUs.description`, version `VIDEO_OUTSIDE_US_WORDING_VERSION`), and each
child's guardian consent is required. The family passage drafted in
`draft-video-ask-consent-wording-2026-11-17.md` section 2 is now appended to the end of the A2
(guardian) and A2a (adult athlete) texts: `CONSENT_CENTER_LABELS.ai.description` in
`packages/academorix/domain/src/safety/consent.ts` and `mobile.safety.consentKind.ai.description` /
`.descriptionSelf` in `packages/figentra/i18n/locales/{en,ar,ru}.json` (the other catalogues show the
English, `fallbackToEnglish` in `check.config.json`).

Changes from the draft, so the words follow the code and legal v2.2 (approved 27 Nov 2026: storage in
Qatar; AI processing in the US or the EU):

- No storage sentence of its own. The draft's "the data itself stays stored in the UAE" is wrong under
  ACA-2125 and legal v2.2; the passage says the facts go "outside Qatar in the same way", so the
  places named earlier in the same text (the Claude API in the United States, Amazon Bedrock in the
  EU, hosting on Google Cloud in Doha, Qatar) are the only ones a reader is given.
- "If your academy turns it on": the passage applies only where `ai.video.ask.outsideUs` is on.
- The two conditions for a name are said together: a coach confirmed who is who AND the Video
  analysis yes (`services/coaching/video-analysis/ask.ts`, `agent/video-ask-facts.ts`); the AI yes is
  the text itself.
- Sport-neutral examples ("distance and sprints") instead of "shots and sprints".
- The CTO comment's "only the frames needed for the answer are sent" is not used: no frame, image or
  video reaches the model (`agent/video-ask-facts.ts`), and the text says so.

**Version.** `AI_CONSENT_TEXT_VERSION` moves from `2026-11-23.1` to `2026-11-28.1`. Under the ACA-2125
rule (a yes to older wording is "ask again") and the owner's 27 Nov rule (consent is asked again when
the version changes), every `ai` yes given to `2026-11-23.1` is asked again at the family's next
Consent Centre visit, and the child's data is not sent to AI until then. Production had no real
academy data in AI on 28 Nov.

**A2 addition, guardian (appended after "never used to train AI.")**

- English (final): If your academy turns it on, Academorix AI can also answer your child's coaches'
  questions about a match analysed from video, and write a short match summary. For that it is sent
  the times of match events and measured numbers, such as distance and sprints, outside Qatar in the
  same way, never the video, a picture or a face. Your child's first name, shirt number and match
  numbers are included only when a coach has confirmed who is who and you have also said yes to Video
  analysis; otherwise your child is only "a player of ours". Only the coaches of your child's team can
  ask.
- Arabic (in code, for native read): وإذا فعّلت أكاديميتك ذلك، يمكن لذكاء Academorix الاصطناعي أيضاً
  الإجابة عن أسئلة مدرّبي طفلك حول مباراة جرى تحليلها من الفيديو، وكتابة ملخّص قصير لها. ولذلك تُرسَل
  إليه أوقات أحداث المباراة وأرقام مقيسة، مثل المسافة والانطلاقات السريعة، خارج قطر بالطريقة نفسها،
  ولا يُرسَل أبداً الفيديو أو صورة أو وجه. ولا يُضاف الاسم الأول لطفلك ورقم قميصه وأرقامه في المباراة
  إلا إذا أكّد المدرّب هوية اللاعبين ووافقتَ أيضاً على «تحليل الفيديو»؛ وإلا يظهر طفلك فقط بوصفه «لاعباً
  من فريقنا». ولا يستطيع السؤال إلا مدرّبو فريق طفلك.
- Russian (in code, for native read): Если ваша академия это включит, ИИ Academorix сможет также
  отвечать на вопросы тренеров вашего ребёнка о матче, проанализированном по видео, и писать краткую
  сводку матча. Для этого ему так же за пределы Катара передаются время событий матча и измеренные
  показатели, например дистанция и рывки, но никогда видео, снимок или лицо. Имя ребёнка, номер на
  футболке и его показатели в матче включаются, только если тренер подтвердил, кто есть кто, и вы также
  дали согласие на видеоанализ; иначе ребёнок указывается лишь как «игрок нашей команды». Задавать
  вопросы могут только тренеры команды вашего ребёнка.

**A2a addition, adult athlete (appended after "never used to train AI.")**

- English (final): If your academy turns it on, Academorix AI can also answer your coaches' questions
  about a match analysed from video, and write a short match summary. For that it is sent the times of
  match events and measured numbers, such as distance and sprints, outside Qatar in the same way, never
  the video, a picture or a face. Your first name, shirt number and match numbers are included only
  when a coach has confirmed who is who and you have also said yes to Video analysis; otherwise you are
  only "a player of ours". Only the coaches of your team can ask.
- Arabic (in code, for native read): وإذا فعّلت أكاديميتك ذلك، يمكن لذكاء Academorix الاصطناعي أيضاً
  الإجابة عن أسئلة مدرّبيك حول مباراة جرى تحليلها من الفيديو، وكتابة ملخّص قصير لها. ولذلك تُرسَل إليه
  أوقات أحداث المباراة وأرقام مقيسة، مثل المسافة والانطلاقات السريعة، خارج قطر بالطريقة نفسها، ولا
  يُرسَل أبداً الفيديو أو صورة أو وجه. ولا يُضاف اسمك الأول ورقم قميصك وأرقامك في المباراة إلا إذا أكّد
  المدرّب هوية اللاعبين ووافقتَ أيضاً على «تحليل الفيديو»؛ وإلا تظهر فقط بوصفك «لاعباً من فريقنا». ولا
  يستطيع السؤال إلا مدرّبو فريقك.
- Russian (in code, for native read): Если ваша академия это включит, ИИ Academorix сможет также
  отвечать на вопросы ваших тренеров о матче, проанализированном по видео, и писать краткую сводку
  матча. Для этого ему так же за пределы Катара передаются время событий матча и измеренные показатели,
  например дистанция и рывки, но никогда видео, снимок или лицо. Ваше имя, номер на футболке и ваши
  показатели в матче включаются, только если тренер подтвердил, кто есть кто, и вы также дали согласие
  на видеоанализ; иначе вы указываетесь лишь как «игрок нашей команды». Задавать вопросы могут только
  тренеры вашей команды.

The A10 phase 4 additions are not part of this version; they still wait for counsel (sign pack part
C). The existing A2 / A2a sentence "Amazon Bedrock in the EU (Sweden)" is unchanged here; legal v2.2
names Ireland for Bedrock, which is a separate text change with its own version bump.

The academy side: Settings → AI shows "Match video AI outside the US" as a switch
(`apps/console/src/components/dashboard/settings/ai-video-outside-us-card.tsx`). Turning it on opens
the words dialog with `setting.ai.video.ask.outsideUs.description` and the version the server names;
"Accept and turn on" sends that version back, and the server records and audits it (who, when, which
words). Turning it off saves at once. New words read as off until accepted again.

---

## Part B. Video analysis (new, not built)

> **DRAFT — for owner and counsel (27 Nov 2026, ADR 0073).** Children's video is stored and analysed
> only on Google Cloud in Doha, Qatar (me-central1). Each region sentence below (B1, B2, B3, B5, B6,
> B10, B11, B12) now says so in English, Arabic and Russian; the Arabic and Russian stay drafts for the
> native read.
>
> **EU GPU addendum (DRAFT, 28 Nov 2026; owner decision 27 Nov, FIG-88; ADR 0073 addendum).** Storage
> stays in Doha; analysis may also run on Google Cloud GPU servers in the EU (the Netherlands), with the
> United States only as a fallback that is off by default, always disclosed. **B12's region sentence is
> redrafted for this below**; B1, B2, B3, B5, B6, B10 and B11 still say Doha only and need the same
> sentence if the owner and counsel approve the addendum. Consistent with the video items of the v1.1
> processing addendum draft (`docs/legal/drafts/v1.1-processing-addendum.md`, branch
> `fix/legal-v1.1-draft-2026-11-27`). The code still shows the texts of version `2026-11-23.1` (`consent.ts` and the app
> catalogs) and `trial-video-v1`; adopting these words means new text versions, so every earlier yes
> is asked again.

A new Consent Centre kind, proposed key `video_analysis`, separate from `photo`, `video` and `ai`
(DPIA section 6). Opt-in: no decision means no. Analysis needs both `video` and `video_analysis`. An
AI-written summary also needs `ai`. Fusion with Footbar also needs the wearable consent. Sport words
(sprints, passes) in the product come from `sport(key)` / `terminology()`; these texts use words that
fit every sport with shirt numbers.

### B1. Consent Centre (guardian)

_DRAFT — for owner and counsel (27 Nov 2026, ADR 0073): the region sentence names Google Cloud in Doha, Qatar only._

**English**

- Label: Video analysis
- Description: Cameras at the field may record your child's training and matches so the academy can
  measure movement, such as distance, speed and sprints, and make short clips for your child's coaches
  and you. Players are found by shirt number and confirmed by a coach, never by face. Video is stored
  and analysed only on Google Cloud in Doha, Qatar. Raw video is deleted after 30 days.

**Arabic (DRAFT for native read)**

- التسمية: تحليل الفيديو
- الوصف: قد تسجّل الكاميرات في الملعب تدريبات طفلك ومبارياته، لتقيس الأكاديمية حركته، مثل المسافة
  والسرعة والانطلاقات السريعة، وتُعِدّ مقاطع قصيرة لمدرّبي طفلك ولك. يُتعرَّف على اللاعبين من رقم القميص
  ويؤكّد المدرّب هويتهم، ولا يُتعرَّف عليهم من الوجه أبداً. يُخزَّن الفيديو ويُحلَّل
  على Google Cloud في الدوحة، قطر، فقط. ويُحذف الفيديو الخام بعد ٣٠ يوماً.

**Russian (DRAFT for native read)**

- Название: Видеоанализ
- Описание: Камеры на поле могут записывать тренировки и матчи вашего ребёнка, чтобы академия могла
  измерять показатели его движения — дистанцию, скорость, рывки — и готовить короткие клипы для
  тренеров ребёнка и для вас. Игроков определяют по номеру на футболке, а тренер подтверждает, кто есть кто; по лицу — никогда.
  Видео хранится и анализируется только в Google Cloud в Дохе (Катар).
  Исходное видео удаляется через 30 дней.

### B2. Consent Centre (athlete from 18)

_DRAFT — for owner and counsel (27 Nov 2026, ADR 0073): the region sentence names Google Cloud in Doha, Qatar only._

- English: Cameras at the field may record your training and matches so the academy can measure your
  movement, such as distance, speed and sprints, and make short clips for your coaches and you.
  Players are found by shirt number and confirmed by a coach, never by face. Video is stored and
  analysed only on Google Cloud in Doha, Qatar. Raw video is deleted after 30 days.
- Arabic (DRAFT for native read): قد تسجّل الكاميرات في الملعب تدريباتك ومبارياتك، لتقيس الأكاديمية
  حركتك، مثل المسافة والسرعة والانطلاقات السريعة، وتُعِدّ مقاطع قصيرة لمدرّبيك ولك. يُتعرَّف على
  اللاعبين من رقم القميص ويؤكّد المدرّب هويتهم، ولا يُتعرَّف عليهم من الوجه أبداً. يُخزَّن الفيديو
  ويُحلَّل على Google Cloud في الدوحة، قطر، فقط. ويُحذف الفيديو الخام
  بعد ٣٠ يوماً.
- Russian (DRAFT for native read): Камеры на поле могут записывать ваши тренировки и матчи, чтобы
  академия могла измерять показатели вашего движения — дистанцию, скорость, рывки — и готовить короткие
  клипы для ваших тренеров и для вас. Игроков определяют по номеру на футболке, а тренер подтверждает, кто есть кто;
  по лицу — никогда. Видео хранится и анализируется только в Google Cloud в Дохе
  (Катар). Исходное видео удаляется через 30 дней.

### B3. "How video analysis works" (the guardian's "Learn more")

_DRAFT — for owner and counsel (27 Nov 2026, ADR 0073): the region sentence names Google Cloud in Doha, Qatar only._

**English**

- **What is recorded.** Video of the field during a session or match that a coach starts. No sound.
- **How players are found.** The system reads shirt numbers. A coach checks and confirms who is who.
  You see nothing before the coach confirms. It never uses face recognition.
- **What is measured.** Movement (distance, speed, sprints, where on the field) and events such as
  passes and shots. Every number shows how sure the system is. It never gives your child a score or a
  rank.
- **Who sees it.** Your child's coaches and you. Other families never see your child's numbers or
  clips. Nothing is public.
- **Where and how long.** Video is stored and analysed only on Google Cloud in Doha,
  Qatar. Raw video is deleted after 30 days. Clips and numbers are kept as long as the
  academy keeps performance records.
- **AI summaries.** If you also allow Academorix AI, it can write a short summary from the numbers. It
  never receives the video.
- **Footbar.** If you also share Footbar data with the academy, it can be combined with the video
  numbers.
- **Your choice.** No decision means no. You can change your answer at any time in the Consent Centre.
  If you say no, your child's clips and numbers are deleted, and your child is blurred in clips other
  families see. Your child may still appear in raw video until it is deleted after 30 days; only
  coaches can open it.

**Arabic (DRAFT for native read)**

- **ما الذي يُسجَّل.** فيديو للملعب خلال حصة أو مباراة يبدؤها المدرّب. بلا صوت.
- **كيف يُتعرَّف على اللاعبين.** يقرأ النظام أرقام القمصان، ويراجع المدرّب هوية كل لاعب ويؤكّدها. لا
  ترى شيئاً قبل تأكيد المدرّب. ولا يُستخدم التعرّف على الوجه أبداً.
- **ما الذي يُقاس.** الحركة (المسافة والسرعة والانطلاقات السريعة والمكان في الملعب) وأحداث مثل
  التمريرات والتسديدات. يظهر مع كل رقم مدى ثقة النظام به. ولا يمنح طفلك أبداً درجة أو ترتيباً.
- **من يرى ذلك.** مدرّبو طفلك وأنت. لا ترى العائلات الأخرى أبداً أرقام طفلك أو مقاطعه. ولا يُنشر شيء
  للعموم.
- **أين ولأي مدة.** يُخزَّن الفيديو ويُحلَّل على Google Cloud في الدوحة، قطر،
  فقط. ويُحذف الفيديو الخام بعد ٣٠ يوماً. وتُحفظ المقاطع
  والأرقام ما دامت الأكاديمية تحتفظ بسجلات الأداء.
- **ملخصات الذكاء الاصطناعي.** إذا سمحت أيضاً باستخدام ذكاء Academorix الاصطناعي، يمكنه كتابة ملخص
  قصير من الأرقام. ولا يتلقى الفيديو أبداً.
- **Footbar.** إذا كنت تشارك أيضاً بيانات Footbar مع الأكاديمية، يمكن دمجها مع أرقام الفيديو.
- **القرار لك.** عدم اتخاذ قرار يعني الرفض. يمكنك تغيير إجابتك في أي وقت من مركز الموافقات. إذا رفضت،
  تُحذف مقاطع طفلك وأرقامه، ويُموَّه طفلك في المقاطع التي تراها العائلات الأخرى. قد يظل طفلك ظاهراً في
  الفيديو الخام حتى يُحذف بعد ٣٠ يوماً، ولا يفتحه إلا المدرّبون.

**Russian (DRAFT for native read)**

- **Что записывается.** Видео поля во время занятия или матча, которое запускает тренер. Без звука.
- **Как определяют игроков.** Система читает номера на футболках. Тренер проверяет и подтверждает, кто
  есть кто. До подтверждения тренера вы ничего не увидите. Распознавание лиц не используется никогда.
- **Что измеряется.** Движение (дистанция, скорость, рывки, место на поле) и события, например передачи
  и удары. У каждого числа указано, насколько система в нём уверена. Система никогда не ставит ребёнку
  баллы и не составляет рейтинги.
- **Кто это видит.** Тренеры ребёнка и вы. Другие семьи никогда не видят числа и клипы вашего ребёнка.
  Ничего не публикуется.
- **Где и как долго.** Видео хранится и анализируется только в Google Cloud в Дохе
  (Катар). Исходное видео удаляется через 30 дней. Клипы и числа
  хранятся столько же, сколько академия хранит данные о результатах.
- **Сводки ИИ.** Если вы также разрешите ИИ Academorix, он сможет написать короткую сводку по числам.
  Само видео он никогда не получает.
- **Footbar.** Если вы также передаёте академии данные Footbar, их можно объединить с числами из видео.
- **Ваш выбор.** Нет решения — значит нет. Вы можете изменить ответ в любой момент в Центре согласий.
  Если вы откажетесь, клипы и числа ребёнка будут удалены, а в клипах, которые видят другие семьи,
  изображение ребёнка будет размыто. Ребёнок может оставаться в исходном видео, пока оно не будет удалено через
  30 дней; открыть его могут только тренеры.

### B4. Saying no after a yes (confirmation)

`{name}` is the child's first name.

- English: Title: Stop video analysis for {name}? · Body: Their clips and numbers will be deleted. This
  can't be undone. You can allow it again later. · Buttons: Stop video analysis · Keep it on
- Arabic (DRAFT for native read): العنوان: إيقاف تحليل الفيديو لـ{name}؟ · النص: ستُحذف المقاطع
  والأرقام الخاصة بـ{name}، ولا يمكن التراجع عن ذلك. يمكنك السماح به مرة أخرى لاحقاً. · الأزرار: إيقاف
  تحليل الفيديو · إبقاؤه مفعّلاً
- Russian (DRAFT for native read): Заголовок: Остановить видеоанализ для ребёнка ({name})? · Текст:
  Клипы и числа будут удалены. Это нельзя отменить. Позже вы сможете снова разрешить видеоанализ. ·
  Кнопки: Остановить видеоанализ · Оставить включённым

The Arabic body uses neutral wording (المقاطع والأرقام الخاصة بـ{name}) instead of a masculine
ending, so it fits any child (default applied 2026-11-12; open decision 9). The alternative is to pick
the form from the athlete's recorded gender. The Russian uses the catalog pattern «ребёнка ({name})»
because a placeholder can't take the genitive.

### B5. Academy notice (owner or admin turns video analysis on)

_DRAFT — for owner and counsel (27 Nov 2026, ADR 0073): the region sentence names Google Cloud in Doha, Qatar only._

Same pattern as A1: a versioned notice (proposed `VIDEO_NOTICE_VERSION`), recorded in the audit
event when an owner or admin accepts it.

**English**

- Title: Before you turn on video analysis
- What is recorded: video of the field during sessions and matches a coach starts. No sound. Cameras
  never point at changing rooms, toilets or car parks.
- How players are identified: by shirt number, confirmed by a coach. No face recognition.
- Where it is kept: video is stored and analysed only on Google Cloud in Doha, Qatar.
  Raw video is deleted after 30 days.
- Children: a child is measured only after their guardian says yes to video analysis for that child.
  Other children get no numbers and are blurred in shared clips.
- Purpose: coaching athletes only. Not for judging or disciplining staff, and never public.
- Put up the field sign so everyone at the field knows it is recorded.
- Checkbox: I have read this and accept it for the academy
- Button: Turn on video analysis · Cancel

**Arabic (DRAFT for native read)**

- العنوان: قبل تشغيل تحليل الفيديو
- ما يُسجَّل: فيديو للملعب خلال الحصص والمباريات التي يبدؤها المدرّب. بلا صوت. لا تُوجَّه الكاميرات
  أبداً نحو غرف تبديل الملابس أو دورات المياه أو مواقف السيارات.
- كيف يُتعرَّف على اللاعبين: من رقم القميص، ويؤكّد المدرّب هويتهم. دون استخدام التعرّف على الوجه.
- أين يُحفظ: يُخزَّن الفيديو ويُحلَّل على Google Cloud في الدوحة، قطر، فقط.
  ويُحذف الفيديو الخام بعد ٣٠ يوماً.
- الأطفال: لا تُقاس حركة الطفل إلا بعد موافقة وليّ أمره على تحليل الفيديو لهذا الطفل. ولا تُحتسب أي
  أرقام للأطفال الآخرين، ويُموَّهون في المقاطع المشتركة.
- الغرض: تدريب الرياضيين فقط. لا لتقييم أداء الموظفين أو تأديبهم، ولا يُنشر للعموم أبداً.
- ضع لافتة الملعب ليعرف كل من في الملعب أنه يخضع للتصوير بالفيديو.
- مربع الاختيار: قرأتُ هذا وأوافق عليه نيابةً عن الأكاديمية
- الزر: تشغيل تحليل الفيديو · إلغاء

**Russian (DRAFT for native read)**

- Заголовок: Прежде чем включить видеоанализ
- Что записывается: видео поля во время занятий и матчей, которые запускает тренер. Без звука. Камеры
  никогда не направляются на раздевалки, туалеты и парковки.
- Как определяют игроков: по номеру на футболке, с подтверждением тренера. Без распознавания лиц.
- Где хранится: видео хранится и анализируется только в Google Cloud в Дохе (Катар).
  Исходное видео удаляется через 30 дней.
- Дети: показатели ребёнка измеряются только после того, как его опекун разрешит видеоанализ для этого
  ребёнка. Для остальных детей числа не рассчитываются, а в общих клипах их изображение размыто.
- Цель: только тренировочная работа со спортсменами. Не для оценки или наказания сотрудников; видео
  никогда не публикуется.
- Повесьте табличку у поля, чтобы все на поле знали, что ведётся видеозапись.
- Флажок: Я прочитал(а) это и принимаю от имени академии
- Кнопка: Включить видеоанализ · Отмена

### B6. Field sign (printed, at each recorded field)

_DRAFT — for owner and counsel (27 Nov 2026, ADR 0073): the region sentence names Google Cloud in Doha, Qatar only._

`{academy}` is the academy's name.

- English: This field is recorded for coaching. Video is analysed to measure players' movement. No
  face recognition and no sound. Video is kept privately on Google Cloud in Doha, Qatar, and raw video is deleted after
  30 days. Questions? Ask a coach or contact {academy}.
- Arabic (DRAFT for native read): يخضع هذا الملعب للتصوير بالفيديو لأغراض التدريب. يُحلَّل الفيديو
  لقياس حركة اللاعبين، دون تعرّف على الوجه ودون صوت. يُحفظ الفيديو على Google Cloud في الدوحة، قطر، ولا يُتاح للعموم، ويُحذف
  الفيديو الخام بعد ٣٠ يوماً. لديك سؤال؟ اسأل أحد المدرّبين أو تواصل مع {academy}.
- Russian (DRAFT for native read): На этом поле ведётся видеозапись для тренировок. Видео
  анализируется, чтобы измерять движение игроков. Без распознавания лиц и без звука. Видео хранится в
  закрытом доступе в Google Cloud в Дохе (Катар), исходное видео удаляется через 30 дней. Есть вопросы? Спросите тренера или
  свяжитесь с {academy}.

### B7. Staff notice (coaches and staff who work on recorded fields)

- English: Sessions on fields with cameras are recorded for coaching athletes. You may appear in the
  video. It is never used to judge or discipline staff. Raw video is deleted after 30 days.
- Arabic (DRAFT for native read): تُصوَّر الحصص بالفيديو في الملاعب المزوّدة بكاميرات لأغراض تدريب
  الرياضيين. قد تظهر في الفيديو. ولا يُستخدم أبداً لتقييم أداء الموظفين أو تأديبهم. ويُحذف الفيديو الخام
  بعد ٣٠ يوماً.
- Russian (DRAFT for native read): Занятия на полях с камерами записываются для тренировки
  спортсменов. Вы можете попасть в кадр. Видео никогда не используется для оценки или наказания
  сотрудников. Исходное видео удаляется через 30 дней.

### B8. Messages in the product

| Where | English | Arabic (DRAFT for native read) | Russian (DRAFT for native read) |
| --- | --- | --- | --- |
| Coach, report header | Players not included (no video analysis consent): {count} | لاعبون غير مشمولين (لا موافقة على تحليل الفيديو): {count} | Не включены (нет согласия на видеоанализ): {count} |
| Family, no consent | Video analysis is off for {name}. You can allow it in the Consent Centre. | تحليل الفيديو غير مفعّل لـ{name}. يمكنك السماح به من مركز الموافقات. | Видеоанализ для ребёнка ({name}) выключен. Его можно разрешить в Центре согласий. |
| Family, waiting for the coach | Results appear after the coach checks them. | تظهر النتائج بعد أن يراجعها المدرّب. | Результаты появятся после проверки тренером. |
| Next to every number | How sure: high · medium · low | مستوى الثقة: مرتفع · متوسط · منخفض | Уверенность: высокая · средняя · низкая |
| Family and coach views | Report a mistake | الإبلاغ عن خطأ | Сообщить об ошибке |
| Experimental numbers (foot) | Experimental: check before you rely on it. | تجريبي: تحقّق منه قبل الاعتماد عليه. | Экспериментальные данные: проверьте, прежде чем на них полагаться. |

The coach header avoids a plural form on purpose, so it reads correctly in Arabic and Russian for any
count.

### B9. Evaluation set (only if the owner chooses a separate opt-in; DPIA decision 9)

- English: Label: Help test accuracy · Description: Clips of your child may be added to a private set
  used only to check how accurate video analysis is. They are not used to train AI. You can take them
  out at any time.
- Arabic (DRAFT for native read): التسمية: المساعدة في اختبار الدقة · الوصف: قد تُضاف مقاطع لطفلك إلى
  مجموعة خاصة تُستخدم فقط للتحقق من دقة تحليل الفيديو. ولا تُستخدم لتدريب الذكاء الاصطناعي. يمكنك
  سحبها في أي وقت.
- Russian (DRAFT for native read): Название: Помочь проверить точность · Описание: Клипы вашего ребёнка
  могут попасть в закрытый набор, который используется только для проверки точности видеоанализа. Они
  не используются для обучения ИИ. Вы можете убрать их в любой момент.

### B10. Trial-day video (trial registration, text version `trial-video-v1`)

_DRAFT — for owner and counsel (27 Nov 2026, ADR 0073): the region sentence names Google Cloud in
Doha, Qatar only. The catalog still shows `trial-video-v1` ("Video stays in" the earlier region);
adopting this wording means `trial-video-v2`._

Status: **built behind `video.trialDay` (off everywhere); the English is final for the owner's
sign-off, Arabic and Russian are DRAFTS for the native read.** DPIA video section 15. Trialists are
not yet members, so this consent is not a Consent Centre kind: the front desk or a registration
reviewer records it on the trial registration, in Teams › Trials, after reading this text to the
guardian (or the trialist from 18) or letting them read it. The console shows the text above the
two buttons, and the server stores a granted consent only when the request names this version
(`TRIAL_VIDEO_CONSENT_TEXT_VERSION`); any other version is refused, so a consent can always be
traced to the words shown. Change a word here and in the catalog together, and raise the version
(`trial-video-v2`): every consent recorded against `trial-video-v1` then stops counting until it is
asked again. A refusal or withdrawal never needs the text and is always accepted. Catalog keys:
`console.trialVideo.consent.text.guardian`, `console.trialVideo.consent.text.trialist`,
`console.trialVideo.consent.instruction.*`, `console.trialVideo.consent.textVersion`.

**English**

- Guardian (trialist under 18): The academy may film this trial session to help decide on your
  child's place. Only the staff who decide on registrations at this team see your child's short
  clips and movement numbers, such as distance and speed, next to the coach's decision. Everyone
  else in your child's clips is blurred, and your child is blurred in everyone else's. Players are
  matched by the number they wear and confirmed by staff, never by face. Video is stored and analysed only on Google Cloud in Doha, Qatar, and
  raw video is deleted 30 days after upload. Your child's clips and numbers are deleted 30 days after
  the trial closes without joining (the academy may set 1 to 90 days), at the latest 180 days after
  the trial if no decision is made, or a year after the trial if your child joins. Saying no does
  not change the trial. You can withdraw at any time, and the clips are deleted at once.
- Trialist (18 and over): The academy may film this trial session to help decide on your place.
  Only the staff who decide on registrations at this team see your short clips and movement
  numbers, such as distance and speed, next to the coach's decision. Everyone else in your clips is
  blurred, and you are blurred in everyone else's. Players are matched by the number they wear and
  confirmed by staff, never by face. Video is stored and analysed only on Google Cloud in Doha, Qatar, and raw video is deleted 30 days after
  upload. Your clips and numbers are deleted 30 days after the trial closes without joining (the
  academy may set 1 to 90 days), at the latest 180 days after the trial if no decision is made, or a
  year after the trial if you join. Saying no does not change the trial. You can withdraw at any
  time, and the clips are deleted at once.
- Staff instruction: Read this to the guardian, or let them read it, then record their answer. (For
  an adult: … to the trialist …)

**Arabic (DRAFT for native read)**

- وليّ الأمر: قد تصوّر الأكاديمية جلسة التجربة هذه للمساعدة في القرار بشأن مكان طفلك. لا يرى مقاطع
  طفلك القصيرة وأرقام حركته، مثل المسافة والسرعة، إلا الموظفون الذين يقرّرون طلبات التسجيل في هذا
  الفريق، بجانب قرار المدرّب. يُموَّه كل شخص آخر في مقاطع طفلك، ويُموَّه طفلك في مقاطع الآخرين.
  يُتعرَّف على اللاعبين من الرقم الذي يرتدونه ويؤكّد الموظفون هويتهم، ولا يُستخدم الوجه أبداً. يُخزَّن
  الفيديو ويُحلَّل على Google Cloud في الدوحة، قطر، فقط، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. تُحذف مقاطع طفلك وأرقامه بعد ٣٠
  يوماً من إغلاق التجربة دون انضمام (ويمكن للأكاديمية أن تحدّد من ١ إلى ٩٠ يوماً)، وبعد ١٨٠ يوماً من
  التجربة على الأكثر إذا لم يُتّخذ قرار، أو بعد سنة من التجربة إذا انضمّ طفلك. الرفض لا يغيّر شيئاً
  في التجربة. يمكنك سحب الموافقة في أي وقت، وتُحذف المقاطع فوراً.
- المتقدّم (١٨ عاماً فأكثر): قد تصوّر الأكاديمية جلسة التجربة هذه للمساعدة في القرار بشأن مكانك. لا
  يرى مقاطعك القصيرة وأرقام حركتك، مثل المسافة والسرعة، إلا الموظفون الذين يقرّرون طلبات التسجيل في
  هذا الفريق، بجانب قرار المدرّب. يُموَّه كل شخص آخر في مقاطعك، وتُموَّه صورتك في مقاطع الآخرين.
  يُتعرَّف على اللاعبين من الرقم الذي يرتدونه ويؤكّد الموظفون هويتهم، ولا يُستخدم الوجه أبداً. يُخزَّن
  الفيديو ويُحلَّل على Google Cloud في الدوحة، قطر، فقط، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. تُحذف مقاطعك وأرقامك بعد ٣٠ يوماً
  من إغلاق التجربة دون انضمام (ويمكن للأكاديمية أن تحدّد من ١ إلى ٩٠ يوماً)، وبعد ١٨٠ يوماً من
  التجربة على الأكثر إذا لم يُتّخذ قرار، أو بعد سنة من التجربة إذا انضممت. الرفض لا يغيّر شيئاً في
  التجربة. يمكنك سحب الموافقة في أي وقت، وتُحذف المقاطع فوراً.
- تعليمات للموظفين: اقرأ هذا النص لوليّ الأمر أو اعرضه عليه، ثم سجّل إجابته. (للبالغ: … للمتقدّم …)

**Russian (DRAFT for native read)**

- Родитель (кандидат до 18 лет): Академия может снимать это пробное занятие, чтобы помочь решить
  вопрос о месте вашего ребёнка. Короткие клипы ребёнка и показатели его движения — дистанцию,
  скорость — видят только сотрудники, которые решают по заявкам на запись в эту команду, рядом с
  решением тренера. Все остальные в клипах ребёнка размыты, а ваш ребёнок размыт в клипах других.
  Игроков определяют по игровому номеру, а сотрудники подтверждают, кто есть кто; по лицу — никогда.
  Видео хранится и анализируется только в Google Cloud в Дохе (Катар), исходное видео удаляется через 30 дней после загрузки. Клипы и показатели
  ребёнка удаляются через 30 дней после того, как проба закрыта без зачисления (академия может задать
  от 1 до 90 дней), не позднее чем через 180 дней после пробы, если решения нет, или через год после
  пробы, если ребёнок зачислен. Отказ ничего не меняет в пробе. Согласие можно отозвать в любой
  момент — клипы удалятся сразу.
- Кандидат (18 лет и старше): Академия может снимать это пробное занятие, чтобы помочь решить вопрос
  о вашем месте. Ваши короткие клипы и показатели вашего движения — дистанцию, скорость — видят
  только сотрудники, которые решают по заявкам на запись в эту команду, рядом с решением тренера.
  Все остальные в ваших клипах размыты, а вы размыты в клипах других. Игроков определяют по игровому
  номеру, а сотрудники подтверждают, кто есть кто; по лицу — никогда. Видео хранится и анализируется только в Google Cloud в Дохе (Катар), исходное
  видео удаляется через 30 дней после загрузки. Ваши клипы и показатели удаляются через 30 дней после
  того, как проба закрыта без зачисления (академия может задать от 1 до 90 дней), не позднее чем
  через 180 дней после пробы, если решения нет, или через год после пробы, если вас зачислили. Отказ
  ничего не меняет в пробе. Согласие можно отозвать в любой момент — клипы удалятся сразу.
- Инструкция для сотрудников: Прочитайте этот текст родителю или дайте его прочитать, затем запишите
  ответ. (Для взрослого: … кандидату …)

### B11. Skills challenges (guardian; an athlete from 18 decides for themselves)

_DRAFT — for owner and counsel (27 Nov 2026, ADR 0073): the region sentence names Google Cloud in Doha, Qatar only._

A Consent Centre kind of its own, key `skills_challenges` (DPIA section 16), added 2026-11-13 after
the safety review: B1 speaks of cameras at the field with no sound and B3 says the system never gives
a child a score or rank, so neither covers a phone clip filmed at home, the sound it picks up, or a
team leaderboard. Opt-in: no decision means no. A child also needs `video`; an adult decides alone. A
first name on the leaderboard still needs `leaderboard_name` and the academy's "show names" setting.
The live text is `CONSENT_CENTER_LABELS.skills_challenges` and `mobile.safety.consentKind.skills_challenges.*`. Text version `2026-11-13.2` (`SKILLS_CHALLENGES_CONSENT_TEXT_VERSION`): the sound sentence now says it is removed before measuring; a yes to `2026-11-13.1` is asked again.

**English**

- Label: Skills challenges
- Description: You may film your child doing a skills challenge their coach sets, such as keep-ups, on your own phone, up to 60 seconds each. The clip may show your home in the background. Its sound is removed before it is measured and is never listened to. Only a count or time is measured, from your child's movement and the ball, never by face or voice. Your child's coaches see every result. Teammates' families see your child's score only as an anonymous rank on the team leaderboard, with a first name only if you also allow "Name on skills leaderboards". Clips are stored and analysed only on Google Cloud in Doha, Qatar. Clips are deleted within 30 days.

**Arabic (DRAFT for native read)**

- التسمية: تحديات المهارات
- الوصف: يمكنك تصوير طفلك على هاتفك وهو يؤدي تحدّي مهارات يحدّده مدرّبه، مثل تنطيط الكرة، لمدة تصل إلى ٦٠ ثانية في كل مرة. قد يُظهر المقطع منزلك في الخلفية. يُزال صوته قبل القياس ولا يستمع إليه أحد. لا يُقاس إلا العدد أو الوقت، من حركة طفلك والكرة، ولا يُتعرَّف عليه أبداً من الوجه أو الصوت. يرى مدرّبو طفلك كل نتيجة. وترى عائلات زملائه نتيجة طفلك فقط كترتيب مجهول الاسم في لوحة صدارة الفريق، ولا يظهر اسمه الأول إلا إذا سمحت أيضاً بـ«الاسم في لوحات صدارة المهارات». تُخزَّن المقاطع وتُحلَّل على Google Cloud في الدوحة، قطر، فقط. وتُحذف المقاطع خلال ٣٠ يوماً.

**Russian (DRAFT for native read)**

- Название: Челленджи по навыкам
- Описание: Вы можете снимать на свой телефон, как ребёнок выполняет челлендж, заданный тренером (например, чеканку), — до 60 секунд за раз. В клипе может быть видна обстановка вашего дома. Звук удаляется до измерения, и его никто не слушает. Измеряется только количество или время — по движениям ребёнка и мячу, никогда по лицу или голосу. Тренеры ребёнка видят каждый результат. Семьи товарищей по команде видят результат вашего ребёнка только как анонимное место в таблице лидеров команды, а имя — только если вы также разрешите «Имя в таблицах лидеров по навыкам». Клипы хранятся и анализируются только в Google Cloud в Дохе (Катар). Клипы удаляются в течение 30 дней.

### B1 and B11, text version `2026-11-27.1` (CTO ruling of 27 Nov 2026)

The live location sentence of both texts no longer names a country in the EU: it is the processing
sentence of the first-use family consent (`familyConsent.point.processing.body`, "Video analysis
runs on secure servers in the EU, or in the US if the EU is unavailable"). Both versions were bumped
(`VIDEO_ANALYSIS_CONSENT_TEXT_VERSION`, `SKILLS_CHALLENGES_CONSENT_TEXT_VERSION` = `2026-11-27.1`), so
a yes to `2026-11-23.1` is asked again. The live texts are `CONSENT_CENTER_LABELS` and the en / ar /
ru catalogues (the twelve newer catalogues fall back to English, ACA-2125).

- B1 (en): … Video is hosted on Google Cloud in Doha, Qatar. Video analysis runs on secure servers in
  the EU, or in the US if the EU is unavailable, and nothing is kept there. Raw video is deleted
  after 30 days.
- B1 (ar): … يُستضاف الفيديو على Google Cloud في الدوحة، قطر. ويجري تحليل الفيديو على خوادم آمنة في
  الاتحاد الأوروبي، أو في الولايات المتحدة إذا تعذّر ذلك في الاتحاد الأوروبي، ولا يُحتفَظ بشيء منه
  هناك. …
- B1 (ru): … Видео размещено в Google Cloud в Дохе, Катар. Видеоанализ выполняется на защищённых
  серверах в ЕС, а если ЕС недоступен — в США; там ничего не сохраняется. …
- B11 (en): … Clips are hosted on Google Cloud in Doha, Qatar. They are analysed on secure servers in
  the EU, or in the US if the EU is unavailable, and nothing is kept there. Clips are deleted within
  30 days.
- B11 (ar): … تُستضاف المقاطع على Google Cloud في الدوحة، قطر. وتُحلَّل على خوادم آمنة في الاتحاد
  الأوروبي، أو في الولايات المتحدة إذا تعذّر ذلك في الاتحاد الأوروبي، ولا يُحتفَظ بشيء منها هناك. …
- B11 (ru): … Клипы размещены в Google Cloud в Дохе, Катар. Они анализируются на защищённых серверах
  в ЕС, а если ЕС недоступен — в США; там ничего не сохраняется. …

The older texts above (the UAE and Ireland wording) are kept as the record of what was shown before.

### First-use family consent, version `1.0.2+2026-11-29.1` (CTO rulings of 27, 28 and 29 Nov 2026)

The storage and processing points of the first-use family consent, as the CTO ruled on 27 Nov 2026
(Idris) and corrected on 28 Nov 2026 (ACA-2543: Amazon Bedrock runs in Sweden, as DPA v1.0 Annex C
says). **The one source is the shared catalogue**: `packages/figentra/i18n/locales/<lang>.json`,
keys `familyConsent.point.storage.body` and `familyConsent.point.processing.body`
(`FAMILY_CONSENT_WORDING_KEYS` in `packages/academorix/domain/src/safety/family-consent.ts`). The
console and the mobile app draw the step from those keys; the lines below are a copy for readers
and counsel. `packages/figentra/i18n/src/check/family-consent-wording.test.ts` fails when a line
here differs from the catalogue, when this heading's version is not `FAMILY_CONSENT_VERSION`, or
when a language names other places than `FAMILY_CONSENT_LOCATIONS` (stored `qa`; AI `se` + `us`;
video `nl`).

The version moved from `.3`, so every guardian is asked again. `.3` said where the data is stored
only in en, ar and ru and ended its processing point with a vague sentence that named no country;
`.4` names Qatar (Doha) for storage and every place outside Qatar with its provider, in all fifteen
app languages. The translations other than en, ar and ru were written for this ruling and wait for
a native reader; the drift test pins each one to the places above.

The version moved again from `.4` to `2026-11-28.1`, so every guardian is asked again: `.4` named
Ireland for the AI features on Amazon Bedrock, and Bedrock runs in Sweden (eu-north-1), as the legal
text in force says. Only that place changed, in all fifteen languages.

Changelog:

- 29 Nov 2026: de/tr/fa/fil show the English text for these points until a native review; machine drafts removed (CTO ruling, FIG-88)
- 29 Nov 2026: the consent version moves to `1.0.1+2026-11-29.1` (`FAMILY_CONSENT_VERSION`), so a guardian who agreed to a machine draft is asked again on their next open; the ledger records no language, so every guardian is asked again.
- 29 Nov 2026: ru/fr/es/pt-BR/hi/ur/bn/ml/zh-Hans show the English text for these points too: a language with no native review recorded shows legal and consent text in English (fail closed); machine drafts removed. ar keeps its own words, recorded as reviewed (owner-approved legal bundle v1.0.x) (CTO ruling, FIG-88)
- 29 Nov 2026: the legal bundle moves to v1.0.2 (`LEGAL_VERSION`, terms v1.0.2), and `FAMILY_CONSENT_VERSION` is `${LEGAL_VERSION}+2026-11-29.1`, so the version reads `1.0.2+2026-11-29.1`; the words of both points below are unchanged.

Storage point (`familyConsent.point.storage.body`):

- en: Your data is stored in Qatar (Doha).
- ar: تُخزَّن بياناتك في قطر (الدوحة).
- ru: Your data is stored in Qatar (Doha).
- fr: Your data is stored in Qatar (Doha).
- es: Your data is stored in Qatar (Doha).
- pt-BR: Your data is stored in Qatar (Doha).
- de: Your data is stored in Qatar (Doha).
- tr: Your data is stored in Qatar (Doha).
- hi: Your data is stored in Qatar (Doha).
- ur: Your data is stored in Qatar (Doha).
- bn: Your data is stored in Qatar (Doha).
- ml: Your data is stored in Qatar (Doha).
- fil: Your data is stored in Qatar (Doha).
- fa: Your data is stored in Qatar (Doha).
- zh-Hans: Your data is stored in Qatar (Doha).

Processing point (`familyConsent.point.processing.body`):

- en: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- ar: تعالج بعض الميزات البيانات خارج قطر: ميزات الذكاء الاصطناعي في السويد (Amazon Bedrock) والولايات المتحدة (Anthropic)، وتحليل الفيديو في هولندا (Google Cloud). ولا يُحتفظ إلا بالنتائج، وتُخزَّن في قطر.
- ru: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- fr: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- es: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- pt-BR: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- de: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- tr: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- hi: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- ur: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- bn: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- ml: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- fil: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- fa: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.
- zh-Hans: Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.

### B12. Video and your child: one guardian text for counsel (DRAFT, ACA-871)

> **DRAFT — for owner and counsel.** Redrafted 27 Nov 2026 on the CTO's ruling (ADR 0073): the text
> named one place for video, Google Cloud in Doha, Qatar (me-central1), where it is stored and
> analysed.
>
> **Redrafted again 28 Nov 2026 (EU GPU addendum, owner decision 27 Nov, FIG-88; ADR 0073 addendum;
> DRAFT for owner and counsel, ACA-871).** Storage stays in Doha only. Analysis runs in Doha or on
> Google Cloud GPU servers in the EU (the Netherlands, europe-west4), and only if the EU is unavailable
> and the fallback is switched on, in the United States (us-central1). Only a temporary copy of the
> video leaves Doha, for one analysis, and it is deleted when the analysis ends; the app says where each
> analysis ran ("Analysed on secure servers in the EU"). The region sentence in each language below says
> so. Not in code: `packages/academorix/domain/src/safety/consent.ts` and the catalogs belong to the
> consent work and need a new text version when this is approved.

Status: **DRAFT for the owner's and counsel's approval, not in code.** Written on 26 Nov 2026 on the CTO's
instruction ("apply all recommendations", backlog row V26). It brings together in one text, for a
child, what B1, B3, B11 and the `leaderboard_name` text say in pieces: sound removed, no face
recognition, anonymous ranks, who sees what, how long things are kept, and how to withdraw. Every
claim is mapped to the code that enforces it in
`docs/reviews/video-consent-counsel-2026-11-26/README.md`. The facts match the live texts of
version `2026-11-27.1` (Google Cloud in Doha, Qatar; analysed on secure servers in the EU, or in
the US if the EU is unavailable, where nothing is kept), not the UAE wording still shown in B1 to B3
above. Its region sentence (27 Nov 2026, ADR 0073; EU GPU addendum 28 Nov 2026) is redrafted
below for owner and counsel; adopting B12 raises both text versions.

Where it would go once approved: the guardian's "Learn more" for `video_analysis` and
`skills_challenges` (it replaces B3 for a child; B2 and an adult's own text stay as they are). The
short Consent Centre descriptions (B1, B11) stay as they are. Adopting it means new catalog keys in
en, ar and ru and a new `VIDEO_ANALYSIS_CONSENT_TEXT_VERSION` and
`SKILLS_CHALLENGES_CONSENT_TEXT_VERSION`, so every yes given to the old words is asked again.
Trial-day video (B10) is a separate consent on the trial registration and is not covered here.

**English**

- Title: Video and your child
- **What is recorded.** Cameras at the field record the sessions and matches a coach starts. If you
  allow skills challenges, you film clips of up to 60 seconds yourself, on your own phone.
- **Sound.** The sound is removed before any video is measured, and nobody listens to it. Clips made
  for coaches and families have no sound. The raw video may keep its sound until it is deleted (see
  "How long"); it can't be downloaded.
- **No face recognition.** Players are found by the shirt number they wear, and a coach confirms who
  is who. The system never recognises faces, never stores a face and never uses a voice.
- **Who sees what.** Your child's coaches see everything. You see your child's numbers after the
  coach approves them, and only the numbers the system is sure about. Other families never see your
  child's numbers or clips, except that with your yes your child may appear, not blurred, in a
  teammate's highlight clip that the teammate's family sees. If you say no, or don't answer, your
  child is blurred in every clip other families see. On a team skills leaderboard, other families
  see your child's score only as an anonymous rank; a first name appears only if the academy shows
  names and you also allow "Name on skills leaderboards". Nothing is public.
- **How long.** Raw video is deleted 30 days after it is uploaded. Skills challenge clips are deleted
  within 30 days of being measured (the academy may choose sooner). Highlight clips are kept until
  the end of the season, or a year after the match if the season has no end date. Numbers are kept as long as the academy keeps performance records.
- **Where.** Video is stored only on Google Cloud in Doha, Qatar. It is analysed there, or on secure
  Google Cloud servers in the EU (the Netherlands); if the EU is unavailable, it may be analysed in
  the United States. Only a temporary copy leaves Doha for the analysis, and it is deleted when the
  analysis ends. The app shows where each analysis ran.
- **Your choice, and how to withdraw.** No answer means no. At any time, open the Consent Centre in
  the app, choose your child and turn off Video analysis or Skills challenges. Your child's clips,
  highlight clips and numbers are deleted at once and can't be brought back, and your child is not
  measured in any later video. Raw video already recorded may still show your child until it is
  deleted after 30 days. If the words of this text change, we ask you again, and nothing is measured
  until you answer.

**Arabic (DRAFT for native read)**

- العنوان: الفيديو وطفلك
- **ما الذي يُسجَّل.** تسجّل كاميرات الملعب الحصص والمباريات التي يبدؤها المدرّب. وإذا سمحت بتحديات
  المهارات، تصوّر أنت بنفسك على هاتفك مقاطع لا تزيد مدة كل منها على ٦٠ ثانية.
- **الصوت.** يُزال الصوت قبل قياس أي فيديو، ولا يستمع إليه أحد. والمقاطع التي تُعَدّ للمدرّبين
  والعائلات بلا صوت. قد يبقى الصوت في الفيديو الخام حتى يُحذف (انظر «مدة الحفظ»)، ولا يمكن تنزيله.
- **لا تعرّف على الوجه.** يُتعرَّف على اللاعبين من رقم القميص الذي يرتدونه، ويؤكّد المدرّب هوية كل
  لاعب. لا يتعرّف النظام على الوجوه أبداً، ولا يحفظ أي وجه، ولا يستخدم الصوت.
- **من يرى ماذا.** يرى مدرّبو طفلك كل شيء. وترى أنت أرقام طفلك بعد أن يعتمدها المدرّب، والأرقام التي
  يثق بها النظام فقط. لا ترى العائلات الأخرى أبداً أرقام طفلك أو مقاطعه، إلا أنه بموافقتك قد يظهر
  طفلك دون تمويه في مقطع أبرز اللقطات لأحد زملائه، تراه عائلة ذلك الزميل. وإذا رفضت أو لم تُجب،
  يُموَّه طفلك في كل مقطع تراه العائلات الأخرى. في لوحة صدارة تحديات المهارات للفريق، ترى العائلات
  الأخرى نتيجة طفلك فقط كترتيب مجهول الاسم، ولا يظهر اسمه الأول إلا إذا كانت الأكاديمية تُظهر الأسماء
  وسمحت أنت أيضاً بـ«الاسم في لوحات صدارة المهارات». ولا يُنشر شيء للعموم.
- **مدة الحفظ.** يُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. وتُحذف مقاطع تحديات المهارات خلال ٣٠ يوماً
  من قياسها (ويمكن للأكاديمية أن تختار مدة أقصر). وتُحفظ مقاطع أبرز اللقطات حتى نهاية الموسم، أو لمدة سنة بعد المباراة إذا لم يكن للموسم تاريخ انتهاء. وتُحفظ
  الأرقام ما دامت الأكاديمية تحتفظ بسجلات الأداء.
- **أين.** يُخزَّن الفيديو على Google Cloud في الدوحة، قطر، فقط. ويُحلَّل هناك، أو على خوادم Google
  Cloud آمنة في الاتحاد الأوروبي (هولندا)، وقد يُحلَّل في الولايات المتحدة إذا تعذّر ذلك في الاتحاد
  الأوروبي. لا تغادر الدوحة إلا نسخة مؤقتة لأجل التحليل، وتُحذف عند انتهائه. ويُظهر التطبيق مكان كل
  تحليل.
- **القرار لك، وكيف تسحب موافقتك.** عدم اتخاذ قرار يعني الرفض. افتح مركز الموافقات في التطبيق في أي
  وقت، واختر طفلك، وأوقف «تحليل الفيديو» أو «تحديات المهارات». تُحذف مقاطع طفلك ومقاطع أبرز لقطاته
  وأرقامه فوراً ولا يمكن استعادتها، ولا يُقاس طفلك في أي فيديو لاحق. قد يظل طفلك ظاهراً في الفيديو
  الخام المسجَّل مسبقاً حتى يُحذف بعد ٣٠ يوماً. وإذا تغيّرت كلمات هذا النص، نطلب موافقتك من جديد،
  ولا يُقاس شيء حتى تُجيب.

**Russian (DRAFT for native read)**

- Заголовок: Видео и ваш ребёнок
- **Что записывается.** Камеры на поле записывают занятия и матчи, которые запускает тренер. Если вы
  разрешите челленджи по навыкам, вы сами снимаете на свой телефон клипы — до 60 секунд каждый.
- **Звук.** Звук удаляется до того, как видео измеряют, и его никто не слушает. Клипы для тренеров и
  семей — без звука. В исходном видео звук может оставаться, пока его не удалят (см. «Сколько
  хранится»); скачать исходное видео нельзя.
- **Без распознавания лиц.** Игроков определяют по номеру на футболке, а тренер подтверждает, кто
  есть кто. Система никогда не распознаёт лица, не сохраняет изображения лиц и не использует голос.
- **Кто что видит.** Тренеры ребёнка видят всё. Вы видите числа ребёнка после того, как их утвердит
  тренер, и только те, в которых система уверена. Другие семьи никогда не видят числа и клипы вашего
  ребёнка; исключение — с вашего согласия ребёнок может быть виден без размытия в клипе с лучшими
  моментами товарища по команде, который видит семья этого товарища. Если вы отказались или не
  ответили, ребёнок размыт в каждом клипе, который видят другие семьи. В таблице лидеров команды по
  навыкам другие семьи видят результат вашего ребёнка только как анонимное место; имя появляется,
  только если академия показывает имена и вы также разрешили «Имя в таблицах лидеров по навыкам».
  Ничего не публикуется.
- **Сколько хранится.** Исходное видео удаляется через 30 дней после загрузки. Клипы челленджей
  удаляются в течение 30 дней после измерения (академия может выбрать срок короче). Клипы с лучшими
  моментами хранятся до конца сезона, а если дата окончания сезона не задана — год после матча. Числа хранятся столько же, сколько академия хранит данные о
  результатах.
- **Где.** Видео хранится только в Google Cloud в Дохе (Катар). Анализируется оно там же или на
  защищённых серверах Google Cloud в ЕС (Нидерланды), а если ЕС недоступен — возможно, в США. Для
  анализа Доху покидает только временная копия, и она удаляется после завершения анализа. Приложение
  показывает, где проходил каждый анализ.
- **Ваш выбор и как отозвать согласие.** Нет решения — значит нет. В любой момент откройте Центр
  согласий в приложении, выберите ребёнка и выключите «Видеоанализ» или «Челленджи по навыкам».
  Клипы, клипы с лучшими моментами и числа ребёнка сразу удаляются, восстановить их нельзя, и в
  следующих видео ребёнка больше не измеряют. В уже записанном исходном видео ребёнок может
  оставаться, пока его не удалят через 30 дней. Если формулировка этого текста изменится, мы спросим
  вас снова, и до вашего ответа ничего не измеряется.

---

## Part C. On-device dictation (new, not built)

Dictation lets a coach, guardian or adult athlete speak into the Academorix AI text box on mobile.
The phone turns speech into text on the device; only the text the person sends leaves the phone. Under-18
athletes have no Academorix AI, so they never see this button.

**Conditions the texts depend on** (the build must hold them, or the texts must change):

- Speech is recognised on the device only (on iOS, on-device recognition is required; on Android, the
  on-device recognizer). There is **no fallback to a cloud speech service**.
- If the device cannot recognise speech on the device in the chosen language, the product shows C5
  and does not offer dictation.
- No audio is stored or sent. The text goes into the box, and the person can edit it before sending.
- The free-text guard line (A3) stays visible while dictating.

### C1. Button

- English: Label (screen readers): Dictate · Hint: Speak instead of typing. Your words become text on
  this device.
- Arabic (DRAFT for native read): التسمية: إملاء · التلميح: تحدّث بدلاً من الكتابة. يتحوّل كلامك إلى نص
  على هذا الجهاز.
- Russian (DRAFT for native read): Название: Диктовка · Подсказка: Говорите вместо того, чтобы
  печатать. Речь превращается в текст на этом устройстве.

### C2. First use (shown once)

- English: Title: Dictation stays on your phone · Body: Your phone turns your voice into text on the
  device. No recording is sent to Academorix or to the AI provider; only the text you send is. Check
  the text before you send it. Do not include health or safeguarding details. · Button: Got it
- Arabic (DRAFT for native read): العنوان: يجري الإملاء على هاتفك فقط · النص: يحوّل هاتفك صوتك إلى نص على
  الجهاز نفسه. لا يُرسَل أي تسجيل صوتي إلى Academorix ولا إلى مزوّد الذكاء الاصطناعي، بل يُرسَل النص
  الذي ترسله أنت فقط. راجع النص قبل إرساله. لا تكتب أي تفاصيل صحية أو تتعلق بحماية الأطفال. · الزر:
  حسناً
- Russian (DRAFT for native read): Заголовок: Диктовка работает только на телефоне · Текст: Телефон
  превращает голос в текст прямо на устройстве. Запись голоса не отправляется ни в Academorix, ни
  поставщику ИИ — передаётся только текст, который вы отправите сами. Проверьте текст перед
  отправкой. Не указывайте сведения о здоровье и о защите детей. · Кнопка: Понятно

### C3. System permission texts

iOS reads these from the app's Info.plist (`NSMicrophoneUsageDescription`,
`NSSpeechRecognitionUsageDescription`), localised per language in the Expo config. Android shows the
rationale before the microphone permission.

| Text | English | Arabic (DRAFT for native read) | Russian (DRAFT for native read) |
| --- | --- | --- | --- |
| iOS microphone | Academorix uses the microphone only while you dictate, to turn your words into text on this device. | يستخدم Academorix الميكروفون أثناء الإملاء فقط، لتحويل كلامك إلى نص على هذا الجهاز. | Academorix использует микрофон только во время диктовки, чтобы превращать речь в текст на этом устройстве. |
| iOS speech recognition | Academorix turns your speech into text on this device when you dictate. The recording is not sent anywhere. | يحوّل Academorix كلامك إلى نص على هذا الجهاز عند الإملاء. ولا يُرسَل التسجيل إلى أي مكان. | Academorix превращает вашу речь в текст на этом устройстве во время диктовки. Запись никуда не отправляется. |
| Android rationale | Allow the microphone to dictate. Your words become text on this device; no recording is sent. | اسمح باستخدام الميكروفون للإملاء. يتحوّل كلامك إلى نص على هذا الجهاز، ولا يُرسَل أي تسجيل. | Разрешите доступ к микрофону для диктовки. Речь превращается в текст на этом устройстве, запись не отправляется. |

### C4. While dictating

| Text | English | Arabic (DRAFT for native read) | Russian (DRAFT for native read) |
| --- | --- | --- | --- |
| State | Listening… | جارٍ الاستماع… | Слушаю… |
| Stop button | Stop dictation | إيقاف الإملاء | Остановить диктовку |

### C5. Not available

- English: Dictation isn't available on this device in this language. Please type instead.
- Arabic (DRAFT for native read): الإملاء غير متاح على هذا الجهاز بهذه اللغة. يُرجى الكتابة بدلاً من
  ذلك.
- Russian (DRAFT for native read): Диктовка недоступна на этом устройстве для этого языка. Пожалуйста,
  введите текст вручную.

---

## Open decisions for the owner

Work starts on the recommended default in brackets.

1. One name for the AI in Arabic and Russian [ذكاء Academorix الاصطناعي and ИИ Academorix everywhere
   in the app and server strings, as in the notice and the consent; the public website keeps
   «Academorix AI»]. Default applied 2026-11-12.
2. Adult athlete wording for the `ai` consent [use A2a, now on fix/ai-launch].
3. Arabic and Russian for the under-18 message (A5) [add them to the server strings as drafts].
4. All defaults behind part B (raw video 30 days, video stored and analysed only on Google Cloud in
   Doha, Qatar, no audio, both `video` and `video_analysis`; DRAFT — for owner and counsel, ADR 0073)
   [as in `docs/policies/dpia-video-analysis.md` section 11].
5. A separate evaluation-set opt-in (B9) [yes, separate from `video_analysis`].
6. Dictation with no cloud fallback [yes; hide dictation where the device can't do it].
7. Native read of every Arabic and Russian text in this file, live ones included [before phase 4
   ships the consent and notice changes]. A model review on 2026-11-12 stands in until then; it does
   not replace Qossai's read of consent and legal text.
8. Digits in Arabic [Arabic-Indic (١٨, ٣٠) in consent and legal text; Latin in AI replies and
   figures]. Default applied 2026-11-12.
9. Gender of a child named by `{name}` in Arabic [neutral wording, B4]. Default applied 2026-11-12.
10. Russian for "shirt number" [«номер на футболке», as the glossary and the roster column; the live
    consent used «игровой номер»]. Default applied 2026-11-12.
11. Sign-off of the trial-day video consent (B10, `trial-video-v1`) together with DPIA video section 15
    [`video.trialDay` stays off for every academy until both are signed].
12. Counsel's approval of the guardian video text for a child (B12, ACA-871) [send B12 with
    `docs/reviews/video-consent-counsel-2026-11-26/README.md`; once approved, it replaces B3 for a
    child in the catalog in en, ar and ru, both text versions are raised and every older yes is asked
    again; until then the live texts of version `2026-11-23.1` stand, with their earlier region wording;
    the Doha-only wording goes live only with the new versions].
