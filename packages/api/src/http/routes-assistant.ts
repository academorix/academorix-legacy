/**
 * Assistant service routes — AI feature interest, waitlist.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

export const ASSISTANT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  assistantInterest: {
    service: "assistant",
    endpoint: "POST /assistant/interest",
    impl: (c) => async (input) => {
      throw new Error("Assistant interest endpoint not yet implemented");
    },
  },

  assistantRequests: {
    service: "assistant",
    endpoint: "GET /assistant/requests",
    impl: (c) => async () => {
      throw new Error("Assistant requests endpoint not yet implemented");
    },
  },

  assistantWaitlist: {
    service: "assistant",
    endpoint: "GET /assistant/waitlist",
    impl: (c) => async () => {
      throw new Error("Assistant waitlist endpoint not yet implemented");
    },
  },
};
