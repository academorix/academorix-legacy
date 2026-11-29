/**
 * Search-engine ownership tags for the marketing site (SEO audit L10). Dependency-free.
 *
 * The values are the public strings Google Search Console and Bing Webmaster Tools ask a site to
 * publish in a `<meta>` tag — not secrets. They come from two public build variables and render
 * nothing when unset. (Verifying the domain by DNS TXT needs neither.)
 *
 *   NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION  → <meta name="google-site-verification" content="…">
 *   NEXT_PUBLIC_BING_SITE_VERIFICATION    → <meta name="msvalidate.01" content="…">
 */

/** What the two tools issue: letters, digits, `-` and `_`. Anything else is ignored. */
const TOKEN = /^[A-Za-z0-9_-]{8,128}$/;

const clean = (raw: string | undefined): string | undefined => {
  const v = raw?.trim();
  return v && TOKEN.test(v) ? v : undefined;
};

export interface VerificationMeta {
  google?: string;
  other?: Record<string, string>;
}

/** Next `metadata.verification` for the tags that are set; undefined when neither is. */
export function verificationMeta(env: {
  google?: string;
  bing?: string;
}): VerificationMeta | undefined {
  const google = clean(env.google);
  const bing = clean(env.bing);
  if (!google && !bing) return undefined;
  return {
    ...(google ? { google } : {}),
    ...(bing ? { other: { "msvalidate.01": bing } } : {}),
  };
}
