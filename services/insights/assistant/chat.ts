import { ASSISTANT_MAX_PROMPT } from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { ai } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { checkDraft } from "./checks";
import { assertNotMinorAthlete } from "./minors";
import { guard } from "../../lib/errors";
import {
  ASK_TASK,
  ASSISTANT_LOCALES,
  chatContext,
  systemPrompt,
  type AssistantLocale,
} from "./capabilities";

/*
 * `/assistant/chat` — the console Assistant's streaming chat (api.streamInOut: a WebSocket after
 * the handshake; the console's session cookie authenticates it). The client sends one `ask`
 * frame per question (with the conversation so far, kept by the client — nothing is stored
 * here) and receives the answer once it has passed the output checks (checks.ts, as
 * `assistantRun`): one `delta` with the text, then `done` (the metered call id + model), or
 * `error` (a stable code + message; CHAT_HELD when the answer failed the checks twice).
 *
 * The page's record (athlete / session) is added through the same allow-listed
 * builders as the cards; safeguarding and medical kinds are refused.
 */

export interface ChatInFrame {
  t: string;
  question?: string;
  history?: { role: string; text: string }[];
  context?: { route?: string; kind?: string | null; recordId?: string | null };
  locale?: string;
}

interface ChatOutFrame {
  /** delta | done | error */
  t: string;
  text?: string;
  id?: string;
  model?: string;
  code?: string;
  message?: string;
}

const MAX_TURNS = 12;

/** The answer failed the output checks twice: nothing of it is shown. */
export const CHAT_HELD =
  "Academorix AI couldn't answer that safely. Try asking another way, or look it up in the app";

/** One generation from the engine: the full text, then its `done` frame, or an `error` frame. */
export type ChatAttempt = { text: string; done: ChatOutFrame } | { error: ChatOutFrame };

/**
 * The chat's answer through the same output checks as `assistantRun` (checks.ts, docs/AI.md
 * §2.6): special-category terms the model introduced, rating phrases, the wrong language. The
 * engine's text is held until it is complete and checked, then sent as one `delta` + `done`;
 * an answer that fails is regenerated once, then refused with CHAT_HELD (nothing of it shown).
 * Pure apart from `attempt`, so it is tested without a provider.
 */
export async function checkedAnswer(
  attempt: () => Promise<ChatAttempt>,
  sent: string,
  locale: string,
): Promise<ChatOutFrame[]> {
  for (let n = 1; n <= 2; n++) {
    const a = await attempt();
    if ("error" in a) return [a.error];
    if (checkDraft(a.text, sent, locale, n).pass) return [{ t: "delta", text: a.text }, a.done];
  }
  return [{ t: "error", code: "failed_precondition", message: CHAT_HELD }];
}

/** The chat prompt: the task, the page's allow-listed facts (if any), then the conversation. */
export function chatPrompt(ask: string, ctx: { facts: unknown } | null): string {
  return [
    `Task: ${ASK_TASK}`,
    ...(ctx ? [`Facts about the record on screen (JSON): ${JSON.stringify(ctx.facts)}`] : []),
    ask,
  ].join("\n\n");
}

/** The question with the conversation so far (validated; at most 12 earlier turns). */
export function transcript(f: ChatInFrame): string {
  const question = (f.question ?? "").trim();
  if (!question || question.length > ASSISTANT_MAX_PROMPT)
    throw APIError.invalidArgument(`Ask a question under ${ASSISTANT_MAX_PROMPT} characters`);
  const turns = (f.history ?? [])
    .slice(-MAX_TURNS)
    .filter((h) => (h.role === "user" || h.role === "assistant") && typeof h.text === "string")
    .map(
      (h) =>
        `${h.role === "user" ? "User" : "Assistant"}: ${h.text.slice(0, ASSISTANT_MAX_PROMPT)}`,
    );
  return [
    ...(turns.length ? [`Conversation so far:\n${turns.join("\n")}`] : []),
    `Question: ${question}`,
  ].join("\n\n");
}

export const assistantChat = api.streamInOut<ChatInFrame, ChatOutFrame>(
  { expose: true, auth: true, path: "/assistant/chat", sensitive: true },
  async (stream) => {
    const send = async (f: ChatOutFrame) => {
      try {
        await stream.send(f);
      } catch {
        // the client went away
      }
    };
    try {
      tenantCaller();
      for await (const f of stream) {
        if (f.t !== "ask") continue;
        try {
          const locale = (f.locale ?? "en").slice(0, 2) as AssistantLocale;
          if (!ASSISTANT_LOCALES.includes(locale))
            throw APIError.invalidArgument("locale must be en, ar or ru");
          const ask = transcript(f);
          await assertNotMinorAthlete(); // DPIA C10: no AI for athletes under 18
          const ctx = await guard(() =>
            chatContext(f.context?.kind?.trim() || null, f.context?.recordId?.trim() || null),
          );
          const prompt = chatPrompt(ask, ctx);
          const system = systemPrompt(locale);
          // One engine generation, collected whole so it can be checked before anyone sees it.
          const attempt = async (): Promise<ChatAttempt> => {
            const up = await ai.stream();
            try {
              await up.send({
                t: "generate",
                capability: "assistant.chat",
                system,
                prompt,
                maxOutputTokens: 1200,
                contextRecords: ctx?.records ?? 0,
              });
              let text = "";
              for await (const out of up) {
                if (out.t === "delta") {
                  text += out.text ?? "";
                  continue;
                }
                if (out.t === "done")
                  return {
                    text,
                    done: {
                      t: "done",
                      ...(out.id !== undefined ? { id: out.id } : {}),
                      ...(out.model !== undefined ? { model: out.model } : {}),
                    },
                  };
                return {
                  error: {
                    t: "error",
                    code: out.code ?? "internal",
                    message: out.message ?? "the assistant failed",
                  },
                };
              }
              return {
                error: { t: "error", code: "unavailable", message: "the assistant failed" },
              };
            } finally {
              await up.close();
            }
          };
          for (const frame of await checkedAnswer(attempt, prompt, locale)) await send(frame);
        } catch (e) {
          const err = e instanceof APIError ? e : APIError.internal("the assistant failed");
          await send({ t: "error", code: err.code, message: err.message });
        }
      }
    } catch {
      // dropped connection / no tenant
    }
  },
);
