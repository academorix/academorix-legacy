/*
 * Spec 057 §4.3: the From display name sanitiser. Pure (no Encore primitive) so the settings
 * Definitions File can validate `branding.email.fromName` with the same rule `brandingFor` applies.
 */

// Display names that would pass for Academorix or a mailbox provider's own mail.
const IMPERSONATION =
  /academorix|figentra|gmail|google|outlook|microsoft|hotmail|yahoo|icloud|apple|postmaster|mailer-daemon|no-?reply/i;

/**
 * The From display name: CR/LF, quotes, `<>`, `@` and URLs stripped, at most 64 characters;
 * null when nothing usable is left or the name impersonates Academorix or a mail provider.
 */
export function sanitiseFromName(raw: string | null | undefined): string | null {
  const clean = (raw ?? "")
    .replace(/(?:https?:\/\/|www\.)\S*/gi, "")
    .replace(/[\r\n]/g, " ")
    .replace(/["'`<>@]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64)
    .trim();
  if (!clean || IMPERSONATION.test(clean)) return null;
  return clean;
}
