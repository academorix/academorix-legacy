/**
 * Where Academorix AI runs and when it is on, in words: the one source of every sentence on the
 * website that says where AI requests are processed, that AI is on from day one, and what an
 * athlete under 18 gets (ACA-2817).
 *
 * Settled wording (CTO, from recorded owner decisions, 29 Nov 2026):
 *
 *   - where: AI processing may run in the United States or the European Union, always disclosed,
 *     while stored data stays where `DATA_LOCATION` (`@academorix/domain/company-facts`) says
 *     (27 Nov decision, Legal Framework v2.2). One sentence, used everywhere; no page names a single
 *     provider's country as "the one exception". Ireland is never named here: it is true only for
 *     document reading (`scripts/__tests__/ireland-claims.test.mjs`, ACA-2623);
 *   - on from day one: AI is on for every academy from day one and one switch turns it off; a
 *     child's data still goes to AI only with the academy's switch on and the guardian's consent
 *     (25 Nov "AI day 1, all on", reconfirmed 28 Nov);
 *   - under 18: there is no age gate; the consent wording of /ai is the wording everywhere.
 *
 * Pages build their sentences from these words, and the Arabic and Russian dictionaries translate
 * them from the same entries, so the three languages cannot drift apart. The twelve on-demand
 * languages translate each sentence that uses them in `public/i18n/<code>.json` (a sentence that
 * also says where data is hosted stays English there until a native review, ACA-2837). The old
 * variants fail `scripts/__tests__/ai-wording-claims.test.mjs`.
 *
 * Legal text is not built from here: the terms, privacy notice and DPA change only through a signed
 * legal version (the v1.0.2 bundle, ACA-2753).
 */

/** The AI wording in one language. */
export interface AiProcessingWords {
  /** Where AI requests are processed, a whole sentence. */
  readonly where: string;
  /** AI is on from day one and one switch turns it off, as a list item (no full stop). */
  readonly onFromDayOne: string;
  /** A child's data reaches AI only with the academy's switch on and the guardian's yes, a whole sentence. */
  readonly childConsent: string;
  /** What an athlete under 18 gets, the /ai consent wording (two sentences). */
  readonly under18: string;
}

/** The AI wording in English, Arabic and Russian (Arabic written first-hand). */
export const AI_PROCESSING: {
  readonly en: AiProcessingWords;
  readonly ar: AiProcessingWords;
  readonly ru: AiProcessingWords;
} = Object.freeze({
  en: Object.freeze({
    where:
      "Academorix AI requests are processed in the United States or the European Union, and are not used to train models.",
    onFromDayOne: "AI is on from day one for every academy, and one switch turns it off",
    childConsent:
      "A child's data goes to AI only while the academy's switch is on and their guardian has said yes.",
    under18:
      "An athlete under 18 gets no Assistant of their own. Coaches and guardians may still use it, with the family's yes.",
  }),
  ar: Object.freeze({
    where:
      "تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج.",
    onFromDayOne: "الذكاء الاصطناعي مفعّل من اليوم الأول لكل أكاديمية، ومفتاح واحد يوقفه",
    childConsent:
      "ولا تصل بيانات الطفل إلى الذكاء الاصطناعي إلا والمفتاح مفعّل في الأكاديمية وبعد موافقة ولي أمره.",
    under18:
      "لا يحصل الرياضي دون 18 سنة على مساعد خاص به. ويمكن للمدرّبين وأولياء الأمور استخدامه مع موافقة الأسرة.",
  }),
  ru: Object.freeze({
    where:
      "Запросы Academorix AI обрабатываются в США или Европейском союзе и не используются для обучения моделей.",
    onFromDayOne:
      "ИИ включён с первого дня для каждой академии, и один переключатель его выключает",
    childConsent:
      "Данные ребёнка попадают в ИИ, только пока переключатель академии включён и родитель дал согласие.",
    under18:
      "У спортсмена младше 18 лет нет собственного Ассистента. Тренеры и родители по-прежнему могут им пользоваться — с согласия семьи.",
  }),
});
