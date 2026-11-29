import { roleMayHave } from "@academorix/iam";
import { warn } from "encore.dev/log";
import { iam, identity, notifications, studio } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";

/*
 * Who can be mentioned, and the in-app notice a mention sends.
 *
 * Mentionable = active members of the caller's academy who hold `console.workspace` (the people
 * who can read a record's Activity) — on a board also the coaches who can read that board.
 * Names come from identity; nothing else is returned.
 *
 * A mention notice names the author and the record's display id, never the comment body or a
 * child's name (the body may hold either). Best effort: a failed notice is logged (ids only)
 * and never undoes the comment.
 */

export interface MentionablePerson {
  userId: string;
  name: string;
}

/**
 * The people who can read a thread: `console.workspace` holders; on a board (X.76) studio decides
 * for everyone (`studioRecordReaders`), root holders included, matching `readerOf` in api.ts.
 */
export async function mentionablePeople(type?: string, id?: string): Promise<MentionablePerson[]> {
  const { holders } = await iam.permissionHolders({ permission: "console.workspace" });
  let userIds = new Set(holders.map((h) => h.userId));
  if (type === "board" && id) {
    // Studio users hold `studio.use` on their team nodes, and the head coach is not a console
    // role, so permissionHolders (console roles) would miss them. Take every role holder in the
    // academy whose role may use Studio (each with their most senior role); studio then keeps
    // only those who can read this board.
    const root = tenantCaller().grantedPaths[0]?.split(".")[0];
    const staff = root ? (await iam.pathHolders({ scopePath: root })).holders : [];
    const coaches = staff.filter((h) => roleMayHave(h.role, "studio.use")).map((h) => h.userId);
    const candidates = [...new Set([...userIds, ...coaches])];
    const { userIds: readers } = await studio.studioRecordReaders({
      type,
      id,
      userIds: candidates,
    });
    userIds = new Set(readers);
  }
  if (!userIds.size) return [];
  const { contacts } = await identity.contacts({ userIds: [...userIds] });
  return contacts
    .map((c) => ({ userId: c.userId, name: c.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const COPY = {
  en: (who: string, ref: string) => ({
    title: `${who} mentioned you`,
    body: `In the activity of ${ref}. Open it to reply.`,
  }),
  ar: (who: string, ref: string) => ({
    title: `أشار إليك ${who}`,
    body: `في نشاط ${ref}. افتحه للرد.`,
  }),
  ru: (who: string, ref: string) => ({
    title: `${who} упомянул(а) вас`,
    body: `В активности записи ${ref}. Откройте, чтобы ответить.`,
  }),
} as const;

export function mentionNotice(locale: string | null, author: string, ref: string) {
  const lang = locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en";
  return COPY[lang](author, ref);
}

export async function notifyMentions(input: {
  commentId: string;
  entityType: string;
  entityId: string;
  displayId: string;
  authorName: string;
  recipients: string[];
}): Promise<void> {
  if (!input.recipients.length) return;
  try {
    const { contacts } = await identity.contacts({ userIds: input.recipients });
    await notifications.emitIntents({
      intents: contacts.map((c) => {
        const n = mentionNotice(c.locale, input.authorName, input.displayId);
        return {
          category: "messages",
          kind: "activity_mention",
          dedupeKey: `activity:${input.commentId}:${c.userId}`,
          recipientUserId: c.userId,
          athleteId: null,
          title: n.title,
          body: n.body,
          data: {
            commentId: input.commentId,
            entityType: input.entityType,
            entityId: input.entityId,
          },
        };
      }),
    });
  } catch (e) {
    warn("activity: mention notice not delivered", {
      commentId: input.commentId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
