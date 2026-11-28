import { collectMentions } from "./mentions.ts";

/*
 * The pure half of Messages (R1-60): time in words, who a thread is shown to, which mentions are
 * sent, which pane a phone shows. No React, so `messages-model.test.ts` runs under plain Node.
 * Nothing here decides what a person may do: the server answers that, and these rules only shape
 * what it returned.
 */

export type PersonKind = "staff" | "guardian" | "athlete";

/** The avatar role of a thread member: families keep drawn avatars, staff may show a photo. */
export function avatarRoleOf(kind: PersonKind): "coach" | "guardian" | "athlete" {
  return kind === "staff" ? "coach" : kind;
}

const STEPS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/**
 * "just now", "5 minutes ago", "yesterday" in the person's language; past a week the date itself.
 * Never a bare time, so a message from last month cannot read as today's.
 */
export function whenWords(iso: string, now: Date, locale: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const seconds = Math.round((at.getTime() - now.getTime()) / 1000);
  const age = Math.abs(seconds);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (age < 45) return rtf.format(0, "second");
  if (age >= 7 * 86_400) return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(at);
  for (const [unit, size] of STEPS) {
    if (age >= size) return rtf.format(Math.trunc(seconds / size), unit);
  }
  return rtf.format(Math.trunc(seconds / 60) || -1, "minute");
}

export interface AudienceMember {
  userId: string;
  name: string;
  kind: PersonKind;
  detail: string;
  copied: boolean;
}

export interface AudienceInput {
  members: readonly AudienceMember[];
  involvesMinor: boolean;
  oversight: boolean;
  postBlocked: string | null;
}

export interface Audience {
  people: readonly (AudienceMember & { isMe: boolean })[];
  /** Adults added automatically because an athlete under 18 is in the thread. */
  copied: readonly AudienceMember[];
  /** Everyone besides the reader: the people "who else sees this thread". */
  others: readonly AudienceMember[];
  /** Show the plain "who sees this" block: a thread with a minor, or one read through oversight. */
  show: boolean;
}

/**
 * Who sees a thread, exactly as the server returned its members. The reader is marked when they
 * are a member; an oversight reader is not one, so they see everyone as "others".
 */
export function threadAudience(t: AudienceInput, myUserId: string | undefined): Audience {
  const people = t.members.map((m) => ({ ...m, isMe: m.userId === myUserId }));
  return {
    people,
    copied: t.members.filter((m) => m.copied),
    others: t.members.filter((m) => m.userId !== myUserId),
    show: t.involvesMinor || t.oversight,
  };
}

/**
 * The user ids to send as mentions: those a chip named in the editor, plus any "@Name" typed in
 * full, kept to the thread's members (the server accepts nobody else), never the sender, at most
 * twenty, each once.
 */
export function mentionTargets(
  chipIds: readonly string[],
  body: string,
  members: readonly { userId: string; name: string }[],
  myUserId: string | undefined,
): string[] {
  const mine = members.filter((m) => m.userId !== myUserId);
  const allowed = new Set(mine.map((m) => m.userId));
  const out = new Set<string>(chipIds.filter((id) => allowed.has(id)));
  // The sender takes part in the matching (`@Sam Lee` never falls back to `@Sam`), then is dropped.
  for (const id of collectMentions(body, members, myUserId)) if (allowed.has(id)) out.add(id);
  return [...out].slice(0, 20);
}

export type PhonePane = "list" | "thread";

/**
 * On a phone the list and the thread take turns: the list until a thread is chosen. On a wide
 * screen both show, and the first thread opens when none is chosen.
 */
export function phonePane(isPhone: boolean, chosen: string | null): PhonePane {
  return isPhone && !chosen ? "list" : "thread";
}

/** The thread to show: the chosen one, else (wide screens only) the first in the list. */
export function selectedThread(
  isPhone: boolean,
  chosen: string | null,
  firstId: string | null,
): string | null {
  return chosen ?? (isPhone ? null : firstId);
}

/** Whether Send is available: something to send, nothing still uploading, nothing in flight. */
export function canSend(input: {
  isEmpty: boolean;
  files: number;
  uploading: boolean;
  sending: boolean;
}): boolean {
  return !input.sending && !input.uploading && (!input.isEmpty || input.files > 0);
}

/** Unread, in words ("3 unread"); the key picks the sentence, this only guards the number. */
export function unreadCount(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
