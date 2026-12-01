# Consent wording draft: "Ask about this match" and match summaries (DRAFT)

> **Wired 28 Nov 2026 (ACA-2499).** The family passage is in the live `ai` texts (guardian and adult
> athlete, en / ar / ru) as `AI_CONSENT_TEXT_VERSION = "2026-11-28.1"`; the final words, and how they
> differ from section 2 below (no UAE storage sentence, legal v2.2; the academy switch condition; the
> Video analysis yes named with the coach's confirmation), are in `ai-consent-texts.md` A11. Earlier
> yes answers are asked again (option 2 of section 1, by the ACA-2125 rule). The console switch and
> its words dialog are in Settings → AI. This file stays as the record of the draft.

> **Decided 26 Nov 2026 (CTO, on the owner's "apply all recommendations"; ACA-1422).** Video
> questions are allowed for academies outside the US. `ai.video.ask.outsideUs` is an academy
> setting (not an operator flag), off by default; an owner or admin turns it on in Settings → AI
> after accepting the academy-facing words `setting.ai.video.ask.outsideUs.description` (en, ar, ru,
> plus fr, es, pt-BR; version `VIDEO_OUTSIDE_US_WORDING_VERSION` in
> `services/platform/ai/settings-read.ts`). Per-child guardian consent is required (the AI yes and
> the Video analysis yes, already checked per call). Video summaries wait behind the same setting.
> The family passage in section 2 is the drafted en / ar / ru wording; wiring it into the consent
> texts (section 4, step 2) is the consent lane's change. Its storage sentence must follow the
> hosting text of ACA-2125 (no "stored in the UAE" while data is hosted elsewhere). Video AI stays
> off in production until a real video runner exists.

Status: **draft for the owner's reading. Not signed, not in code.** Nothing here is wired into the
live consent texts (`CONSENT_CENTER_LABELS` in `packages/academorix/domain/src/safety/consent.ts`,
the mobile strings `mobile.safety.consentKind.ai.*`) and **no text version has been changed**. It
supports the owner's decision of 12 Nov (AI processing may run in the EU or US, storage stays in the
UAE) applied to video questions for academies outside the US
(`apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md`, row 12, "DRAFT amendment 18 Nov 2026"). Date of this
draft: 17 Nov 2026 (file name), written 18 Nov 2026.

## 1. Is a new consent needed?

**Recommendation: no new consent kind. Add one passage to the existing "Academorix AI" (`ai`) text
and give that text a new version.** Reasons, from the code:

- The two gates already exist and are separate. The child's **AI yes** (`ai`, read by
  `aiAllowedAthletes`) decides whether a child is named or measured in what reaches the model
  (`agent/video-ask-facts.ts`: a confirmed player without it is "a player of ours", counted only).
  The **Video analysis yes** (`video_analysis`, plus `video` for a child) decides whether a track
  can carry an athlete at all (`services/coaching/video-analysis/ask.ts`, `consentedAthletes`).
  Both are needed for a name or a number; neither is new.
- What is missing is the words. The `ai` text lists what is sent (name, age, teams, squad role,
  shirt number, attendance, assessment results, balances and invoice lines) and never mentions
  match events or numbers measured from video. The `video_analysis` text covers measuring and clips
  and says nothing about AI. A guardian who read only those two texts was not told that, with a
  coach's confirmation, their child's first name and match numbers may go to Academorix AI. The
  passage in section 2 closes that gap in the place a guardian already looks for "what AI is sent".
- A new kind (for example `ai_video`) would add a third question for every family, a new Consent
  Centre row, a new enum value across API, database and apps, and a new yes to collect, for data
  that is already behind two yes answers. Only worth it if the owner wants a separate, explicit yes
  for video. If so, the same text below is its description.

**What a new text version does to existing yes answers: nothing automatic.** A version is only
recorded with each new decision (`consentTextVersion`, written by `services/care/safety/family.ts`);
`currentConsents` and `aiConsentGranted` read the latest decision and ignore the version. So a family
that said yes to the old words keeps a yes in force, shown in the consent history with the older
version; nothing is revoked, expired or re-asked, and a family that says yes again after the change
is recorded against the new version. Strictly, an old yes was not given to the new passage. The
owner's options, none of which I have built:

1. **Keep existing yes answers** and show the new passage at the family's next Consent Centre
   visit. The yes already covers sending the child's data to Academorix AI outside the UAE; the new
   passage names one more kind of fact. Lightest.
2. **Ask again before video questions are used for a child**: a re-ask for children whose `ai` yes
   carries an older version. Needs a small build (a banner or inbox ask and a check); recommended if
   the owner or the privacy contact reads the passage as a new purpose rather than a clarification.
3. **A separate `ai_video` yes** (see above).

The switch `ai.video.ask.outsideUs` is off everywhere, so the owner can decide before any academy
outside the US uses the feature. Proposed version string (a proposal only, not set):
`AI_CONSENT_TEXT_VERSION = "2026-11-18.1"`.

The AI notice an owner accepts (`AI_NOTICE_VERSION`, an academy-level step) is a separate decision:
changing it makes every academy accept again. The addendum (section 5) already plans one bump; the
owner decides whether this passage rides on it.

## 2. Proposed passage, added after the existing `ai` text

Covers what is sent, where it is processed, who can ask, that no decision means no, and how to
withdraw. It also names the match summaries (`video.match-summary`), which use the same facts. The
child's text is for the guardian (an athlete under 18 never uses AI themself); the adult athlete's
text is for the athlete's own Consent Centre.

### 2.1 Guardian

**English (proposed)**

> Academorix AI can also answer your child's coaches' questions about a match that was analysed
> from video, and write a short summary of it. It is sent the times of match events (for example
> shots and sprints) and measured numbers, never the video, a picture or a face. Your child's first
> name, shirt number and numbers from the match are included only if a coach has confirmed who is
> who; otherwise your child shows only as "a player of ours". Only the coaches of your child's team
> can ask. The facts are processed outside the UAE, in the United States or the EU; the data itself
> stays stored in the UAE. This needs your Video analysis yes as well. Without a yes, nothing about
> your child is sent. You can take your yes back at any time in the Consent Centre; it applies from
> the next question.

**Arabic (DRAFT, needs native read)**

> يمكن لذكاء Academorix الاصطناعي أيضاً الإجابة عن أسئلة مدرّبي طفلك حول مباراة جرى تحليلها من الفيديو،
> وكتابة ملخّص قصير لها. يُرسَل إليه أوقات أحداث المباراة (مثل التسديدات والانطلاقات السريعة) وأرقام
> مقيسة، ولا يُرسَل أبداً الفيديو أو صورة أو وجه. ولا يُضاف الاسم الأول لطفلك ورقم قميصه وأرقامه في
> المباراة إلا إذا أكّد المدرّب هوية اللاعبين؛ وإلا يظهر طفلك فقط بوصفه «لاعباً من فريقنا». ولا يستطيع
> السؤال إلا مدرّبو فريق طفلك. تُعالَج الحقائق خارج الإمارات، في الولايات المتحدة أو الاتحاد الأوروبي،
> وتبقى البيانات نفسها مخزّنة في الإمارات. ويلزم لذلك أيضاً موافقتك على «تحليل الفيديو». وبدون موافقة لا
> يُرسَل أي شيء عن طفلك. يمكنك سحب موافقتك في أي وقت من مركز الموافقات، ويسري ذلك من السؤال التالي.

**Russian (DRAFT, needs native read)**

> ИИ Academorix может также отвечать на вопросы тренеров вашего ребёнка о матче, проанализированном
> по видео, и писать его краткую сводку. Ему передаются время событий матча (например, ударов и
> рывков) и измеренные показатели, но никогда видео, снимок или лицо. Имя ребёнка, номер на футболке
> и его показатели в матче включаются только если тренер подтвердил, кто есть кто; иначе ребёнок
> указывается лишь как «игрок нашей команды». Задавать вопросы могут только тренеры команды вашего
> ребёнка. Факты обрабатываются за пределами ОАЭ, в США или ЕС; сами данные хранятся в ОАЭ. Для этого
> нужно также ваше «да» на видеоанализ. Без согласия о ребёнке ничего не передаётся. Вы можете отозвать
> согласие в любой момент в Центре согласий; оно действует со следующего вопроса.

### 2.2 Adult athlete (own Consent Centre)

**English (proposed)**

> Academorix AI can also answer your coaches' questions about a match that was analysed from video,
> and write a short summary of it. It is sent the times of match events (for example shots and
> sprints) and measured numbers, never the video, a picture or a face. Your first name, shirt number
> and numbers from the match are included only if a coach has confirmed who is who; otherwise you
> show only as "a player of ours". Only the coaches of your team can ask. The facts are processed
> outside the UAE, in the United States or the EU; your data itself stays stored in the UAE. This
> needs your Video analysis yes as well. Without a yes, nothing about you is sent. You can take your
> yes back at any time in the Consent Centre; it applies from the next question.

**Arabic (DRAFT, needs native read)**

> يمكن لذكاء Academorix الاصطناعي أيضاً الإجابة عن أسئلة مدرّبيك حول مباراة جرى تحليلها من الفيديو،
> وكتابة ملخّص قصير لها. يُرسَل إليه أوقات أحداث المباراة (مثل التسديدات والانطلاقات السريعة) وأرقام
> مقيسة، ولا يُرسَل أبداً الفيديو أو صورة أو وجه. ولا يُضاف اسمك الأول ورقم قميصك وأرقامك في المباراة
> إلا إذا أكّد المدرّب هوية اللاعبين؛ وإلا تظهر فقط بوصفك «لاعباً من فريقنا». ولا يستطيع السؤال إلا
> مدرّبو فريقك. تُعالَج الحقائق خارج الإمارات، في الولايات المتحدة أو الاتحاد الأوروبي، وتبقى بياناتك
> نفسها مخزّنة في الإمارات. ويلزم لذلك أيضاً موافقتك على «تحليل الفيديو». وبدون موافقة لا يُرسَل أي شيء
> عنك. يمكنك سحب موافقتك في أي وقت من مركز الموافقات، ويسري ذلك من السؤال التالي.

**Russian (DRAFT, needs native read)**

> ИИ Academorix может также отвечать на вопросы ваших тренеров о матче, проанализированном по видео,
> и писать его краткую сводку. Ему передаются время событий матча (например, ударов и рывков) и
> измеренные показатели, но никогда видео, снимок или лицо. Ваше имя, номер на футболке и ваши
> показатели в матче включаются только если тренер подтвердил, кто есть кто; иначе вы указываетесь
> лишь как «игрок нашей команды». Задавать вопросы могут только тренеры вашей команды. Факты
> обрабатываются за пределами ОАЭ, в США или ЕС; сами ваши данные хранятся в ОАЭ. Для этого нужно
> также ваше «да» на видеоанализ. Без согласия о вас ничего не передаётся. Вы можете отозвать согласие
> в любой момент в Центре согласий; оно действует со следующего вопроса.

## 3. Checked against the code (what the words promise)

| Promise in the text | Where the code keeps it |
| --- | --- |
| Events, times and measured numbers only, never video, a picture or a face | `video_match_events` reads video-analysis' event list and stats; `videoAskFacts` copies kinds, times, clip ranges, sides, player labels, numbers with confidence (`agent/video-ask-facts.ts`); the summaries read `videoMatchStats` (`agent/tools/video.ts`) |
| Name, shirt number and numbers only if a coach confirmed who is who | A track carries an athlete only when `confirmedAt` is set, the athlete is on our side and still has the video analysis consent (`services/coaching/video-analysis/ask.ts`, `isNamed`); the assistant then needs the AI yes (`aiAllowedAthletes`); otherwise "a player of ours" and a count |
| Only the team's coaches can ask | The read answers the coach of the fixture's team only, anyone else `not_found` (`coachedFixture`); the tool's audience is staff |
| Processed outside the UAE (US or EU), stored in the UAE | `inference_geo` "us" pinned by the engine (`services/platform/ai/inference-geo.ts`); the EU only if the Bedrock flag is turned on (addendum §1a); storage and the video worker stay in the UAE |
| Needs the Video analysis yes too | `consentedAthletes` in video-analysis before any track carries an athlete |
| No decision means no; withdrawal applies from the next question | `aiAllowedAthletes` and `consentedAthletes` are read per call; a withdrawal deletes the stored drafts about the child (`consent-withdrawal.ts`) |

## 4. To do if the owner approves (not done)

1. Owner chooses option 1, 2 or 3 in section 1, and the Arabic and Russian get a native read.
2. Then, in one change by the lane that owns consent: the `ai` description (guardian and adult) in
   `consent.ts` and the mobile strings, `AI_CONSENT_TEXT_VERSION`, part A of
   `apps/academorix/docs/src/internal/policies/ai-consent-texts.md` (a new A11), and the public AI page if it lists what is sent.
3. Only then may an operator turn on `ai.video.ask.outsideUs` for an academy outside the US.
