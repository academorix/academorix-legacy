/*
 * A Bedrock-shaped fake for tests: a `fetch` that answers the Amazon Bedrock Converse API
 * (`POST /model/{id}/converse` as JSON, `/converse-stream` as AWS event-stream frames) the way
 * `bedrock-runtime` does, so the REAL `@ai-sdk/amazon-bedrock` model runs on top of it: its request
 * mapping (system, messages, tool schemas, tool results, maxTokens), its bearer-token auth, its
 * event-stream decoder and its mapping of Converse `toolUse` blocks back to AI SDK tool calls.
 * Z.ai GLM-5 on Converse answers in that same shape (client-side tool calling via `toolUse`), so a
 * test through this fake proves GLM's tool calls reach the agent loop. Nothing leaves the process.
 *
 * Every request is handed to `next` parsed: the URL's Region and model id, whether it streams,
 * whether it carried a bearer token (never the token itself) and the Converse JSON body, exactly
 * what Bedrock would have read. Used only under `encore test` and in pure tests.
 */

export interface ConverseScript {
  text?: string;
  toolCalls?: { name: string; input: unknown }[];
  /** Converse stop reason; default "tool_use" with tool calls, else "end_turn". */
  stopReason?: "end_turn" | "tool_use" | "max_tokens" | "content_filtered" | "guardrail_intervened";
  /** Answer with this HTTP status and a Bedrock error body instead. */
  fail?: number;
}

export interface ConverseBody {
  system?: { text?: string }[];
  messages?: { role: string; content: Record<string, unknown>[] }[];
  inferenceConfig?: { maxTokens?: number };
  toolConfig?: { tools?: { toolSpec?: { name: string; inputSchema?: unknown } }[] };
  [k: string]: unknown;
}

export interface ConverseSeen {
  region: string;
  modelId: string;
  stream: boolean;
  /** The request carried `Authorization: Bearer …` (the Bedrock API key path). */
  bearer: boolean;
  body: ConverseBody;
}

export const FAKE_BEDROCK_PREFIX = "[bedrock test model] ";

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The text of the last user message (text blocks only). */
export function lastUserText(body: ConverseBody): string {
  const user = [...(body.messages ?? [])].reverse().find((m) => m.role === "user");
  return (user?.content ?? [])
    .map((c) => (typeof c.text === "string" ? c.text : ""))
    .filter(Boolean)
    .join(" ");
}

/** The default answer: `[bedrock test model] <the last user text>`, no tool call. */
export const echoConverse = (seen: ConverseSeen): ConverseScript => ({
  text: `${FAKE_BEDROCK_PREFIX}${lastUserText(seen.body)}`,
});

// --- AWS event-stream encoding (application/vnd.amazon.eventstream) ---------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** One event-stream message: string headers, a JSON payload, both CRCs. */
export function eventFrame(eventType: string, payload: unknown): Uint8Array {
  const enc = new TextEncoder();
  const headers: [string, string][] = [
    [":event-type", eventType],
    [":content-type", "application/json"],
    [":message-type", "event"],
  ];
  const headerBytes = headers.flatMap(([k, v]) => {
    const name = enc.encode(k);
    const value = enc.encode(v);
    return [name.length, ...name, 7, (value.length >> 8) & 0xff, value.length & 0xff, ...value];
  });
  const body = enc.encode(JSON.stringify(payload));
  const total = 12 + headerBytes.length + body.length + 4;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, total);
  view.setUint32(4, headerBytes.length);
  view.setUint32(8, crc32(out.subarray(0, 8)));
  out.set(headerBytes, 12);
  out.set(body, 12 + headerBytes.length);
  view.setUint32(total - 4, crc32(out.subarray(0, total - 4)));
  return out;
}

// --- the fake ----------------------------------------------------------------------------------

const ERROR_TYPE: Record<number, string> = {
  400: "ValidationException",
  403: "AccessDeniedException",
  404: "ResourceNotFoundException",
  429: "ThrottlingException",
  500: "InternalServerException",
  503: "ServiceUnavailableException",
};

function usageOf(body: ConverseBody, s: ConverseScript) {
  const inputTokens = words(JSON.stringify([body.system ?? [], body.messages ?? []]));
  const outputTokens =
    words(s.text ?? "") +
    (s.toolCalls ?? []).reduce((n, c) => n + JSON.stringify(c.input ?? {}).length, 0);
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
}

const stopOf = (s: ConverseScript) =>
  s.stopReason ?? (s.toolCalls?.length ? "tool_use" : "end_turn");

function converseJson(body: ConverseBody, s: ConverseScript, n: number) {
  return {
    output: {
      message: {
        role: "assistant",
        content: [
          ...(s.text ? [{ text: s.text }] : []),
          ...(s.toolCalls ?? []).map((c, i) => ({
            toolUse: { toolUseId: `tooluse_${n}_${i}`, name: c.name, input: c.input ?? {} },
          })),
        ],
      },
    },
    stopReason: stopOf(s),
    usage: usageOf(body, s),
    metrics: { latencyMs: 1 },
  };
}

function converseFrames(body: ConverseBody, s: ConverseScript, n: number): Uint8Array[] {
  const frames: Uint8Array[] = [eventFrame("messageStart", { role: "assistant" })];
  let index = 0;
  if (s.text) {
    frames.push(
      eventFrame("contentBlockDelta", { contentBlockIndex: index, delta: { text: s.text } }),
      eventFrame("contentBlockStop", { contentBlockIndex: index }),
    );
    index++;
  }
  (s.toolCalls ?? []).forEach((c, i) => {
    frames.push(
      eventFrame("contentBlockStart", {
        contentBlockIndex: index,
        start: { toolUse: { toolUseId: `tooluse_${n}_${i}`, name: c.name } },
      }),
      eventFrame("contentBlockDelta", {
        contentBlockIndex: index,
        delta: { toolUse: { input: JSON.stringify(c.input ?? {}) } },
      }),
      eventFrame("contentBlockStop", { contentBlockIndex: index }),
    );
    index++;
  });
  frames.push(
    eventFrame("messageStop", { stopReason: stopOf(s) }),
    eventFrame("metadata", { usage: usageOf(body, s), metrics: { latencyMs: 1 } }),
  );
  return frames;
}

const URL_SHAPE =
  /^https:\/\/bedrock-runtime\.([a-z0-9-]+)\.amazonaws\.com\/model\/([^/]+)\/(converse|converse-stream)$/;

/**
 * A `fetch` for `createAmazonBedrock({ fetch })`. `next` sees each parsed request and returns what
 * the model answers (default: the echo). A URL that is not a Converse call is a test bug: 404.
 */
export function converseFetch(
  next: (seen: ConverseSeen) => ConverseScript = echoConverse,
): typeof fetch {
  let n = 0;
  const f = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;
    const m = URL_SHAPE.exec(url);
    if (!m)
      return new Response(JSON.stringify({ message: "not a Converse call" }), { status: 404 });
    const headers = new Headers(init?.headers);
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as ConverseBody;
    const seen: ConverseSeen = {
      region: m[1]!,
      modelId: decodeURIComponent(m[2]!),
      stream: m[3] === "converse-stream",
      bearer: /^Bearer \S+$/.test(headers.get("authorization") ?? ""),
      body,
    };
    n++;
    const s = next(seen);
    if (s.fail) {
      const type = ERROR_TYPE[s.fail] ?? "InternalServerException";
      return new Response(JSON.stringify({ message: `fake ${type}` }), {
        status: s.fail,
        headers: { "content-type": "application/json", "x-amzn-errortype": type },
      });
    }
    if (!seen.stream)
      return new Response(JSON.stringify(converseJson(body, s, n)), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const frames = converseFrames(body, s, n);
    return new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const fr of frames) c.enqueue(fr);
          c.close();
        },
      }),
      { status: 200, headers: { "content-type": "application/vnd.amazon.eventstream" } },
    );
  };
  return f as typeof fetch;
}
