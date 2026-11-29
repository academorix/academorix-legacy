/*
 * First-run rules (TASKLIST 5.8; spec 045 journeys) — pure, so they are unit-tested in node.
 * `first-run-store.ts` keeps the device flags; the screens read the server's answers.
 */

/** "Skip for now" on the verify-email screen hides the prompt for a week. */
export const VERIFY_SNOOZE_MS = 7 * 86_400_000;

/** Offer the soft verify-email screen: the server says unverified and it was not skipped lately. */
export function shouldPromptVerify(input: {
  emailVerified: boolean | undefined;
  skippedAt: number | null;
  now: number;
}): boolean {
  if (input.emailVerified !== false) return false;
  return input.skippedAt === null || input.now - input.skippedAt >= VERIFY_SNOOZE_MS;
}

export type ChecklistItemId = "verifyEmail" | "setup" | "arrival" | "notifications" | "invite";

/**
 * Each row's label. "setup" is the personal journey (language, appearance, notifications,
 * security — the account); "arrival" is the academy's own steps. They can both show at once, so
 * every language must word them differently (Arabic and Russian once said the same thing twice).
 */
export const CHECKLIST_LABELS = {
  verifyEmail: "mobile.checklist.verifyEmail",
  setup: "mobile.checklist.setup",
  arrival: "mobile.arrival.checklist",
  notifications: "mobile.checklist.notifications",
  invite: "mobile.checklist.invite",
} as const satisfies Record<ChecklistItemId, string>;

export interface ChecklistInput {
  emailVerified: boolean | undefined;
  /** spec 045 personal journey: complete / in progress / not started; undefined while loading. */
  setupComplete: boolean | undefined;
  /** spec 057 §6.3 arrival journey ("Finish setting up") complete; undefined while loading. */
  arrivalComplete?: boolean | undefined;
  /** Push permission granted or a device already registered. */
  notificationsOn: boolean | undefined;
  /** Console staff may invite; `invited` = they opened the share sheet. */
  canInvite: boolean;
  invited: boolean;
}

/** The items to show, in order, each with its done state. Items still loading are left out. */
export function checklistItems(input: ChecklistInput): { id: ChecklistItemId; done: boolean }[] {
  const items: { id: ChecklistItemId; done: boolean | undefined }[] = [
    { id: "verifyEmail", done: input.emailVerified === undefined ? true : input.emailVerified },
    { id: "setup", done: input.setupComplete },
    { id: "arrival", done: input.arrivalComplete },
    { id: "notifications", done: input.notificationsOn },
    ...(input.canInvite ? [{ id: "invite" as const, done: input.invited }] : []),
  ];
  return items.flatMap((i) => (i.done === undefined ? [] : [{ id: i.id, done: i.done }]));
}
