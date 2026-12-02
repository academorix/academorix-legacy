/*
 * Status email to academies (ACA-2938), the pure part of the delivery: who receives it once, what the
 * email holds, and its provider idempotency key. No Encore.
 *
 * The words are the support service's (the owner-approved status texts, filled there); this file only
 * lays them out: English first, then Arabic right to left, each paragraph escaped. The subject is in
 * the recipient's language (Arabic for `ar`, English otherwise); the body always holds both, as the
 * status page does.
 */

export interface StatusNoticeWords {
  subject: { en: string; ar: string };
  text: { en: string; ar: string };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The email for one recipient. */
export function statusNoticeMail(
  words: StatusNoticeWords,
  locale: string | null,
): { subject: string; html: string; text: string } {
  const ar = (locale ?? "").toLowerCase().startsWith("ar");
  return {
    subject: ar ? words.subject.ar : words.subject.en,
    html: `<p lang="en" dir="ltr">${escapeHtml(words.text.en)}</p>\n<p lang="ar" dir="rtl">${escapeHtml(words.text.ar)}</p>`,
    text: `${words.text.en}\n\n${words.text.ar}`,
  };
}

/** The provider idempotency key of one person's copy: one per notice per person. */
export const statusNoticeIdempotencyKey = (noticeKey: string, userId: string): string =>
  `status-notice:${noticeKey}:${userId}`;

/**
 * Each person once, with the first academy they were found in (the contacts are read in that
 * academy's context). An owner of two academies gets one email, not two.
 */
export function onePerPerson(
  byAcademy: readonly { tenantId: string; userIds: readonly string[] }[],
): Map<string, string[]> {
  const seen = new Set<string>();
  const out = new Map<string, string[]>();
  for (const { tenantId, userIds } of byAcademy)
    for (const u of userIds) {
      if (seen.has(u)) continue;
      seen.add(u);
      const list = out.get(tenantId);
      if (list) list.push(u);
      else out.set(tenantId, [u]);
    }
  return out;
}

/** The longest words accepted (the approved texts are a few hundred characters). */
export const STATUS_NOTICE_MAX_CHARS = 2000;

/** Whether the words are something to send: all four present and within bounds. */
export function wordsOk(w: StatusNoticeWords): boolean {
  const all = [w.subject.en, w.subject.ar, w.text.en, w.text.ar];
  return all.every(
    (s) => typeof s === "string" && s.trim().length > 0 && s.length <= STATUS_NOTICE_MAX_CHARS,
  );
}
