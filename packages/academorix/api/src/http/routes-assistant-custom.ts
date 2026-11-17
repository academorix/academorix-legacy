import type { HttpRoutes } from "./routes";

/*
 * The hand-written half of the assistant route table. `routes-assistant.ts` is generated (from
 * tools/scripts/data/contract-parts/assistant.json); these stay by hand: `assistantInterest` and
 * `saveGuide` copy nested objects before the call, and the other entries serve methods of other
 * contract parts (the AI credits and the operator app's AI views), which have no table of their
 * own. Spread into `HTTP_ROUTES` (routes.ts) beside `ASSISTANT_ROUTES`.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const ASSISTANT_CUSTOM_ROUTES: HttpRoutes = {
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
  saveGuide: {
    service: "assistant",
    endpoint: "POST /assistant/guides",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.saveGuide({
          idempotencyKey: i.idempotencyKey,
          app: i.app,
          guide: {
            title: i.guide.title,
            steps: i.guide.steps.map((s) => ({ ...s })),
          },
        }),
      ),
  },
  myAiCredits: {
    service: "ai",
    endpoint: "GET /ai/credits/me",
    impl: (c) => () => wire(c.enc.ai.myAiCredits()),
  },
  academyAiCredits: {
    service: "ai",
    endpoint: "GET /ai/credits/academy",
    impl: (c) => () => wire(c.enc.ai.academyAiCredits()),
  },
  aiAllowances: {
    service: "ai",
    endpoint: "GET /ai/allowances",
    impl: (c) => () => wire(c.enc.ai.aiAllowances()),
  },
  setMemberAiCap: {
    service: "ai",
    endpoint: "PUT /ai/credits/member-caps/:userId",
    impl: (c) => (i) =>
      wire(c.enc.ai.setMemberAiCap(i.userId, { idempotencyKey: i.idempotencyKey, cap: i.cap })),
  },
  // The operator app's AI views are served by support (a tenant service answers an operator
  // not_found outside a support session); the owning services re-check the operator.
  aiOperatorSpend: {
    service: "support",
    endpoint: "GET /support/operator/ai/spend",
    impl: (c) => (q) =>
      wire(c.enc.support.operatorAiSpend(q?.months !== undefined ? { months: q.months } : {})),
  },
  assistantOperatorFeedback: {
    service: "support",
    endpoint: "GET /support/operator/ai/feedback",
    impl: (c) => (q) =>
      wire(c.enc.support.operatorAiFeedback(q?.days !== undefined ? { days: q.days } : {})),
  },
  operatorTicketAiTriage: {
    service: "support",
    endpoint: "POST /support/operator/tickets/:id/ai-triage",
    impl: (c) => (i) => wire(c.enc.support.operatorTicketAiTriage(i.id)),
  },
  operatorAcademyAiHealth: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/ai-health",
    impl: (c) => (i) => wire(c.enc.support.operatorAcademyAiHealth(i.id)),
  },
};
