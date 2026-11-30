import type { APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";

import { stableErrorCode } from "./error-code";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
export type QueryValue = string | number | boolean | readonly (string | number | boolean)[];

export interface CallOptions {
  query?: Record<string, QueryValue | undefined>;
  /** JSON body (serialised for you). */
  body?: unknown;
  /** A body sent as-is (to send malformed JSON). */
  rawBody?: string;
  headers?: Record<string, string>;
  /** Writes get a fresh Idempotency-Key unless `false` (or a header is supplied). */
  idempotencyKey?: string | false;
  timeoutMs?: number;
}

export interface ApiResponse {
  method: Method;
  path: string;
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  text: string;
  /** Parsed body, or undefined when it is not JSON. */
  json: unknown;
  /** Encore's coarse error code (`not_found`, `invalid_argument` …) on a failed call. */
  code: string | undefined;
  /**
   * The stable machine code the service named the refusal with (`details.fields[{ field: "code" }]`,
   * services/platform/service-kit/errors.ts), as the console's `HttpApiError.errorCode` reads it; undefined if none.
   */
  errorCode?: string | undefined;
  message: string | undefined;
  /** Correlation id from the response, when the gateway sends one. */
  traceId: string | undefined;
  durationMs: number;
}

const WRITES = new Set<Method>(["POST", "PUT", "PATCH", "DELETE"]);

/** A request context with one fixed identity (a bearer token, or none). */
export class ApiClient {
  constructor(
    readonly ctx: APIRequestContext,
    readonly label: string,
    private readonly bearer: string | null,
  ) {}

  async call(method: Method, path: string, opts: CallOptions = {}): Promise<ApiResponse> {
    const headers: Record<string, string> = { ...opts.headers };
    if (this.bearer) headers.Authorization = `Bearer ${this.bearer}`;
    const hasKey = Object.keys(headers).some((h) => h.toLowerCase() === "idempotency-key");
    if (WRITES.has(method) && opts.idempotencyKey !== false && !hasKey)
      headers["Idempotency-Key"] = opts.idempotencyKey ?? randomUUID();

    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v === undefined) continue;
      for (const x of Array.isArray(v) ? v : [v]) params.append(k, String(x));
    }
    const qs = params.toString();

    const started = Date.now();
    const res = await this.ctx.fetch(qs ? `${path}?${qs}` : path, {
      method,
      headers:
        opts.rawBody === undefined && opts.body === undefined
          ? headers
          : { "content-type": "application/json", ...headers },
      data: opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
      failOnStatusCode: false,
      maxRedirects: 0,
      timeout: opts.timeoutMs ?? 30_000,
    });
    const text = await res.text().catch(() => "");
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    const obj = json && typeof json === "object" ? (json as Record<string, unknown>) : undefined;
    const rh = res.headers();
    // Encore answers failed_precondition with HTTP 400; specs speak the semantic status (412).
    const status = res.status() === 400 && obj?.code === "failed_precondition" ? 412 : res.status();
    return {
      method,
      path,
      status,
      ok: res.ok(),
      headers: rh,
      text,
      json,
      code: typeof obj?.code === "string" ? obj.code : undefined,
      errorCode: res.ok() ? undefined : stableErrorCode(obj),
      message: typeof obj?.message === "string" ? obj.message : undefined,
      traceId: rh["x-request-id"] ?? rh["x-encore-trace-id"] ?? rh["traceparent"],
      durationMs: Date.now() - started,
    };
  }

  get = (path: string, opts?: CallOptions) => this.call("GET", path, opts);
  post = (path: string, body?: unknown, opts?: CallOptions) =>
    this.call("POST", path, { ...opts, body });
  put = (path: string, body?: unknown, opts?: CallOptions) =>
    this.call("PUT", path, { ...opts, body });
  patch = (path: string, body?: unknown, opts?: CallOptions) =>
    this.call("PATCH", path, { ...opts, body });
  delete = (path: string, opts?: CallOptions) => this.call("DELETE", path, opts);

  dispose(): Promise<void> {
    return this.ctx.dispose();
  }
}

/** Body of a response as an object, or `{}`. */
export function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
