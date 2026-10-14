import type { SocketOpener } from "@academorix/collaboration";

import type { AssistantLocale } from "../assistant";

/*
 * The console Assistant's chat over `/assistant/chat` (services/insights/assistant, api.streamInOut).
 * One socket per question: send `ask` (the question, the conversation so far, the page's
 * sanitized context), receive `delta` text as the model writes, then `done` or `error`.
 * Nothing is stored server-side — the conversation lives in the client.
 */

export interface AssistantChatAsk {
  question: string;
  history: readonly { role: "user" | "assistant"; text: string }[];
  context: { route: string; kind: string | null; recordId: string | null };
  locale: AssistantLocale;
}

export interface AssistantChatHandlers {
  delta(text: string): void;
  done(info: { id: string; model: string }): void;
  /** `code` is the server's error code ("failed_precondition", "resource_exhausted", …). */
  error(info: { code: string; message: string }): void;
}

export interface AssistantChat {
  /** Ask one question; returns a cancel function (closes the socket). */
  ask(q: AssistantChatAsk, h: AssistantChatHandlers): () => void;
}

export function createAssistantChat(open: SocketOpener, path = "/assistant/chat"): AssistantChat {
  return {
    ask(q, h) {
      let settled = false;
      const finish = () => {
        settled = true;
        socket.close();
      };
      const socket = open(path, {
        onOpen: () => undefined,
        onMessage: (data) => {
          if (settled || typeof data !== "object" || data === null) return;
          const f = data as Record<string, unknown>;
          if (f.t === "delta" && typeof f.text === "string") h.delta(f.text);
          else if (f.t === "done") {
            finish();
            h.done({ id: String(f.id ?? ""), model: String(f.model ?? "") });
          } else if (f.t === "error") {
            finish();
            h.error({ code: String(f.code ?? "unknown"), message: String(f.message ?? "") });
          }
        },
        onClose: ({ final }) => {
          if (settled) return;
          settled = true;
          h.error({ code: final ? "unauthenticated" : "unavailable", message: "" });
        },
      });
      socket.send({
        t: "ask",
        question: q.question,
        history: q.history,
        context: q.context,
        locale: q.locale,
      });
      return () => {
        if (!settled) finish();
      };
    },
  };
}
