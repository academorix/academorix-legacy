import type { Iso, User } from "@academorix/domain";

import {
  ASSISTANT_DENIED_KINDS,
  type AssistantApi,
  type AssistantInterest,
  type AssistantInterestInput,
} from "../assistant";
import { ApiError } from "../errors";

/*
 * The assistant's interest log (fixture). In-memory like the rest of the world: every
 * request is kept per user, and the launch list is a set of user ids.
 */

export interface AssistantModuleContext {
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
}

export interface AssistantRequestRecord extends AssistantInterest {
  userId: string;
  route: string;
  kind: string | null;
  recordId: string | null;
  prompt: string;
}

const MAX_PROMPT = 2000;
const denied = new Set<string>(ASSISTANT_DENIED_KINDS);

export function assistantModule(ctx: AssistantModuleContext) {
  const requests: AssistantRequestRecord[] = [];
  const waitlist = new Set<string>();

  const methods: AssistantApi = {
    assistantInterest: (input: AssistantInterestInput) => {
      const u = ctx.currentUser();
      return ctx.idempotent("assistantInterest", input.idempotencyKey, () => {
        const kind = input.context.kind?.trim() || null;
        if (kind && denied.has(kind))
          throw new ApiError(
            "invalid_argument",
            "The assistant never receives safeguarding or medical records",
          );
        const route = input.context.route?.trim();
        if (!route?.startsWith("/")) throw new ApiError("invalid_argument", "route is required");
        const prompt = (input.prompt ?? "").trim();
        if (prompt.length > MAX_PROMPT)
          throw new ApiError("invalid_argument", `Keep the request under ${MAX_PROMPT} characters`);
        if (input.notify) waitlist.add(u.id);
        const record: AssistantRequestRecord = {
          id: `air_${requests.length + 1}`,
          savedAt: ctx.now().toISOString() as Iso,
          notifying: waitlist.has(u.id),
          userId: u.id,
          route,
          kind,
          recordId: input.context.recordId ?? null,
          prompt,
        };
        requests.push(record);
        return { id: record.id, savedAt: record.savedAt, notifying: record.notifying };
      });
    },
    assistantWaitlist: () => ctx.run(() => ({ notifying: waitlist.has(ctx.currentUser().id) })),
  };

  return { methods, requests };
}
