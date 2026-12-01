/**
 * Which notice a page shows above a translation that is not final, and its words (ACA-2108).
 *
 *   - `legalTranslation`: an approved, versioned legal document (terms, privacy policy and DPA
 *     v1.0, `translationFinal`) shown in English because its translation into this locale is not
 *     final yet. The text is approved, only the translation is missing: "Translation pending. The
 *     English version prevails." — never "Pending legal review".
 *   - `legalDraft`: any other legal document (the cookie policy, the delete-account page): still a
 *     draft awaiting legal review, from `siteSettings.notices` ("Pending legal review").
 *   - `pending`: any other page with untranslated parts, from `siteSettings.notices`.
 *
 * The `legalTranslation` sentence is translated by the locale's TypeScript dictionary (Arabic,
 * Russian) when it has an entry for it, and reads in English otherwise. Dependency-free (tested
 * directly by `scripts/__tests__/translation-notice.test.mjs`).
 */

export type NoticeKind = "pending" | "legalDraft" | "legalTranslation";

/** The English sentence of the `legalTranslation` notice, and its dictionary key. */
export const LEGAL_TRANSLATION_NOTICE = "Translation pending. The English version prevails.";

/** The notice a document in a non-final locale shows. */
export function noticeKind(doc: {
  _type: string;
  translationFinal?: readonly string[] | null;
}): NoticeKind {
  if (doc._type !== "legal") return "pending";
  // An empty list names no final translation: the document is still a draft (ACA-2158).
  return doc.translationFinal?.length ? "legalTranslation" : "legalDraft";
}

/** The notice's words: a bold title and, for the two settings notices, a body. */
export interface NoticeText {
  title: string;
  body?: string;
}

/**
 * The words of a notice of `kind`, from the locale's translated `notices` settings and, for the
 * `legalTranslation` sentence, the locale's TypeScript dictionary strings (empty: English).
 */
export function noticeText(
  kind: NoticeKind,
  notices: {
    pendingTitle: string;
    pendingBody: string;
    legalDraftTitle: string;
    legalDraftBody: string;
  },
  strings: Readonly<Record<string, string>> = {},
): NoticeText {
  if (kind === "legalTranslation")
    return { title: strings[LEGAL_TRANSLATION_NOTICE] || LEGAL_TRANSLATION_NOTICE };
  return kind === "legalDraft"
    ? { title: notices.legalDraftTitle, body: notices.legalDraftBody }
    : { title: notices.pendingTitle, body: notices.pendingBody };
}

/** The notice as one line of text, as a reader sees it ("Title. Body", or the sentence alone). */
export function noticeLabel(text: NoticeText): string {
  return text.body ? `${text.title}. ${text.body}` : text.title;
}
