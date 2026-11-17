import { consoleRolesWith } from "@academorix/iam";

/*
 * The runtime half of the notifications contract part. `notifications.ts` is generated (from
 * tools/scripts/data/contract-parts/notifications.json) and re-exports this file, so every name is
 * still imported from "./notifications".
 */

/** Roles that may send announcements and edit the academy's notification defaults. */
/** Derived from @academorix/iam (`announcements.send`). */
export const ANNOUNCE_ROLES = consoleRolesWith("announcements.send");

/**
 * #65: the emails Settings → Notifications → Email branding previews (sample content only, in the
 * caller's academy frame - the server reads the branding, never the client).
 */
export const EMAIL_BRANDING_TEMPLATES = [
  "magic-link",
  "staff-invite",
  "family-invite",
  "reset-password",
  "verify-email",
  "payment-due",
  "payment-receipt",
  "session-change",
] as const;
export type EmailBrandingTemplate = (typeof EMAIL_BRANDING_TEMPLATES)[number];
