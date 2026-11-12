/*
 * Branding health check (spec 057 §5.4 O2, row 15.52 / V.46): what an owner should fix so the
 * academy looks like itself everywhere — a logo, a dark-mode logo, readable colours, and the
 * sender name + reply-to its families see on email. Pure, so the card and its test share it.
 */

export type BrandingCheckId = "logo" | "darkLogo" | "contrast" | "senderName" | "replyTo";

export interface BrandingCheck {
  id: BrandingCheckId;
  ok: boolean;
}

export interface BrandingHealthInput {
  logo: { light: string | null; dark: string | null };
  /** Finding codes from the theming core's preview of the theme. */
  findingCodes: readonly string[];
  /** The academy's email identity; null when the caller can't read it (the checks are skipped). */
  email: { fromName: string; replyTo: string | null } | null;
  /**
   * Where the academy's own Reply-To (`branding.email.replyTo`, spec 057 V.7) stands. Given, the
   * reply-to check passes only when it is `verified` by code; absent (the status is still
   * loading or unreadable), the check falls back to "an address is set" on `email`.
   */
  replyToStatus?: "none" | "pending" | "verified" | null;
}

/** The Academorix default sender name: still showing it means the academy never set its own. */
const DEFAULT_SENDER = "academorix";

export function brandingHealth(input: BrandingHealthInput): BrandingCheck[] {
  const checks: BrandingCheck[] = [
    { id: "logo", ok: !!input.logo.light },
    // A derived dark logo (the light one reused) is readable but often vanishes on a dark band.
    { id: "darkLogo", ok: !!input.logo.dark },
    // CONTRAST_ADJUSTED is fine (the core fixed it); UNRESOLVABLE means our colour replaced theirs.
    { id: "contrast", ok: !input.findingCodes.includes("CONTRAST_UNRESOLVABLE") },
  ];
  if (input.email) {
    const name = input.email.fromName.trim().toLowerCase();
    checks.push({ id: "senderName", ok: !!name && name !== DEFAULT_SENDER });
  }
  // An address that isn't confirmed by its code is not on any email yet, so it doesn't count.
  if (input.replyToStatus) checks.push({ id: "replyTo", ok: input.replyToStatus === "verified" });
  else if (input.email) checks.push({ id: "replyTo", ok: !!input.email.replyTo?.trim() });
  return checks;
}
