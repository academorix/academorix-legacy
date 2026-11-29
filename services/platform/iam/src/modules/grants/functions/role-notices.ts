import { roleChangedIntent, type Iso, type NotificationIntent } from "@academorix/domain";

/*
 * A role was given, changed or taken away: the staff member it belongs to is told (the role key
 * only). Pure, so the one rule that matters is tested on its own: a person who changed their own
 * access is never told about it.
 */
export function roleChangeIntents(input: {
  /** Who made the change (AuthData). */
  actorUserId: string;
  change: "granted" | "changed" | "revoked";
  grant: { subjectUserId: string; role?: string | null; permission?: string | null };
  dedupeKey: string;
  at: Iso;
}): NotificationIntent[] {
  if (input.grant.subjectUserId === input.actorUserId) return [];
  return [
    roleChangedIntent({
      recipientUserId: input.grant.subjectUserId,
      dedupeKey: input.dedupeKey,
      change: input.change,
      role: input.grant.role ?? input.grant.permission ?? "access",
      at: input.at,
    }),
  ];
}
