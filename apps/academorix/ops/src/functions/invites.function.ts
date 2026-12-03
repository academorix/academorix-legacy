/*
 * Academy invite form rules and the sign-up link (invite-only sign-up). The server re-checks the
 * form; this only keeps an operator from sending an invite it will refuse. Nothing here ever
 * holds, stores or logs a code.
 */

export const NOTE_MAX = 200;
/** Days until an invite expires; the server allows 1 to 90 and defaults to 14. */
export const EXPIRY_DAYS = [7, 14, 30, 90] as const;
export type ExpiryDays = (typeof EXPIRY_DAYS)[number];
export const EXPIRY_DEFAULT: ExpiryDays = 14;

/** The language of the founder's invitation email. */
export const EMAIL_LANGUAGES = ["en", "ar", "ru"] as const;
export type EmailLanguage = (typeof EMAIL_LANGUAGES)[number];

/** Backlog L13: "" for no offer, else a founding offer key (`@academorix/domain` FOUNDING_OFFERS). */
export interface InviteForm {
  email: string;
  note: string;
  ttlDays: number;
  language: EmailLanguage;
  offer?: string;
}

export type InviteProblem = "email" | "note";

/** The founder's address is required here: the invite is bound to it. */
export function inviteProblem(form: InviteForm): InviteProblem | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return "email";
  if (form.note.trim().length > NOTE_MAX) return "note";
  return null;
}

/** The request body: trimmed, and no empty note. */
export function issueInput(form: InviteForm): {
  email: string;
  note?: string;
  ttlDays: number;
  language: EmailLanguage;
  offer?: string;
} {
  const note = form.note.trim();
  return {
    email: form.email.trim(),
    ...(note ? { note } : {}),
    ttlDays: form.ttlDays,
    language: form.language,
    ...(form.offer ? { offer: form.offer } : {}),
  };
}

export const INVITE_FILTERS = [
  "all",
  "open",
  "expiring",
  "redeemed",
  "revoked",
  "expired",
] as const;
export type InviteFilter = (typeof INVITE_FILTERS)[number];

/** An open invite counts as expiring within this many days. */
export const EXPIRING_DAYS = 7;

/** `expiring`: open invites that lapse within a week (and have not lapsed yet). */
export function visibleInvites<T extends { status: string; expiresAt?: string }>(
  invites: readonly T[],
  filter: InviteFilter,
  now: number = Date.now(),
): T[] {
  if (filter === "expiring") {
    const horizon = now + EXPIRING_DAYS * 86_400_000;
    return invites.filter((i) => {
      const at = i.expiresAt ? Date.parse(i.expiresAt) : NaN;
      return i.status === "open" && at >= now && at <= horizon;
    });
  }
  return invites.filter((i) => filter === "all" || i.status === filter);
}

/**
 * A redeemed invite that carried a founding offer may hold a place the academy never used (founding
 * failed after the code was redeemed). The server decides whether one is held; this only offers it.
 */
export const canReleaseOfferPlace = (invite: { status: string; offer?: string | null }): boolean =>
  invite.status === "redeemed" && Boolean(invite.offer);

/** Only an open invite can be revoked (the server ignores the rest). */
export const canRevoke = (invite: { status: string }): boolean => invite.status === "open";

/*
 * The console that belongs to this ops host (packages/academorix/brand/src/config/brand.definition.json
 * `urls`; local development: the console's Vite port). Null on a host this does not know, so
 * the screen never shows a link that may be wrong.
 */
const CONSOLE_ORIGINS = new Map<string, string>([
  ["ops.academorix.com", "https://console.academorix.com"],
  ["staging.ops.academorix.com", "https://staging.console.academorix.com"],
  // staging-aws: the host map on its own domain (owner direction 2026-11-13); console. is the
  // console there as in production (ACA-3137 FLAG 3), app. only 301s to it.
  ["ops.academorix.online", "https://console.academorix.online"],
  // Dev on workers.dev (apps/academorix/docs/src/internal/runbooks/review-loop.md): the Workers of the same environment.
  [
    "academorix-operator-dev.academorix.workers.dev",
    "https://academorix-console-dev.academorix.workers.dev",
  ],
  ["localhost", "http://localhost:3200"],
  ["127.0.0.1", "http://localhost:3200"],
]);

export function consoleOrigin(opsHostname: string): string | null {
  return CONSOLE_ORIGINS.get(opsHostname.toLowerCase()) ?? null;
}

/**
 * Where a founder creates the academy: the console's sign-up page at its academy step, which has
 * the "Invitation code" field. The console reads no code from the address, and a code never
 * belongs in a URL, so the link carries none.
 */
export function signUpLink(opsHostname: string): string | null {
  const origin = consoleOrigin(opsHostname);
  return origin ? `${origin}/sign-up?step=academy` : null;
}
