/*
 * The Google Search Console verification code of an academy website (SEO / GEO audit item A9, row
 * SEO-T11). An academy served on its free address (`<slug>` host) proves to Google that it owns
 * the site with Google's "HTML tag" method: Google shows
 *
 *   <meta name="google-site-verification" content="CODE" />
 *
 * and the academy pastes either the CODE or that whole tag. The code is stored as the bare value in
 * the site document's `seo.googleVerification` (the editor extracts it on paste) and the public
 * site draws the tag on its primary host's pages while the site is open to search engines. An
 * academy with its own domain is verified by the platform's domain check instead.
 *
 * The code is public by nature (it sits in every page's source): not a secret, no person's data.
 * Pure: the editor (what to store, what to say), the validator in `site-v2.ts` and the tests share
 * it. The renderer in `apps/sites/renderer/src/functions/seo.function.ts` keeps the same pattern by hand (it only imports types).
 */

/** What a code looks like: 20 to 100 letters, digits, underscores and dashes. */
export const GOOGLE_VERIFICATION_PATTERN = /^[A-Za-z0-9_-]{20,100}$/;

/** The longest text the field takes: a whole tag with its code. */
export const GOOGLE_VERIFICATION_MAX_INPUT = 400;

const NOT_A_CODE =
  "This is not a Google verification code. Paste the code Google shows (20 to 100 letters, digits, - and _), or the whole <meta> tag.";
const NOT_THE_TAG =
  'This tag is not Google\'s verification tag. It must be <meta name="google-site-verification" content="...">.';

export type GoogleVerificationRead =
  | { ok: true; code: string | null }
  | { ok: false; reason: string };

/** The value of one attribute in a tag's text, or null. */
function attribute(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? "") : null;
}

/**
 * What the academy pasted: nothing (`code: null`, which clears the field), the bare code, or the
 * whole `<meta name="google-site-verification" content="...">` tag, from which the code is taken.
 * Anything else is refused with a plain reason. A tag that holds more than one tag, a script or
 * another meta name is refused, never half-read.
 */
export function readGoogleVerification(input: unknown): GoogleVerificationRead {
  if (input === undefined || input === null) return { ok: true, code: null };
  if (typeof input !== "string") return { ok: false, reason: NOT_A_CODE };
  const text = input.trim();
  if (!text) return { ok: true, code: null };
  if (text.length > GOOGLE_VERIFICATION_MAX_INPUT) return { ok: false, reason: NOT_A_CODE };
  if (text.startsWith("<")) {
    const tag = /^<meta\b([^<>]*?)\/?>$/i.exec(text);
    if (!tag) return { ok: false, reason: NOT_THE_TAG };
    const name = attribute(tag[1]!, "name");
    const content = attribute(tag[1]!, "content");
    if (name === null || name.trim().toLowerCase() !== "google-site-verification")
      return { ok: false, reason: NOT_THE_TAG };
    if (content === null || !GOOGLE_VERIFICATION_PATTERN.test(content.trim()))
      return { ok: false, reason: NOT_A_CODE };
    return { ok: true, code: content.trim() };
  }
  return GOOGLE_VERIFICATION_PATTERN.test(text)
    ? { ok: true, code: text }
    : { ok: false, reason: NOT_A_CODE };
}

/**
 * What the document may hold: nothing, or the bare code as `readGoogleVerification` extracts it
 * (a pasted tag is refused here: the editor stores the code). Null when fine.
 */
export function googleVerificationProblem(stored: unknown): string | null {
  if (stored === undefined || stored === null || stored === "") return null;
  return typeof stored === "string" && GOOGLE_VERIFICATION_PATTERN.test(stored) ? null : NOT_A_CODE;
}
