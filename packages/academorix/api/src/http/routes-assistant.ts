/**
 * Assistant — services/insights/assistant (capabilities, saved prompts) and services/platform/ai (the engine's
 * settings); docs/adr/0007-ai-engine.md. The chat stream is `assistant-chat.ts` (Realtime).
 * Safeguarding / medical kinds are refused server-side too.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const ASSISTANT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  assistantRun: {
    service: "assistant",
    endpoint: "POST /assistant/run",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.assistantRun({
          idempotencyKey: i.idempotencyKey,
          capability: i.capability,
          locale: i.locale,
          ...(i.subjectId !== undefined ? { subjectId: i.subjectId } : {}),
          ...(i.text !== undefined ? { text: i.text } : {}),
          ...(i.targetLocale !== undefined ? { targetLocale: i.targetLocale } : {}),
          ...(i.enrollmentId !== undefined ? { enrollmentId: i.enrollmentId } : {}),
          ...(i.subjectKind !== undefined ? { subjectKind: i.subjectKind } : {}),
        }),
      ),
  },
  assistantAvailability: {
    service: "assistant",
    endpoint: "GET /assistant/availability",
    impl: (c) => () => wire(c.enc.assistant.assistantAvailability()),
  },
  aiSettings: {
    service: "ai",
    endpoint: "GET /ai/settings",
    impl: (c) => () => wire(c.enc.ai.aiSettings()),
  },
  updateAiSettings: {
    service: "ai",
    endpoint: "PUT /ai/settings",
    impl: (c) => (i) => wire(c.enc.ai.updateAiSettings(i)),
  },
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
