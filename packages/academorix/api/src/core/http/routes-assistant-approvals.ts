import type { HttpRoutes } from "./routes";

/*
 * Approving by email link (ACA-2724): served by assistant. The contract types are the wire's own
 * shape, so nothing is converted here.
 */
export const ASSISTANT_APPROVALS_ROUTES: HttpRoutes = {
  approvalLinkView: {
    service: "assistant",
    endpoint: "POST /assistant/approvals/link/view",
    impl: (c) => (input) =>
      c.enc.assistant.approvalLinkView({
        c: input.c,
        s: input.s,
        ...(input.locale ? { locale: input.locale } : {}),
      }),
  },
  approvalLinkPress: {
    service: "assistant",
    endpoint: "POST /assistant/approvals/link/press",
    impl: (c) => (input) =>
      c.enc.assistant.approvalLinkPress({
        c: input.c,
        s: input.s,
        ...(input.locale ? { locale: input.locale } : {}),
      }),
  },
};
