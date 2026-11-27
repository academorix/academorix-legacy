# Media day: the "AI portrait" consent text (draft, for reading)

Status: **draft, not approved.** Version `2026-11-27.0-draft` (`AI_PORTRAIT_CONSENT_TEXT_VERSION` in
`packages/academorix/domain/src/safety/consent.ts`). Row MD-2, issue ACA-1095. It belongs with the
Media day privacy assessment (`dpia-media-day.md`, branch `docs/dpia-media-day-2026-11-26`).

The owner and counsel read this text before any family sees it. Until then the code keeps the kind
closed: it is not listed in the Consent Centre (`CONSENT_CENTER_KINDS` leaves out every kind whose
version ends in `-draft`), the server refuses a decision on it, no yes to it counts
(`consentGrantCurrent`), and the phone has no words for it (`apps/mobile/components/safety/domain-labels.ts`).

## What is built

- A separate Consent Centre kind `ai_portrait`, apart from `photo` (appearing in team photos) and
  `ai` (a child's data sent to Academorix AI), as the owner decided on 14 Nov.
- Versioned wording: every decision records the version it was given against, as for `ai`,
  `video_analysis`, `skills_challenges` and `photo`. A change of words is "ask again", never a
  withdrawal (ACA-2125).
- The rule Media day reads (`aiPortraitGranted`): a current `ai_portrait` yes AND, for a child, a photo
  yes in force. An adult athlete decides it for themselves. It never allows public use; that also needs
  a Marketing yes.
- A guardian decides it per child; an adult athlete (18+) for themselves
  (`SELF_DECIDED_CONSENT_KINDS`).

## The text to read

The guardian's text (English, the source):

> **AI portrait**
>
> The academy may use photos of your child to make an AI-made portrait for media day. Your child's
> face stays as it is; only the kit, the light and the background are changed, and nobody writes
> instructions about your child. Your child's coach checks the portrait, then you approve it before
> anyone else sees it, and it is always marked as AI-made. The academy keeps it privately and never
> uses it on its website, social channels or in print unless you also say yes to Marketing. The photos
> and the portrait are hosted on Google Cloud in Doha, Qatar, and are never used to train AI. If you
> withdraw, the portrait and the photos are deleted, including any copy the portrait service holds.

The adult athlete's own text (18+, deciding for themselves):

> **AI portrait**
>
> The academy may use photos of you to make an AI-made portrait for media day. Your face stays as it
> is; only the kit, the light and the background are changed, and nobody writes instructions about
> you. Your coach checks the portrait, then you approve it before anyone else sees it, and it is
> always marked as AI-made. The academy keeps it privately and never uses it on its website, social
> channels or in print unless you also say yes to Marketing. The photos and the portrait are hosted on
> Google Cloud in Doha, Qatar, and are never used to train AI. If you withdraw, the portrait and the
> photos are deleted, including any copy the portrait service holds.

Arabic (guardian):

> **صورة شخصية بالذكاء الاصطناعي**
>
> قد تستخدم الأكاديمية صورًا لطفلك لإنشاء صورة شخصية بالذكاء الاصطناعي ليوم التصوير. يبقى وجه طفلك كما
> هو، ولا يتغيّر إلا الزيّ والإضاءة والخلفية، ولا يكتب أحد أي تعليمات عن طفلك. يراجع مدرّب طفلك الصورة،
> ثم توافق أنت عليها قبل أن يراها أي شخص آخر، وتحمل دائمًا علامة تبيّن أنها مُنشأة بالذكاء الاصطناعي.
> تحتفظ الأكاديمية بها بشكل خاص، ولا تستخدمها أبدًا على موقعها الإلكتروني أو قنواتها على وسائل التواصل
> الاجتماعي أو في المطبوعات إلا إذا وافقت أيضًا على التسويق. تُستضاف الصور والصورة الشخصية على Google Cloud
> في الدوحة، قطر، ولا تُستخدم أبدًا لتدريب الذكاء الاصطناعي. إذا سحبت موافقتك، تُحذف الصورة الشخصية والصور،
> بما في ذلك أي نسخة تحتفظ بها خدمة إنشاء الصور.

Russian (guardian):

> **ИИ-портрет**
>
> Академия может использовать фотографии вашего ребёнка, чтобы создать портрет с помощью ИИ ко дню
> съёмки. Лицо ребёнка остаётся таким, как есть; меняются только форма, освещение и фон, и никто не
> пишет никаких указаний о вашем ребёнке. Тренер ребёнка проверяет портрет, затем вы одобряете его,
> прежде чем его увидит кто-либо ещё, и он всегда помечен как созданный ИИ. Академия хранит его
> закрыто и никогда не использует на своём сайте, в соцсетях или в печати, если вы не дали также
> согласие на маркетинг. Фотографии и портрет размещены в Google Cloud в Дохе (Катар) и никогда не
> используются для обучения ИИ. Если вы отзовёте согласие, портрет и фотографии будут удалены, включая
> любую копию у сервиса, создающего портреты.

The Arabic and Russian texts are drafts from the English; the language review reads them with it.

## Points for the reader

1. **Where the portrait is made.** The owner decided on 14 Nov that no child's photo is processed
   outside the UAE; the platform is now hosted in Doha, Qatar (ACA-2125). No portrait provider is
   chosen (assessment, open decision 1). The text names hosting only; once a provider is chosen, the
   place it runs is added and the version is bumped.
2. **"Nobody writes instructions about your child."** True of the code: the method is a fixed
   constant (`PORTRAIT_METHOD`, MD-3) with no prompt field.
3. **"Always marked as AI-made"** depends on MD-6, and **"your child's coach checks ... then you
   approve it"** on MD-5. Media day stays off until both are built.
4. **Deletion "including any copy the portrait service holds"** depends on the provider's deletion by
   id (assessment, open decision 1) and on MD-7 wiring withdrawal to the purge.
5. **Public use only with Marketing** is assessment open decision 3, proposed on 14 Nov.

## Approving the text

1. Replace `AI_PORTRAIT_CONSENT_TEXT_VERSION` with a dated version without `-draft` (for example
   `2026-12-01.1`); the kind then joins `CONSENT_CENTER_KINDS` by itself.
2. Add the phone words (`CONSENT_KIND_KEYS.ai_portrait`, a `descriptionSelf` for the adult) and the
   catalog keys `mobile.safety.consentKind.ai_portrait.*` and
   `console.care.safety.kit.consentKind(Description).ai_portrait` in every language.
3. Make `ai_portrait` required in the consent report totals (`ConsentReportWire`; the server fills it
   once the kind is listed) and regenerate the client.
