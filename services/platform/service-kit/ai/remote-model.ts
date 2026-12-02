import type { LanguageModel } from "ai";

/*
 * The remote model adapter (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.2). A product service
 * runs its tool loop with the AI SDK (`streamText` + tools) AS THE CALLER, but the model step
 * itself must go through the engine (`ai.step`, services/platform/ai/src/modules/ai/actions/step.action.ts), which owns the
 * provider key, the switches, redaction, the question's budget and metering. This adapter is the
 * `LanguageModelV4` the loop is given: each `doStream` opens one `ai.step` stream, sends the call
 * options as JSON and turns the engine's `part` frames back into stream parts. A failure (an
 * `error` frame, a dropped stream) becomes one `error` part carrying a `RemoteStepError` with the
 * engine's stable code, so the loop ends cleanly and the product answers that code.
 *
 * Pure apart from `open` (the product passes `() => ai.step()`), so `services/platform/service-kit` imports no
 * service client and the adapter is unit-tested with a fake socket.
 */

type V4 = Extract<LanguageModel, { specificationVersion: "v4" }>;
type CallOptions = Parameters<V4["doStream"]>[0];
type StreamPart =
  Awaited<ReturnType<V4["doStream"]>>["stream"] extends ReadableStream<infer P> ? P : never;

/** The frames `ai.step` takes and gives (mirrors step.ts; structural, no cross-service import). */
export interface RemoteStepRequest {
  t: string;
  capability: string;
  turnId: string;
  step: number;
  call: string;
  contextRecords?: number;
  tier?: string;
  cachedContext?: string | null;
  mode?: string;
  conversationId?: string | null;
  /** The question's attachments: file ids only (the engine signs and adds them itself). */
  attachments?: string[];
  /** The channel the question serves (ACA-2751); absent = in the app. */
  channel?: string;
  /** The Assistant's quality mode (ACA-1515): a mode word, never a model. */
  qualityMode?: string | null;
}
export interface RemoteStepFrame {
  t: string;
  part?: string;
  id?: string;
  model?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    serverToolUses: number;
  };
  /** done: the credits the step was charged (ADR 0038). */
  credits?: number;
  code?: string;
  message?: string;
}

export interface RemoteStepSocket extends AsyncIterable<RemoteStepFrame> {
  send(f: RemoteStepRequest): Promise<void>;
  close(): Promise<void> | void;
}

/**
 * A socket over a buffered step call (`ai.stepOnce`, tests only): the request goes out on
 * `send`, and iterating yields the frames the call answered. Used where `encore test` can't
 * open the authenticated `ai.step` stream; the frames and the engine path are the same.
 */
export function bufferedStepSocket(
  run: (req: RemoteStepRequest) => Promise<{ frames: RemoteStepFrame[] }>,
): RemoteStepSocket {
  let answer: Promise<{ frames: RemoteStepFrame[] }> | null = null;
  return {
    async send(req) {
      if (answer) throw new Error("one step frame per socket");
      answer = run(req);
      // Raised on iteration, like a dropped stream; never an unhandled rejection meanwhile.
      answer.catch(() => undefined);
    },
    close() {},
    async *[Symbol.asyncIterator]() {
      if (!answer) return;
      yield* (await answer).frames;
    },
  };
}

/** The engine refused or failed a step: its stable code and message, shown as-is. */
export class RemoteStepError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RemoteStepError";
  }
}

/** What the product learns about each finished step (for its own records; counts only). */
export interface RemoteStepDone {
  step: number;
  /** The engine's ai_usage id (`aic_…`). */
  id: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface RemoteModelOptions {
  open: () => Promise<RemoteStepSocket>;
  capability: string;
  /** The question's id (a UUID); the engine's budget is keyed by it. */
  turnId: string;
  /** Steps this question already used (a resumed turn continues the count). */
  stepsUsed?: number;
  /** Records the product's tools read so far, audited by the engine as a count. */
  contextRecords?: () => number;
  /** "small" asks the engine for the small model (used only while routing is on). */
  tier?: "main" | "small";
  /** Reference text for the engine's cached system block (the public help corpus). */
  cachedContext?: string | null;
  /** "web": the engine's no-record mode (item 11); the product sends only instructions + question. */
  mode?: "records" | "web";
  /** The product's conversation (a UUID), stored on each step's usage row (ADR 0038). */
  conversationId?: string | null;
  /**
   * The question's attachments (ACA-1513): file ids sent with every step of the question; the
   * engine checks each again and adds it to the question as a short-lived signed link.
   */
  attachments?: readonly string[];
  /**
   * The channel the question serves (ACA-2751): "whatsapp", "telegram", "email", "apple" or
   * "brief", sent with every step so the engine meters it there (the credits are the in-app ones).
   * Absent or "in_app" = in the app.
   */
  channel?: string;
  /**
   * The question's quality mode (ACA-1515): "fast", "balanced" or "smart", sent with every step.
   * The engine checks it against the academy's lock on each step; absent = the academy's default.
   */
  qualityMode?: string | null;
  onStepDone?: (d: RemoteStepDone) => void;
}

/** Only what the engine's allow-list reads; abort signals and headers never cross. */
export function serialiseCall(o: CallOptions): string {
  return JSON.stringify({
    prompt: o.prompt,
    tools: (o.tools ?? [])
      .filter((t) => t.type === "function")
      .map((t) => ({
        type: "function",
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
    toolChoice: o.toolChoice?.type === "none" ? { type: "none" } : { type: "auto" },
    ...(o.maxOutputTokens !== undefined ? { maxOutputTokens: o.maxOutputTokens } : {}),
  });
}

const failed = (e: unknown): StreamPart => ({
  type: "error",
  error:
    e instanceof RemoteStepError
      ? e
      : new RemoteStepError("unavailable", "Academorix AI didn't answer; try again in a moment"),
});

export type RemoteModel = V4 & { readonly stepsUsed: () => number };

export function remoteModel(o: RemoteModelOptions): RemoteModel {
  let used = o.stepsUsed ?? 0;
  const doStream: V4["doStream"] = async (call) => {
    const step = ++used;
    const parts = new ReadableStream<StreamPart>({
      async start(c) {
        let sock: RemoteStepSocket | null = null;
        const close = async () => {
          try {
            await sock?.close();
          } catch {
            // already closed
          }
        };
        const onAbort = () => void close();
        try {
          if (call.abortSignal?.aborted) throw new RemoteStepError("aborted", "Stopped");
          sock = await o.open();
          call.abortSignal?.addEventListener("abort", onAbort, { once: true });
          await sock.send({
            t: "step",
            capability: o.capability,
            turnId: o.turnId,
            step,
            call: serialiseCall(call),
            contextRecords: o.contextRecords?.() ?? 0,
            ...(o.tier && o.tier !== "main" ? { tier: o.tier } : {}),
            ...(o.cachedContext ? { cachedContext: o.cachedContext } : {}),
            ...(o.mode === "web" ? { mode: "web" } : {}),
            ...(o.conversationId ? { conversationId: o.conversationId } : {}),
            ...(o.attachments?.length ? { attachments: [...o.attachments] } : {}),
            ...(o.channel && o.channel !== "in_app" ? { channel: o.channel } : {}),
            ...(o.qualityMode ? { qualityMode: o.qualityMode } : {}),
          });
          let ended = false;
          for await (const f of sock) {
            if (f.t === "part" && typeof f.part === "string") {
              c.enqueue(JSON.parse(f.part) as StreamPart);
              continue;
            }
            if (f.t === "done") {
              o.onStepDone?.({
                step,
                id: f.id ?? "",
                model: f.model ?? "",
                inputTokens: f.usage?.inputTokens ?? 0,
                outputTokens: f.usage?.outputTokens ?? 0,
              });
              ended = true;
              break;
            }
            if (f.t === "error") {
              c.enqueue(failed(new RemoteStepError(f.code ?? "internal", f.message ?? "")));
              ended = true;
              break;
            }
          }
          if (!ended)
            c.enqueue(
              failed(
                call.abortSignal?.aborted
                  ? new RemoteStepError("aborted", "Stopped")
                  : new RemoteStepError("unavailable", "Academorix AI didn't answer"),
              ),
            );
        } catch (e) {
          c.enqueue(
            failed(call.abortSignal?.aborted ? new RemoteStepError("aborted", "Stopped") : e),
          );
        } finally {
          call.abortSignal?.removeEventListener("abort", onAbort);
          await close();
          c.close();
        }
      },
    });
    return { stream: parts };
  };
  return {
    specificationVersion: "v4",
    provider: "academorix-ai",
    modelId: "remote",
    supportedUrls: {},
    doStream,
    async doGenerate() {
      throw new RemoteStepError("unimplemented", "the remote model only streams");
    },
    stepsUsed: () => used,
  };
}
