/**
 * The press kit's paragraph about us (ACA-2341), in English and in Arabic.
 *
 * The press page shows the paragraph in the page's language, and under it the English and Arabic
 * versions verbatim (`boilerplate.languages`, never translated), so an article in either language
 * can quote it whatever the reader's page. The Arabic text is also the Arabic dictionary's
 * translation of the English one (`./ar/land/company.constant.ts`), so `/ar` and the Arabic version
 * never differ. Wording is approved by the press contact before a change ships.
 */

/** The boilerplate paragraph of the press kit (its word count is counted on the page). */
export const ABOUT_PARAGRAPH =
  "Academorix is the operating system for sports academies. Owners, coaches, front desks and families share one place for schedules, attendance, player progress, guardian safety and payments, in English, Arabic and Russian. Built in the United Arab Emirates, it hosts every academy's personal data on Amazon Web Services in Milan, Italy, for now, with AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and works for any sport, from football and swimming to karate and padel.";

/** The same paragraph in Arabic. */
export const ABOUT_PARAGRAPH_AR =
  "أكاديموريكس هو نظام التشغيل للأكاديميات الرياضية. يجتمع المالكون والمدرّبون والاستقبال والعائلات في مكان واحد للجداول والحضور وتقدّم اللاعبين وسلامة الأطفال مع أولياء الأمور والمدفوعات، بالإنجليزية والعربية والروسية. بُني في الإمارات العربية المتحدة، ويستضيف البيانات الشخصية لكل أكاديمية حالياً على Amazon Web Services في ميلانو، إيطاليا، مع ميزات الذكاء الاصطناعي في السويد (Amazon Bedrock) والولايات المتحدة (Anthropic)، ويناسب أي رياضة، من كرة القدم والسباحة إلى الكاراتيه والبادل.";
