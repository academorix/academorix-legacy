import type { Lang } from "./i18n.function";

/**
 * The widgets' half of "Was this page helpful?" and "Was this section helpful? / Report an issue"
 * (ACA-2690); the store is lib/feedback.mjs, answered by the Worker entry. The answer is the page,
 * its language, yes or no, (with a no) the note and (for a section) the section's id: nothing about
 * the reader. The request carries no credentials (`credentials: "omit"`, and the
 * Worker drops any cookie anyway) and the widget keeps nothing in the browser: no cookie, no
 * localStorage or sessionStorage, no id. Kept in step with lib/feedback.mjs by scripts/feedback.test.mjs.
 */
export const FEEDBACK_PATH = "/api/feedback";

/** The longest note the store keeps; the field stops there too. */
export const NOTE_MAX = 500;

export interface FeedbackAnswer {
  /** The page's own path, `/<lang>/<product>/…`. */
  page: string;
  lang: Lang;
  helpful: boolean;
  /** Only with a no; left out when empty. */
  note?: string;
  /** A reference section's id (the section widget); left out for the whole page. */
  section?: string;
}

/** The request body: exactly the keys the store accepts, and no note with a yes. */
export function feedbackBody(answer: FeedbackAnswer): string {
  const note = answer.helpful ? "" : (answer.note ?? "").trim().slice(0, NOTE_MAX);
  return JSON.stringify({
    page: answer.page,
    lang: answer.lang,
    helpful: answer.helpful,
    ...(note ? { note } : {}),
    ...(answer.section ? { section: answer.section } : {}),
  });
}

/** Send one answer; true once the store has it. Never throws. */
export async function sendFeedback(
  answer: FeedbackAnswer,
  send: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await send(FEEDBACK_PATH, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: feedbackBody(answer),
    });
    return res.status === 204;
  } catch {
    return false;
  }
}
