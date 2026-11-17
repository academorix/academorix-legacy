import type { FileDraft } from "@academorix/domain";

import type Client from "../generated/encore-client";
import type { HttpRoutes } from "./routes";
import { uploadFile } from "./routes-ops";

/*
 * The hand-written half of the messaging route table. `routes-messaging.ts` is generated (from
 * tools/scripts/data/contract-parts/messaging.json); these four routes stay by hand because each
 * uploads the message's attachments first (files service, purpose `message`) and sends the file
 * ids. Spread into `HTTP_ROUTES` (routes.ts) beside `MESSAGING_ROUTES`.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Upload a message's attachments (files service, purpose `message`) and return their ids. */
async function attach(
  enc: Client,
  key: string,
  files: readonly FileDraft[] | undefined,
): Promise<string[] | undefined> {
  if (!files?.length) return undefined;
  const ids: string[] = [];
  // Sequential: each step's idempotency key is the caller's, suffixed per file.
  for (const [i, f] of files.entries())
    ids.push(await uploadFile(enc, `${key}.f${i}`, "message", f));
  return ids;
}

export const MESSAGING_CUSTOM_ROUTES: HttpRoutes = {
  startThread: {
    service: "messaging",
    endpoint: "POST /messages/threads",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.startThread({
          idempotencyKey: i.idempotencyKey,
          subject: i.subject,
          userIds: [...i.userIds],
          athleteId: i.athleteId ?? null,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
          ...(i.mentions?.length ? { mentions: [...i.mentions] } : {}),
        }),
      );
    },
  },
  sendBroadcast: {
    service: "messaging",
    endpoint: "POST /messages/broadcasts",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.sendBroadcast({
          idempotencyKey: i.idempotencyKey,
          subject: i.subject,
          teamId: i.teamId,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
        }),
      );
    },
  },
  startGroup: {
    service: "messaging",
    endpoint: "POST /messages/groups",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.startGroup({
          idempotencyKey: i.idempotencyKey,
          subject: i.subject,
          ...(i.teamId ? { teamId: i.teamId } : {}),
          ...(i.userIds?.length ? { userIds: [...i.userIds] } : {}),
          athleteId: i.athleteId ?? null,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
          ...(i.mentions?.length ? { mentions: [...i.mentions] } : {}),
        }),
      );
    },
  },
  sendMessage: {
    service: "messaging",
    endpoint: "POST /messages/threads/:threadId/messages",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.sendMessage(i.threadId, {
          idempotencyKey: i.idempotencyKey,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
          ...(i.mentions?.length ? { mentions: [...i.mentions] } : {}),
          ...(i.replyToMessageId ? { replyToMessageId: i.replyToMessageId } : {}),
        }),
      );
    },
  },
};
