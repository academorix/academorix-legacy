import type { MessageView, ThreadDetail } from "@academorix/api";

/*
 * The decisions behind the console's per-message and per-thread actions (row 2.70, ACA-449):
 * reply with a quote, react, edit inside the window, pin and archive. Pure, so the console tests
 * cover them; `message-actions.tsx` and `messages-view.tsx` only draw what these answer. What a
 * person may do (`canEdit`, `postBlocked`, oversight) is the server's answer, never recomputed.
 */

/** One click each from the message menu; the server accepts any single emoji (three per member). */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "👏"] as const;

type Reactions = MessageView["reactions"];

/** What the next send does instead of a plain message: answer a message, or rewrite one. */
export type ComposerModeValue =
  | { kind: "reply"; m: MessageView }
  | { kind: "edit"; m: MessageView };

/** Members act on messages; an oversight read and a thread they can't post in only read. */
export function canActOn(t: Pick<ThreadDetail, "oversight" | "postBlocked">): boolean {
  return !t.oversight && t.postBlocked === null;
}

export type MenuItem =
  | { id: "reply" }
  | { id: "edit" }
  | { id: `react:${string}`; emoji: string; mine: boolean };

/**
 * The "More" menu of one message, in order: reply, edit (only when the server says `canEdit`:
 * the sender, inside the academy's edit window), then the quick reactions, each marked when it
 * is already the caller's own.
 */
export function messageMenuItems(m: Pick<MessageView, "canEdit" | "reactions">): MenuItem[] {
  const mine = new Set(m.reactions.filter((r) => r.mine).map((r) => r.emoji));
  return [
    { id: "reply" },
    ...(m.canEdit ? [{ id: "edit" as const }] : []),
    ...QUICK_REACTIONS.map((emoji) => ({
      id: `react:${emoji}` as const,
      emoji,
      mine: mine.has(emoji),
    })),
  ];
}

export type MenuAction = { kind: "reply" } | { kind: "edit" } | { kind: "react"; emoji: string };

/** The action a menu key stands for; an unknown key does nothing. */
export function menuAction(key: string): MenuAction | null {
  if (key === "reply") return { kind: "reply" };
  if (key === "edit") return { kind: "edit" };
  if (key.startsWith("react:") && key.length > 6) return { kind: "react", emoji: key.slice(6) };
  return null;
}

/** An emoji from the menu toggles the caller's own reaction of it: on when not theirs yet. */
export function reactionToggle(
  reactions: Reactions,
  emoji: string,
): { emoji: string; on: boolean } {
  return { emoji, on: !reactions.some((r) => r.emoji === emoji && r.mine) };
}

/** The reaction chips under a message: only emoji someone still reacts with. */
export function shownReactions(reactions: Reactions): Reactions {
  return reactions.filter((r) => r.count > 0);
}

/**
 * What Send does. In edit mode: an edit of the caller's own message (the server keeps the
 * original). Otherwise a new message, answering the quoted message when a reply is open.
 */
export function composerRequest<A>(
  mode: ComposerModeValue | null,
  draft: {
    threadId: ThreadDetail["id"];
    body: string;
    attachments: readonly A[];
    mentions?: readonly MessageView["sender"]["userId"][];
  },
):
  | { kind: "edit"; input: { messageId: MessageView["id"]; body: string } }
  | {
      kind: "send";
      input: {
        threadId: ThreadDetail["id"];
        body: string;
        attachments: readonly A[];
        mentions?: readonly MessageView["sender"]["userId"][];
        replyToMessageId?: MessageView["id"];
      };
    } {
  if (mode?.kind === "edit")
    return { kind: "edit", input: { messageId: mode.m.id, body: draft.body } };
  return {
    kind: "send",
    input: {
      threadId: draft.threadId,
      body: draft.body,
      attachments: draft.attachments,
      ...(draft.mentions ? { mentions: draft.mentions } : {}),
      ...(mode?.kind === "reply" ? { replyToMessageId: mode.m.id } : {}),
    },
  };
}

/** An edit is saved only with a changed, non-empty body, and not twice at once. */
export function canSaveEdit(
  mode: { kind: "edit"; m: Pick<MessageView, "body"> },
  draft: { body: string; isEmpty: boolean; pending: boolean },
): boolean {
  return !draft.isEmpty && !draft.pending && draft.body !== mode.m.body;
}

/** Opening a reply while editing drops the edit: the composer held the old message's text. */
export function replyClearsComposer(mode: ComposerModeValue | null): boolean {
  return mode?.kind === "edit";
}

/** Pin and archive flip the caller's own mark on this conversation (nobody else's list changes). */
export function listToggle(
  t: Pick<ThreadDetail, "id" | "pinned" | "archived">,
  which: "pin" | "archive",
): { threadId: ThreadDetail["id"]; on: boolean } {
  return { threadId: t.id, on: which === "pin" ? !t.pinned : !t.archived };
}
