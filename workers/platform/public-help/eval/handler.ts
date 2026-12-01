/**
 * The retrieval eval Worker's request handler (ADR 0083, S4 addendum A2): a thin door to the
 * Workers AI binding, run only under `wrangler dev` on the machine of whoever runs the eval (the
 * CTO), with that person's own `wrangler login`. Never deployed: eval/wrangler.jsonc has no route
 * and no workers.dev, and nothing in CI deploys it.
 *
 *   GET  /health                          -> 200 "ok"
 *   POST /embed { model, text: string[] } -> { data: number[][] }
 *
 * Only the candidate models in EMBEDDING_MODELS (eval/score.ts) are accepted, at most 100 texts a
 * call, each at most 8,000 characters. The texts are the public corpus and the fixed query set
 * (with a model's task prefixes when the run asks for them); nothing personal.
 *
 * This lives apart from eval/worker.ts because a Worker's main module may export only handlers:
 * workerd refuses to boot a main module that exports a constant such as MAX_TEXTS (ACA-2942).
 */

import { EMBEDDING_MODELS } from "./score.ts";

/** The slice of the Workers AI binding the eval uses. */
export interface AiBinding {
  /**
   * Run one Workers AI model.
   *
   * @param model - the model id, such as `@cf/baai/bge-m3`.
   * @param input - the texts to embed.
   * @returns the model's raw answer (`{ data: number[][] }` for an embedding model).
   */
  run(model: string, input: { text: string[] }): Promise<unknown>;
}

/** The eval Worker's bindings. */
export interface EvalEnv {
  /** The Workers AI binding (remote under `wrangler dev`). */
  AI: AiBinding;
}

/** The most texts one call takes. */
export const MAX_TEXTS = 100;

/** The longest text one call takes, in characters. */
export const MAX_TEXT_CHARS = 8000;

const MODEL_IDS: ReadonlySet<string> = new Set(Object.values(EMBEDDING_MODELS).map((m) => m.id));

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function isVectors(v: unknown, n: number): v is number[][] {
  return (
    Array.isArray(v) &&
    v.length === n &&
    v.every(
      (row) => Array.isArray(row) && row.length > 0 && row.every((x) => typeof x === "number"),
    )
  );
}

/**
 * Answer one request.
 *
 * @param request - the request from the runner.
 * @param env - the bindings.
 * @returns the response.
 */
export async function handleEval(request: Request, env: EvalEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" && pathname === "/health") return new Response("ok");
  if (request.method !== "POST" || pathname !== "/embed") return json({ code: "not_found" }, 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ code: "bad_json" }, 400);
  }
  const { model, text } = (body ?? {}) as { model?: unknown; text?: unknown };
  if (typeof model !== "string" || !MODEL_IDS.has(model)) return json({ code: "bad_model" }, 400);
  if (
    !Array.isArray(text) ||
    !text.length ||
    text.length > MAX_TEXTS ||
    !text.every((t) => typeof t === "string" && t.length > 0 && t.length <= MAX_TEXT_CHARS)
  )
    return json({ code: "bad_text" }, 400);

  let out: unknown;
  try {
    out = await env.AI.run(model, { text: text as string[] });
  } catch (err) {
    return json({ code: "ai_error", message: err instanceof Error ? err.message : "error" }, 502);
  }
  const data = (out as { data?: unknown } | null)?.data;
  if (!isVectors(data, text.length)) return json({ code: "bad_ai_output" }, 502);
  return json({ data });
}
