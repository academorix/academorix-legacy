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

// One plain address: no display name, spaces, CR/LF, commas or angle brackets (header injection).
const ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
// Replies must reach the academy, never land in our own mailboxes.
const OWN_DOMAIN = /@(?:[a-z0-9-]+\.)*(?:academorix|figentra)\.[a-z]+$/i;

/**
 * V.7 / row 2.36: the academy's Reply-To address, lower-cased; null when it is empty, not a single
 * plain address, longer than 254 characters, or on an Academorix / Figentra domain.
 * shortcut: format check only, no ownership proof; add a verify-by-link flow if replies are abused.
 */
export function sanitiseReplyTo(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v || v.length > 254 || !ADDRESS.test(v) || OWN_DOMAIN.test(v)) return null;
  return v;
}

export const SHORT_NAME_RULE = "Use up to 20 letters, numbers and spaces, or leave it empty";

/**
 * V.18: the academy short name on push — CR/LF, quotes, `<>` and `·` removed (the push prefix
 * separator), spaces collapsed, at most 20 characters; "" when nothing is left.
 */
export function shortNameOf(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/[\r\n"'`<>·]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20)
    .trim();
}

/*
 * #65: the email footer's public contact details (`branding.email.address` / `.phone` /
 * `.contactEmail` / `.website` / `.socials`). Same rule for the settings validator and for
 * `brandingFor`, which applies it again on read.
 */

/** One line of plain text: CR/LF and `<>` removed, spaces collapsed, at most `max` characters. */
export function plainLine(raw: string | null | undefined, max: number): string | null {
  const v = (raw ?? "")
    .replace(/[\r\n<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  return v || null;
}

const PHONE = /^\+?[0-9][0-9 ()-]{4,23}$/;

/** A phone number as typed (digits, spaces, `+ ( ) -`), or null. */
export function sanitisePhone(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  return PHONE.test(v) ? v : null;
}

/** An https link (no credentials, at most 300 characters), normalised; null otherwise. */
export function sanitiseHttpsUrl(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v || v.length > 300) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes("."))
      return null;
    return u.toString();
  } catch {
    return null;
  }
}

export const MAX_SOCIAL_LINKS = 6;

/** Social links typed as one line (spaces or commas between them); null when any is unusable. */
export function socialLinksOf(raw: string | null | undefined): string[] | null {
  const parts = (raw ?? "").split(/[\s,]+/).filter(Boolean);
  if (parts.length > MAX_SOCIAL_LINKS) return null;
  const links = parts.map(sanitiseHttpsUrl);
  return links.every((l): l is string => l !== null) ? links : null;
}
