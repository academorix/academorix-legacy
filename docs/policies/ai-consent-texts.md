# AI consent and notice texts

Status: **draft for the owner.** One place for every consent and notice text about AI, in English,
Arabic and Russian. Plan: `docs/plans/ai-full-scope-2026-11-11.md` section 10, item 2.

- **Part A, Academorix AI: live.** Copied word for word from the code on 2026-11-12. The source of
  each text is named. If this file and the code differ, the code is what people see.
- **Part B, video analysis: new.** Phase 5 is not built. The texts follow
  `docs/policies/dpia-video-analysis.md` and its proposed defaults (raw video 30 days, UAE storage,
  no face recognition). If the owner changes a default, the texts change with it.
- **Part C, on-device dictation: new.** Not built. Plan section 4: "dictation on mobile (on-device
  speech to text, text only is sent)".

**Every Arabic and Russian text in this file is a DRAFT for the owner's native read**, including the
live ones in part A: the repo records no native read of them. Arabic is Modern Standard Arabic, with
vowel marks only where a word could be misread (mostly passive verbs such as يُرسَل). Arabic numbers
use Arabic-Indic digits (١٨, ٣٠), as the live catalog does.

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

### A1. Academy notice (owner or admin turns AI on)

Shown in the console under Settings → AI before AI can be turned on
(`apps/console/src/components/dashboard/settings/ai-page.tsx`). Keys `console.assistant.notice.*` in
`packages/figentra/i18n/locales/{en,ar,ru}.json`. The server refuses to turn AI on unless the admin
accepted the current version, `AI_NOTICE_VERSION = "2026-11-11.3"`
(`packages/academorix/domain/src/assistant.ts`). **Any change to these texts needs a version bump.**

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
English source: `CONSENT_CENTER_LABELS.ai` in `packages/academorix/domain/src/safety/consent.ts`.
Catalog keys: `mobile.safety.consentKind.ai.label`, `mobile.safety.consentKind.ai.description`,
`console.care.safety.kit.consentKind.ai`.

**English**

- Label: Academorix AI
- Description: Your child's first name, age, teams, attendance and assessment results may be sent to
  Academorix AI (Anthropic's Claude API, in the United States) to draft briefs and suggestions a coach
  checks. Never medical, safeguarding or message records, and never used to train AI.

**Arabic (DRAFT for native read; live)**

- التسمية: ذكاء Academorix الاصطناعي
- الوصف: قد يُرسَل الاسم الأول لطفلك وعمره وفرقه وحضوره ونتائج تقييماته إلى ذكاء Academorix الاصطناعي
  (واجهة Claude البرمجية من Anthropic، في الولايات المتحدة) لصياغة موجزات واقتراحات يراجعها المدرّب.
  لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم أبداً لتدريب الذكاء
  الاصطناعي.

**Russian (DRAFT for native read; live)**

- Название: ИИ Academorix
- Описание: Имя ребёнка, его возраст, команды, посещаемость и результаты оценок могут передаваться ИИ
  Academorix (Claude API компании Anthropic, в США), чтобы готовить сводки и рекомендации, которые
  проверяет тренер. Никогда — медицинские записи, записи о защите детей или сообщения, и никогда для
  обучения ИИ.

**A2a. Adult athlete wording (new, proposed).** The live description says "your child", but an
athlete from 18 decides their own `ai` consent. Proposed text for that reader:

- English: Your first name, age, teams, attendance and assessment results may be sent to Academorix
  AI (Anthropic's Claude API, in the United States) to draft briefs and suggestions a coach checks.
  Never medical, safeguarding or message records, and never used to train AI.
- Arabic (DRAFT for native read): قد يُرسَل اسمك الأول وعمرك وفرقك وحضورك ونتائج تقييماتك إلى ذكاء
  Academorix الاصطناعي (واجهة Claude البرمجية من Anthropic، في الولايات المتحدة) لصياغة موجزات
  واقتراحات يراجعها المدرّب. لا تُرسَل أبداً السجلات الطبية أو سجلات الحماية أو الرسائل، ولا تُستخدم
  أبداً لتدريب الذكاء الاصطناعي.
- Russian (DRAFT for native read): Ваше имя, возраст, команды, посещаемость и результаты оценок могут
  передаваться ИИ Academorix (Claude API компании Anthropic, в США), чтобы готовить сводки и
  рекомендации, которые проверяет тренер. Никогда — медицинские записи, записи о защите детей или
  сообщения, и никогда для обучения ИИ.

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

`CANT_HELP` in `services/insights/assistant/chat-agent.ts`. The Arabic and Russian are already marked
"DRAFT for native read" in the code.

- English: Academorix AI can't help with health, injury or safeguarding questions. Please contact the
  academy directly.
- Arabic (DRAFT for native read; live): لا يستطيع Academorix AI المساعدة في الأسئلة المتعلقة بالصحة أو
  الإصابات أو حماية الأطفال. يُرجى التواصل مع الأكاديمية مباشرة.
- Russian (DRAFT for native read; live): Academorix AI не может помочь с вопросами о здоровье, травмах
  или защите детей. Пожалуйста, обратитесь в академию напрямую.

### A7. What AI never sees (mobile)

Keys `mobile.ai.error.denied`, `mobile.ai.sheet.privateScreen`.

- English: Academorix AI never looks at safeguarding or medical records. · Academorix AI never sees
  safeguarding or medical information, so it has nothing to offer on this screen.
- Arabic (DRAFT for native read; live): لا يطّلع Academorix AI أبدًا على سجلات الحماية أو السجلات
  الطبية. · لا يطّلع Academorix AI أبدًا على معلومات الحماية أو المعلومات الطبية، لذلك لا يوجد ما
  يقدمه في هذه الشاشة.
- Russian (DRAFT for native read; live): Academorix AI никогда не смотрит записи о защите детей и
  медицинские данные. · Academorix AI никогда не видит сведения о защите детей и медицинские данные,
  поэтому на этом экране он ничем не поможет.

### A8. Notes on the live texts (for the owner)

1. **The name drifts in Arabic and Russian.** The notice and the consent use ذكاء Academorix الاصطناعي
   and ИИ Academorix. Other live strings (A6, A7, `settings.item.ai.description`,
   `mobile.wallet.ai.description`) keep "Academorix AI" untranslated. Recommended: use the notice and
   consent form everywhere, because those are the texts people accept.
2. **Wearable data is not named.** `docs/AI.md` section 2.3 allows wearable aggregates (consented
   only) in the coach brief. The AI services do not read wearable data today. If they start to, the
   consent description (A2) and the notice (A1) must name it, and `AI_NOTICE_VERSION` must change.
3. **Adult athletes** read "your child" today. A2a proposes their own text.

---

## Part B. Video analysis (new, not built)

A new Consent Centre kind, proposed key `video_analysis`, separate from `photo`, `video` and `ai`
(DPIA section 6). Opt-in: no decision means no. Analysis needs both `video` and `video_analysis`. An
AI-written summary also needs `ai`. Fusion with Footbar also needs the wearable consent. Sport words
(sprints, passes) in the product come from `sport(key)` / `terminology()`; these texts use words that
fit every sport with shirt numbers.

### B1. Consent Centre (guardian)

**English**

- Label: Video analysis
- Description: Cameras at the field may record your child's training and matches so the academy can
  measure movement, such as distance, speed and sprints, and make short clips for your child's coaches
  and you. Players are found by shirt number and confirmed by a coach, never by face. Video stays in
  the UAE and raw video is deleted after 30 days.

**Arabic (DRAFT for native read)**

- التسمية: تحليل الفيديو
- الوصف: قد تسجّل الكاميرات في الملعب تدريبات طفلك ومبارياته، لتقيس الأكاديمية حركته، مثل المسافة
  والسرعة والانطلاقات السريعة، وتُعِدّ مقاطع قصيرة يراها مدرّبو طفلك وأنت. يُتعرَّف على اللاعبين من رقم
  القميص ويؤكّد المدرّب هويتهم، ولا يُستخدم الوجه أبداً. يبقى الفيديو في الإمارات، ويُحذف الفيديو الخام
  بعد ٣٠ يوماً.

**Russian (DRAFT for native read)**

- Название: Видеоанализ
- Описание: Камеры на поле могут записывать тренировки и матчи вашего ребёнка, чтобы академия измеряла
  его движение — дистанцию, скорость, рывки — и готовила короткие клипы для тренеров ребёнка и для вас.
  Игроков определяют по номеру на футболке, а тренер подтверждает, кто есть кто; по лицу — никогда.
  Видео хранится в ОАЭ, исходное видео удаляется через 30 дней.

### B2. Consent Centre (athlete from 18)

- English: Cameras at the field may record your training and matches so the academy can measure your
  movement, such as distance, speed and sprints, and make short clips for your coaches and you.
  Players are found by shirt number and confirmed by a coach, never by face. Video stays in the UAE
  and raw video is deleted after 30 days.
- Arabic (DRAFT for native read): قد تسجّل الكاميرات في الملعب تدريباتك ومبارياتك، لتقيس الأكاديمية
  حركتك، مثل المسافة والسرعة والانطلاقات السريعة، وتُعِدّ مقاطع قصيرة يراها مدرّبوك وأنت. يُتعرَّف على
  اللاعبين من رقم القميص ويؤكّد المدرّب هويتهم، ولا يُستخدم الوجه أبداً. يبقى الفيديو في الإمارات،
  ويُحذف الفيديو الخام بعد ٣٠ يوماً.
- Russian (DRAFT for native read): Камеры на поле могут записывать ваши тренировки и матчи, чтобы
  академия измеряла ваше движение — дистанцию, скорость, рывки — и готовила короткие клипы для ваших
  тренеров и для вас. Игроков определяют по номеру на футболке, а тренер подтверждает, кто есть кто;
  по лицу — никогда. Видео хранится в ОАЭ, исходное видео удаляется через 30 дней.

### B3. "How video analysis works" (the guardian's "Learn more")

**English**

- **What is recorded.** Video of the field during a session or match that a coach starts. No sound.
- **How players are found.** The system reads shirt numbers. A coach checks and confirms who is who.
  You see nothing before the coach confirms. It never uses face recognition.
- **What is measured.** Movement (distance, speed, sprints, where on the field) and events such as
  passes and shots. Every number shows how sure the system is. It never gives your child a score or a
  rank.
- **Who sees it.** Your child's coaches and you. Other families never see your child's numbers or
  clips. Nothing is public.
- **Where and how long.** Video is stored in the UAE. Raw video is deleted after 30 days. Clips and
  numbers are kept as long as the academy keeps performance records.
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
- **أين ولأي مدة.** يُخزَّن الفيديو في الإمارات. ويُحذف الفيديو الخام بعد ٣٠ يوماً. وتُحفظ المقاطع
  والأرقام ما دامت الأكاديمية تحتفظ بسجلات الأداء.
- **ملخصات الذكاء الاصطناعي.** إذا سمحتَ أيضاً بذكاء Academorix الاصطناعي، يمكنه كتابة ملخص قصير من
  الأرقام. ولا يتلقى الفيديو أبداً.
- **Footbar.** إذا كنتَ تشارك أيضاً بيانات Footbar مع الأكاديمية، يمكن دمجها مع أرقام الفيديو.
- **القرار لك.** عدم اتخاذ قرار يعني الرفض. يمكنك تغيير إجابتك في أي وقت من مركز الموافقات. إذا رفضتَ،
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
- **Где и как долго.** Видео хранится в ОАЭ. Исходное видео удаляется через 30 дней. Клипы и числа
  хранятся столько же, сколько академия хранит данные о результатах.
- **Сводки ИИ.** Если вы также разрешите ИИ Academorix, он сможет написать короткую сводку по числам.
  Само видео он никогда не получает.
- **Footbar.** Если вы также передаёте академии данные Footbar, их можно объединить с числами из видео.
- **Ваш выбор.** Нет решения — значит нет. Вы можете изменить ответ в любой момент в Центре согласий.
  Если вы откажетесь, клипы и числа ребёнка будут удалены, а в клипах, которые видят другие семьи,
  ребёнок будет размыт. Ребёнок может оставаться в исходном видео, пока оно не будет удалено через
  30 дней; открыть его могут только тренеры.

### B4. Saying no after a yes (confirmation)

`{name}` is the child's first name.

- English: Title: Stop video analysis for {name}? · Body: Their clips and numbers will be deleted. This
  can't be undone. You can allow it again later. · Buttons: Stop video analysis · Keep it on
- Arabic (DRAFT for native read): العنوان: إيقاف تحليل الفيديو لـ {name}؟ · النص: ستُحذف مقاطعه
  وأرقامه، ولا يمكن التراجع عن ذلك. يمكنك السماح به مرة أخرى لاحقاً. · الأزرار: إيقاف تحليل الفيديو ·
  إبقاؤه مفعّلاً
- Russian (DRAFT for native read): Заголовок: Остановить видеоанализ для {name}? · Текст: Клипы и числа
  будут удалены. Это нельзя отменить. Позже вы сможете снова разрешить видеоанализ. · Кнопки:
  Остановить видеоанализ · Оставить

The Arabic body uses the masculine form (مقاطعه وأرقامه). A native reader should confirm how the
product handles gender for a child's name (for example a neutral wording such as "ستُحذف المقاطع
والأرقام الخاصة بـ {name}").

### B5. Academy notice (owner or admin turns video analysis on)

Same pattern as A1: a versioned notice (proposed `VIDEO_NOTICE_VERSION`), recorded in the audit
event when an owner or admin accepts it.

**English**

- Title: Before you turn on video analysis
- What is recorded: video of the field during sessions and matches a coach starts. No sound. Cameras
  never point at changing rooms, toilets or car parks.
- How players are identified: by shirt number, confirmed by a coach. No face recognition.
- Where it is kept: video is stored in the UAE. Raw video is deleted after 30 days.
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
- كيف يُتعرَّف على اللاعبين: من رقم القميص، ويؤكّد المدرّب هويتهم. بلا تعرّف على الوجه.
- أين يُحفظ: يُخزَّن الفيديو في الإمارات، ويُحذف الفيديو الخام بعد ٣٠ يوماً.
- الأطفال: لا يُقاس أداء الطفل إلا بعد موافقة وليّ أمره على تحليل الفيديو لهذا الطفل. ولا تُحفظ أي
  أرقام للأطفال الآخرين، ويُموَّهون في المقاطع المشتركة.
- الغرض: تدريب الرياضيين فقط. لا لتقييم الموظفين أو محاسبتهم، ولا يُنشر للعموم أبداً.
- ضع لافتة الملعب ليعرف كل من في الملعب أنه مُسجَّل.
- مربع الاختيار: قرأتُ هذا وأوافق عليه نيابةً عن الأكاديمية
- الزر: تشغيل تحليل الفيديو · إلغاء

**Russian (DRAFT for native read)**

- Заголовок: Прежде чем включить видеоанализ
- Что записывается: видео поля во время занятий и матчей, которые запускает тренер. Без звука. Камеры
  никогда не направляются на раздевалки, туалеты и парковки.
- Как определяют игроков: по номеру на футболке, тренер подтверждает. Без распознавания лиц.
- Где хранится: видео хранится в ОАЭ. Исходное видео удаляется через 30 дней.
- Дети: ребёнка измеряют только после того, как его опекун разрешит видеоанализ для этого ребёнка. Для
  остальных детей числа не сохраняются, а в общих клипах они размыты.
- Цель: только тренировка спортсменов. Не для оценки и наказания сотрудников и никогда не публично.
- Повесьте табличку у поля, чтобы все знали, что поле записывается.
- Флажок: Я прочитал(а) это и принимаю от имени академии
- Кнопка: Включить видеоанализ · Отмена

### B6. Field sign (printed, at each recorded field)

`{academy}` is the academy's name.

- English: This field is recorded for coaching. Video is analysed to measure players' movement. No
  face recognition and no sound. Video is kept privately in the UAE, and raw video is deleted after
  30 days. Questions? Ask a coach or contact {academy}.
- Arabic (DRAFT for native read): هذا الملعب مُسجَّل لأغراض التدريب. يُحلَّل الفيديو لقياس حركة
  اللاعبين. بلا تعرّف على الوجه وبلا صوت. يُحفظ الفيديو بشكل خاص في الإمارات، ويُحذف الفيديو الخام بعد
  ٣٠ يوماً. لديك سؤال؟ اسأل أحد المدرّبين أو تواصل مع {academy}.
- Russian (DRAFT for native read): Это поле записывается для тренировок. Видео анализируется, чтобы
  измерять движение игроков. Без распознавания лиц и без звука. Видео хранится закрыто в ОАЭ, исходное
  видео удаляется через 30 дней. Есть вопросы? Спросите тренера или свяжитесь с {academy}.

### B7. Staff notice (coaches and staff who work on recorded fields)

- English: Sessions on fields with cameras are recorded for coaching athletes. You may appear in the
  video. It is never used to judge or discipline staff. Raw video is deleted after 30 days.
- Arabic (DRAFT for native read): تُسجَّل الحصص في الملاعب المزوّدة بكاميرات لأغراض تدريب الرياضيين.
  قد تظهر في الفيديو. ولا يُستخدم أبداً لتقييم الموظفين أو محاسبتهم. ويُحذف الفيديو الخام بعد ٣٠
  يوماً.
- Russian (DRAFT for native read): Занятия на полях с камерами записываются для тренировки
  спортсменов. Вы можете попасть в кадр. Видео никогда не используется для оценки или наказания
  сотрудников. Исходное видео удаляется через 30 дней.

### B8. Messages in the product

| Where | English | Arabic (DRAFT for native read) | Russian (DRAFT for native read) |
| --- | --- | --- | --- |
| Coach, report header | Players not included (no video analysis consent): {count} | لاعبون غير مشمولين (لا موافقة على تحليل الفيديو): {count} | Не включены (нет согласия на видеоанализ): {count} |
| Family, no consent | Video analysis is off for {name}. You can allow it in the Consent Centre. | تحليل الفيديو غير مفعّل لـ {name}. يمكنك السماح به من مركز الموافقات. | Видеоанализ для {name} выключен. Его можно разрешить в Центре согласий. |
| Family, waiting for the coach | Results appear after the coach checks them. | تظهر النتائج بعد أن يراجعها المدرّب. | Результаты появятся после проверки тренером. |
| Next to every number | How sure: high · medium · low | مستوى الثقة: مرتفع · متوسط · منخفض | Уверенность: высокая · средняя · низкая |
| Family and coach views | Report a mistake | الإبلاغ عن خطأ | Сообщить об ошибке |
| Experimental numbers (foot) | Experimental: check before you rely on it. | تجريبي: تحقّق منه قبل الاعتماد عليه. | Экспериментально: проверьте, прежде чем полагаться на это. |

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

Status: **built behind `video.trialDay` (off everywhere); the English is final for the owner's
sign-off, Arabic and Russian are DRAFTS for the native read.** DPIA video section 13. Trialists are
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
  matched by the number they wear and confirmed by staff, never by face. Video stays in the UAE, and
  raw video is deleted 30 days after upload. Your child's clips and numbers are deleted 30 days after
  the trial closes without joining (the academy may set 1 to 90 days), at the latest 180 days after
  the trial if no decision is made, or a year after the trial if your child joins. Saying no does
  not change the trial. You can withdraw at any time, and the clips are deleted at once.
- Trialist (18 and over): The academy may film this trial session to help decide on your place.
  Only the staff who decide on registrations at this team see your short clips and movement
  numbers, such as distance and speed, next to the coach's decision. Everyone else in your clips is
  blurred, and you are blurred in everyone else's. Players are matched by the number they wear and
  confirmed by staff, never by face. Video stays in the UAE, and raw video is deleted 30 days after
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
  يُتعرَّف على اللاعبين من الرقم الذي يرتدونه ويؤكّد الموظفون هويتهم، ولا يُستخدم الوجه أبداً. يبقى
  الفيديو في الإمارات، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. تُحذف مقاطع طفلك وأرقامه بعد ٣٠
  يوماً من إغلاق التجربة دون انضمام (ويمكن للأكاديمية أن تحدّد من ١ إلى ٩٠ يوماً)، وبعد ١٨٠ يوماً من
  التجربة على الأكثر إذا لم يُتّخذ قرار، أو بعد سنة من التجربة إذا انضمّ طفلك. الرفض لا يغيّر شيئاً
  في التجربة. يمكنك سحب الموافقة في أي وقت، وتُحذف المقاطع فوراً.
- المتقدّم (١٨ عاماً فأكثر): قد تصوّر الأكاديمية جلسة التجربة هذه للمساعدة في القرار بشأن مكانك. لا
  يرى مقاطعك القصيرة وأرقام حركتك، مثل المسافة والسرعة، إلا الموظفون الذين يقرّرون طلبات التسجيل في
  هذا الفريق، بجانب قرار المدرّب. يُموَّه كل شخص آخر في مقاطعك، وتُموَّه صورتك في مقاطع الآخرين.
  يُتعرَّف على اللاعبين من الرقم الذي يرتدونه ويؤكّد الموظفون هويتهم، ولا يُستخدم الوجه أبداً. يبقى
  الفيديو في الإمارات، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه. تُحذف مقاطعك وأرقامك بعد ٣٠ يوماً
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
  Видео хранится в ОАЭ, исходное видео удаляется через 30 дней после загрузки. Клипы и показатели
  ребёнка удаляются через 30 дней после того, как проба закрыта без зачисления (академия может задать
  от 1 до 90 дней), не позднее чем через 180 дней после пробы, если решения нет, или через год после
  пробы, если ребёнок зачислен. Отказ ничего не меняет в пробе. Согласие можно отозвать в любой
  момент — клипы удалятся сразу.
- Кандидат (18 лет и старше): Академия может снимать это пробное занятие, чтобы помочь решить вопрос
  о вашем месте. Ваши короткие клипы и показатели вашего движения — дистанцию, скорость — видят
  только сотрудники, которые решают по заявкам на запись в эту команду, рядом с решением тренера.
  Все остальные в ваших клипах размыты, а вы размыты в клипах других. Игроков определяют по игровому
  номеру, а сотрудники подтверждают, кто есть кто; по лицу — никогда. Видео хранится в ОАЭ, исходное
  видео удаляется через 30 дней после загрузки. Ваши клипы и показатели удаляются через 30 дней после
  того, как проба закрыта без зачисления (академия может задать от 1 до 90 дней), не позднее чем
  через 180 дней после пробы, если решения нет, или через год после пробы, если вас зачислили. Отказ
  ничего не меняет в пробе. Согласие можно отозвать в любой момент — клипы удалятся сразу.
- Инструкция для сотрудников: Прочитайте этот текст родителю или дайте его прочитать, затем запишите
  ответ. (Для взрослого: … кандидату …)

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
- Arabic (DRAFT for native read): العنوان: يبقى الإملاء على هاتفك · النص: يحوّل هاتفك صوتك إلى نص على
  الجهاز نفسه. لا يُرسَل أي تسجيل صوتي إلى Academorix ولا إلى مزوّد الذكاء الاصطناعي، بل يُرسَل النص
  الذي ترسله أنت فقط. راجع النص قبل إرساله. لا تكتب أي تفاصيل صحية أو تتعلق بحماية الأطفال. · الزر:
  حسناً
- Russian (DRAFT for native read): Заголовок: Диктовка остаётся на телефоне · Текст: Телефон
  превращает голос в текст прямо на устройстве. Запись голоса не отправляется ни в Academorix, ни
  поставщику ИИ — отправляется только текст, который вы отправите сами. Проверьте текст перед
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

1. One name for the AI in Arabic and Russian [ذكاء Academorix الاصطناعي and ИИ Academorix everywhere,
   as in the notice and the consent].
2. Adult athlete wording for the `ai` consent [use A2a].
3. Arabic and Russian for the under-18 message (A5) [add them to the server strings as drafts].
4. All defaults behind part B (raw video 30 days, UAE, no audio, both `video` and `video_analysis`)
   [as in `docs/policies/dpia-video-analysis.md` section 11].
5. A separate evaluation-set opt-in (B9) [yes, separate from `video_analysis`].
6. Dictation with no cloud fallback [yes; hide dictation where the device can't do it].
7. Native read of every Arabic and Russian text in this file, live ones included [before phase 4
   ships the consent and notice changes].
8. Sign-off of the trial-day video consent (B10, `trial-video-v1`) together with DPIA video section 13
   [`video.trialDay` stays off for every academy until both are signed].
