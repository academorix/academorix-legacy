import { ASSISTANT_MAX_PROMPT } from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { ai } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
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
 * here) and receives the engine's frames: `delta` text as it is written, then `done` (the
 * metered call id + model) or `error` (a stable code + message).
 *
 * The page's record (athlete / session / thread) is added through the same allow-listed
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
    throw coded.invalidArgument(
      "assistant_ask_question_under",
      `Ask a question under ${ASSISTANT_MAX_PROMPT} characters`,
    );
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
  { expose: true, auth: true, path: "/assistant/chat" },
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
            throw coded.invalidArgument(
              "assistant_locale_must_be_en_ar_or_ru",
              "locale must be en, ar or ru",
            );
          const ask = transcript(f);
          const ctx = await guard(() =>
            chatContext(f.context?.kind?.trim() || null, f.context?.recordId?.trim() || null),
          );
          const up = await ai.stream();
          await up.send({
            t: "generate",
            capability: "assistant.chat",
            system: systemPrompt(locale),
            prompt: chatPrompt(ask, ctx),
            maxOutputTokens: 1200,
            contextRecords: ctx?.records ?? 0,
          });
          for await (const out of up) {
            await send({
              t: out.t,
              ...(out.text !== undefined ? { text: out.text } : {}),
              ...(out.id !== undefined ? { id: out.id } : {}),
              ...(out.model !== undefined ? { model: out.model } : {}),
              ...(out.code !== undefined ? { code: out.code } : {}),
              ...(out.message !== undefined ? { message: out.message } : {}),
            });
            if (out.t !== "delta") break;
          }
          await up.close();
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
