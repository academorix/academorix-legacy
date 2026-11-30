/*
 * Staff invite → several addresses at once (backlog E18). The invite drawer takes one or more
 * email addresses; each becomes one `createStaffInvite` call (the existing endpoint), all with
 * the same role and teams. Pure, so `scripts/__tests__/invite-emails.test.mjs` can run it.
 */

/** The most addresses one submission may carry (keeps one drawer a short, reviewable list). */
export const MAX_INVITE_ADDRESSES = 20;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedInviteEmails {
  /** Valid addresses, trimmed, in the order typed, one per person (case-insensitive). */
  emails: string[];
  /** Entries that are not an email address, as typed. */
  invalid: string[];
}

/** Split a typed or pasted list on commas, semicolons, spaces and new lines. */
export function parseInviteEmails(text: string): ParsedInviteEmails {
  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    // A pasted "Name <a@b.co>" keeps the address inside the angle brackets.
    const entry = raw.replace(/^<|>$/g, "").trim();
    if (!entry) continue;
    if (!EMAIL.test(entry)) {
      invalid.push(entry);
      continue;
    }
    const key = entry.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    emails.push(entry);
  }
  return { emails, invalid };
}

export interface InviteOutcome {
  sent: number;
  failed: { email: string; error: unknown }[];
}

/** A stable idempotency suffix per address (case-insensitive), so editing the list never shifts keys. */
export function inviteKey(formKey: string, email: string): string {
  let h = 5381;
  for (const c of email.trim().toLowerCase()) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
  return `${formKey}-${h.toString(36)}`;
}

/**
 * The server refused because that address already has an open invite (backlog S10). The API client
 * folds Encore's `already_exists` onto `failed_precondition`, keeping the original on `encoreCode`;
 * the server's sentence is the fallback. The server does not refuse "already a member" here, so
 * this is the only duplicate it can name.
 */
export function isAlreadyInvited(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const x = e as { code?: unknown; encoreCode?: unknown; message?: unknown };
  if (x.encoreCode === "already_exists") return true;
  return (
    x.code === "failed_precondition" &&
    typeof x.message === "string" &&
    /already an open invite/i.test(x.message)
  );
}

/**
 * What to throw after a run of invites, or `null` when all went through.
 * - Every failure is an address that already has an open invite: a plain sentence naming them
 *   (`alreadyInvited`), whether or not others were sent.
 * - Nothing sent: rethrow the first original error, so the form shows the server's own words and
 *   the plan-limit / read-only prompts (they read the original error).
 * - Partly sent: a precondition error with the summary text, carrying the first failure's
 *   `planLimit` / `readOnly` flags.
 */
export function inviteFailure(
  outcome: InviteOutcome,
  summary: (reason: string) => string,
  alreadyInvited?: (emails: string[]) => string,
): unknown {
  const first = outcome.failed[0];
  if (!first) return null;
  if (alreadyInvited && outcome.failed.every((f) => isAlreadyInvited(f.error)))
    return Object.assign(new Error(alreadyInvited(outcome.failed.map((f) => f.email))), {
      code: "failed_precondition",
    });
  if (outcome.sent === 0) return first.error;
  const src = (first.error ?? {}) as { message?: unknown; planLimit?: unknown; readOnly?: unknown };
  const reason = typeof src.message === "string" ? src.message : "";
  const flags: Record<string, unknown> = {};
  if (src.planLimit !== undefined) flags.planLimit = src.planLimit;
  if (src.readOnly !== undefined) flags.readOnly = src.readOnly;
  return Object.assign(new Error(summary(reason)), { code: "failed_precondition" }, flags);
}

/**
 * Where to go after sending when the page that sent the person here asked to be returned to
 * (`state: { returnTo }` on the link, e.g. the business check). Only a path inside the console
 * is followed: anything else (another site, a protocol-relative link) is ignored.
 */
export function safeReturnTo(state: unknown): string | undefined {
  const v = (state as { returnTo?: unknown } | null)?.returnTo;
  if (typeof v !== "string" || !v.startsWith("/") || v.startsWith("//") || v.includes("\\"))
    return undefined;
  return v;
}
