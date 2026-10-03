/**
 * Assistant (interest capture, waitlist, saved requests) — services/assistant (OPS, 2026-10-03).
 *
 * There is still no model behind the ✨ assistant: these endpoints record who asked (route +
 * record kind + id, the prompt as typed) and the "tell me when it's live" list, tenant-scoped
 * with RLS; reads are the caller's own rows. Safeguarding / medical kinds are refused server-side
 * too. The engine belongs in `os/ai` when it is built (Basalt ADR-0083).
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const ASSISTANT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  assistantInterest: {
    service: "assistant",
    endpoint: "POST /assistant/interest",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.assistantInterest({
          idempotencyKey: i.idempotencyKey,
          context: {
            route: i.context.route,
            ...(i.context.kind !== undefined ? { kind: i.context.kind } : {}),
            ...(i.context.recordId !== undefined ? { recordId: i.context.recordId } : {}),
          },
          ...(i.prompt !== undefined ? { prompt: i.prompt } : {}),
          ...(i.assistant !== undefined ? { assistant: i.assistant } : {}),
          notify: i.notify,
        }),
      ),
  },
  assistantWaitlist: {
    service: "assistant",
    endpoint: "GET /assistant/waitlist",
    impl: (c) => () => wire(c.enc.assistant.assistantWaitlist()),
  },
  assistantRequests: {
    service: "assistant",
    endpoint: "GET /assistant/requests",
    impl: (c) => async (q) =>
      wire(
        (await c.enc.assistant.assistantRequests(q?.limit !== undefined ? { limit: q.limit } : {}))
          .requests,
      ),
  },
};
