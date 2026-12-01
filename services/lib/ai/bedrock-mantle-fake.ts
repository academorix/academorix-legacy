/*
 * A Bedrock Mantle-shaped fake for tests: a `fetch` that answers the OpenAI-compatible Chat
 * Completions API on Amazon Bedrock's Mantle endpoint (`POST
 * https://bedrock-mantle.{region}.api.aws/v1/chat/completions`, JSON or server-sent events) the way
 * Mantle does, so the REAL `@ai-sdk/amazon-bedrock/mantle` model runs on top of it: its request
 * mapping (system and user messages, tool schemas, tool results, max_tokens), its bearer-token auth,
 * its SSE decoder and its mapping of `tool_calls` back to AI SDK tool calls. Z.ai GLM-5 on Mantle
 * answers in this shape. Nothing leaves the process.
 *
 * Every request is handed to `next` parsed: the URL's Region, the body's model id, whether it
 * streams, whether it carried a bearer token (never the token itself) and the Chat Completions
 * JSON body, exactly what Mantle would have read. Used only under `encore test` and in pure tests.
 */

export interface MantleScript {
  text?: string;
  toolCalls?: { name: string; input: unknown }[];
  /** Chat Completions finish reason; default "tool_calls" with tool calls, else "stop". */
  stopReason?: "stop" | "tool_calls" | "length" | "content_filter";
  /** Answer with this HTTP status and a Mantle error body instead. */
  fail?: number;
}

export interface MantleBody {
  model?: string;
  max_tokens?: number;
  stream?: boolean;
  messages?: { role: string; content?: unknown; tool_calls?: unknown; tool_call_id?: string }[];
  tools?: { type: string; function?: { name: string; parameters?: unknown } }[];
  [k: string]: unknown;
}

export interface MantleSeen {
  region: string;
  modelId: string;
  stream: boolean;
  /** The request carried `Authorization: Bearer …` (the Bedrock API key path). */
  bearer: boolean;
  body: MantleBody;
}

export const FAKE_BEDROCK_PREFIX = "[bedrock test model] ";

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The text of the last user message (string content or text parts). */
export function lastUserText(body: MantleBody): string {
  const user = [...(body.messages ?? [])].reverse().find((m) => m.role === "user");
  const c = user?.content;
  if (typeof c === "string") return c;
  if (!Array.isArray(c)) return "";
  return c
    .map((p: { type?: string; text?: unknown }) => (typeof p?.text === "string" ? p.text : ""))
    .filter(Boolean)
    .join(" ");
}

/** The default answer: `[bedrock test model] <the last user text>`, no tool call. */
export const echoMantle = (seen: MantleSeen): MantleScript => ({
  text: `${FAKE_BEDROCK_PREFIX}${lastUserText(seen.body)}`,
});

const ERROR_TYPE: Record<number, string> = {
  400: "ValidationException",
  403: "AccessDeniedException",
  404: "ResourceNotFoundException",
  429: "ThrottlingException",
  500: "InternalServerException",
  503: "ServiceUnavailableException",
};

/**
 * The OpenAI-shaped `error.type` Mantle puts in the body beside the exception header, per status
 * (the hand-written contract fixtures in platform/ai/contract-fixtures/bedrock-mantle/). The
 * header carries the AWS exception name; the body type is the generic one, so a reader that wants
 * the exception name must read the header (engine.ts `bedrockExceptionName`).
 */
const ERROR_BODY_TYPE: Record<number, string> = {
  400: "invalid_request_error",
  403: "permission_error",
  404: "not_found_error",
  429: "rate_limit_error",
  500: "internal_error",
  503: "service_unavailable",
};

function usageOf(body: MantleBody, s: MantleScript) {
  const prompt_tokens = words(JSON.stringify(body.messages ?? []));
  const completion_tokens =
    words(s.text ?? "") +
    (s.toolCalls ?? []).reduce((n, c) => n + JSON.stringify(c.input ?? {}).length, 0);
  return { prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens };
}

const finishOf = (s: MantleScript) => s.stopReason ?? (s.toolCalls?.length ? "tool_calls" : "stop");

const toolCallsOf = (s: MantleScript, n: number) =>
  (s.toolCalls ?? []).map((c, i) => ({
    id: `call_${n}_${i}`,
    type: "function" as const,
    function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
  }));

function completionJson(body: MantleBody, s: MantleScript, n: number) {
  const calls = toolCallsOf(s, n);
  return {
    id: `chatcmpl-fake-${n}`,
    object: "chat.completion",
    created: 0,
    model: body.model ?? "",
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: s.text ?? null,
          ...(calls.length ? { tool_calls: calls } : {}),
        },
        finish_reason: finishOf(s),
      },
    ],
    usage: usageOf(body, s),
  };
}

function completionEvents(body: MantleBody, s: MantleScript, n: number): string[] {
  const chunk = (delta: Record<string, unknown>, finish: string | null, usage?: unknown) =>
    JSON.stringify({
      id: `chatcmpl-fake-${n}`,
      object: "chat.completion.chunk",
      created: 0,
      model: body.model ?? "",
      choices: [{ index: 0, delta, finish_reason: finish }],
      ...(usage ? { usage } : {}),
    });
  const events = [chunk({ role: "assistant", content: "" }, null)];
  if (s.text) events.push(chunk({ content: s.text }, null));
  toolCallsOf(s, n).forEach((c, index) =>
    events.push(chunk({ tool_calls: [{ index, ...c }] }, null)),
  );
  events.push(chunk({}, finishOf(s)));
  // With `stream_options.include_usage`, a last chunk carries usage and no choices.
  events.push(
    JSON.stringify({
      id: `chatcmpl-fake-${n}`,
      object: "chat.completion.chunk",
      created: 0,
      model: body.model ?? "",
      choices: [],
      usage: usageOf(body, s),
    }),
  );
  return events;
}

const URL_SHAPE = /^https:\/\/bedrock-mantle\.([a-z0-9-]+)\.api\.aws\/v1\/chat\/completions$/;

/**
 * A `fetch` for `createBedrockMantle({ fetch })`. `next` sees each parsed request and returns what
 * the model answers (default: the echo). A URL that is not a Mantle chat call is a test bug: 404.
 */
export function mantleFetch(next: (seen: MantleSeen) => MantleScript = echoMantle): typeof fetch {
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
      return new Response(JSON.stringify({ error: { message: "not a Mantle chat call" } }), {
        status: 404,
      });
    const headers = new Headers(init?.headers);
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as MantleBody;
    const seen: MantleSeen = {
      region: m[1]!,
      modelId: String(body.model ?? ""),
      stream: body.stream === true,
      bearer: /^Bearer \S+$/.test(headers.get("authorization") ?? ""),
      body,
    };
    n++;
    const s = next(seen);
    if (s.fail) {
      const type = ERROR_TYPE[s.fail] ?? "InternalServerException";
      return new Response(
        JSON.stringify({
          error: { message: `fake ${type}`, type: ERROR_BODY_TYPE[s.fail] ?? "internal_error" },
        }),
        {
          status: s.fail,
          headers: { "content-type": "application/json", "x-amzn-errortype": type },
        },
      );
    }
    if (!seen.stream)
      return new Response(JSON.stringify(completionJson(body, s, n)), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const enc = new TextEncoder();
    const events = completionEvents(body, s, n);
    return new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const e of events) c.enqueue(enc.encode(`data: ${e}\n\n`));
          c.enqueue(enc.encode("data: [DONE]\n\n"));
          c.close();
        },
      }),
      { status: 200, headers: { "content-type": "text/event-stream" } },
    );
  };
  return f as typeof fetch;
}
