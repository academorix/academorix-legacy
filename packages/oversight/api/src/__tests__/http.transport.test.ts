import { describe, expect, it } from "vitest";

import {
  ApiError,
  CancelledError,
  NetworkError,
  isApiError,
  isCancelled,
  isNetworkError,
  isRetryableError,
} from "../index";
import { reasonCode } from "../core/reason-codes";
import { createTransport, encodeQuery, type TransportOptions } from "../core/http/transport";

/*
 * The HTTP transport on its own: a scripted `fetch`, no fixture. Headers per verb, the request id,
 * the retry policy and who owns it, Retry-After, timeout, abort, the 401 callback, the status map
 * through `apiErrorFromWire`, 202, 204 and 304, and the query encoding table.
 */

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  credentials: RequestCredentials | undefined;
}

type Reply =
  | Response
  | Error
  | ((seen: Seen, signal: AbortSignal | undefined) => Promise<Response>);

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

/**
 * A failed body in the platform's shape: Encore's `{ code, message, details }`, the reason as the
 * stable code in `details.fields[code]`, then `fields` and `requestId` as given.
 */
const failBody = (
  code: string,
  message = "No.",
  extra: {
    reason?: string;
    fields?: readonly { field: string; message: string }[];
    requestId?: string;
  } = {},
) => ({
  code,
  message,
  details:
    extra.reason || extra.fields || extra.requestId
      ? {
          fields: [
            ...(extra.fields ?? []),
            ...(extra.reason ? [{ field: "code", message: reasonCode(extra.reason) }] : []),
          ],
          ...(extra.requestId ? { requestId: extra.requestId } : {}),
        }
      : null,
});

function script(replies: Reply[]) {
  const seen: Seen[] = [];
  let i = 0;
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const entry: Seen = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? init.body : undefined,
      credentials: init?.credentials,
    };
    seen.push(entry);
    const reply = replies[Math.min(i, replies.length - 1)]!;
    i += 1;
    if (reply instanceof Error) throw reply;
    if (typeof reply === "function") return reply(entry, init?.signal ?? undefined);
    return reply.clone();
  }) as typeof fetch;
  return { fetcher, seen };
}

function make(replies: Reply[], options: Partial<TransportOptions> = {}) {
  const { fetcher, seen } = script(replies);
  const delays: number[] = [];
  const transport = createTransport({
    baseUrl: "/api/",
    fetch: fetcher,
    getRequestId: () => "req-test",
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw new CancelledError();
      delays.push(ms);
    },
    random: () => 1,
    ...options,
  });
  return { transport, seen, delays };
}

const fails = async (run: () => Promise<unknown>): Promise<unknown> => {
  try {
    await run();
  } catch (e) {
    return e;
  }
  throw new Error("expected a failure");
};

describe("transport: the request", () => {
  it("sends a GET with no CSRF header, the request id, the language and the cookie", async () => {
    const t = make([json(200, { ok: true })], { language: () => "ar" });
    const res = await t.transport.send({
      method: "GET",
      path: "/oversight/session",
      query: { a: 1 },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(res.requestId).toBe("req-test");
    const [seen] = t.seen;
    expect(seen!.url).toBe("/api/oversight/session?a=1");
    expect(seen!.method).toBe("GET");
    expect(seen!.credentials).toBe("include");
    expect(seen!.headers["x-request-id"]).toBe("req-test");
    expect(seen!.headers["accept-language"]).toBe("ar");
    expect(seen!.headers["accept"]).toBe("application/json");
    expect(seen!.headers["x-oversight-request"]).toBeUndefined();
    expect(seen!.headers["content-type"]).toBeUndefined();
    expect(seen!.body).toBeUndefined();
  });

  it("sends no Accept-Language when the getter has none, and asks it at every call", async () => {
    // The getter is asked at every call: the language it holds changes between the two.
    const held: { language: string | undefined } = { language: undefined };
    const t = make([json(200, 1)], { language: () => held.language });
    await t.transport.send({ method: "GET", path: "/x" });
    held.language = "en";
    await t.transport.send({ method: "GET", path: "/x" });
    expect(t.seen[0]!.headers["accept-language"]).toBeUndefined();
    expect(t.seen[1]!.headers["accept-language"]).toBe("en");
  });

  it.each(["GET", "POST", "PUT", "PATCH", "DELETE"] as const)(
    "never sends a tenant or scope hint on %s (the authority and the reach come from the session)",
    async (method) => {
      // Two tabs of two authorities on one browser profile: nothing in the request names either
      // (backend-brief 5: X-Tenant-Hint and X-Scope-Path are ignored by the server, so the client
      // must not carry them either).
      const t = make([json(200, {})], { language: () => "ar" });
      await t.transport.send({
        method,
        path: "/oversight/things/t1",
        ...(method === "GET" ? {} : { body: { name: "A" }, idempotencyKey: "k", ifMatch: "r" }),
      });
      const names = Object.keys(t.seen[0]!.headers);
      expect(names.filter((n) => /tenant|scope/i.test(n))).toEqual([]);
    },
  );

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "sends the CSRF header, the key, If-Match and a JSON body on %s",
    async (method) => {
      const t = make([json(200, { saved: true })]);
      await t.transport.send({
        method,
        path: "/oversight/things/t1",
        body: { name: "A", skipped: undefined },
        idempotencyKey: "key-1",
        ifMatch: "rev-7",
      });
      const [seen] = t.seen;
      expect(seen!.method).toBe(method);
      expect(seen!.headers["x-oversight-request"]).toBe("1");
      expect(seen!.headers["idempotency-key"]).toBe("key-1");
      expect(seen!.headers["if-match"]).toBe("rev-7");
      expect(seen!.headers["content-type"]).toBe("application/json");
      expect(JSON.parse(seen!.body!)).toEqual({ name: "A" });
      expect(seen!.body).not.toContain("idempotencyKey");
    },
  );

  it("sends a write with no body without a content type, and still the CSRF header", async () => {
    const t = make([new Response(null, { status: 204 })]);
    await t.transport.send({ method: "POST", path: "/oversight/sign-out", idempotencyKey: "k" });
    expect(t.seen[0]!.body).toBeUndefined();
    expect(t.seen[0]!.headers["content-type"]).toBeUndefined();
    expect(t.seen[0]!.headers["x-oversight-request"]).toBe("1");
  });

  it("makes a request id of its own (a UUID) when none is injected", async () => {
    const { fetcher, seen } = script([json(200, 1)]);
    await createTransport({ baseUrl: "/api", fetch: fetcher }).send({ method: "GET", path: "/x" });
    expect(seen[0]!.headers["x-request-id"]).toMatch(/^[0-9a-f-]{20,}$/i);
  });

  it("uses one request id for every attempt of one call", async () => {
    const t = make([json(503, failBody("unavailable")), json(200, 1)], {
      getRequestId: (() => {
        let n = 0;
        return () => `req-${(n += 1)}`;
      })(),
    });
    await t.transport.send({ method: "GET", path: "/x" });
    expect(t.seen.map((s) => s.headers["x-request-id"])).toEqual(["req-1", "req-1"]);
  });

  it("looks the global fetch up at call time", async () => {
    const original = globalThis.fetch;
    const { fetcher, seen } = script([json(200, 1)]);
    globalThis.fetch = fetcher;
    try {
      await createTransport({ baseUrl: "/api" }).send({ method: "GET", path: "/x" });
    } finally {
      globalThis.fetch = original;
    }
    expect(seen).toHaveLength(1);
  });
});

describe("transport: the answer", () => {
  it("answers undefined for a 204 and for an empty body", async () => {
    const t = make([new Response(null, { status: 204 }), new Response("", { status: 200 })]);
    expect((await t.transport.send({ method: "GET", path: "/x" })).body).toBeUndefined();
    expect((await t.transport.send({ method: "GET", path: "/x" })).body).toBeUndefined();
  });

  it("answers a 202 with its body, the job or the pending approval", async () => {
    const pending = {
      outcome: "pending_approval",
      approvalId: "apr_1",
      approval: { id: "apr_1" },
    };
    const t = make([json(202, pending)]);
    const res = await t.transport.send({ method: "POST", path: "/x", idempotencyKey: "k" });
    expect(res.status).toBe(202);
    expect(res.body).toEqual(pending);
  });

  it("answers a 304 only to a request that asked with If-None-Match", async () => {
    const t = make([new Response(null, { status: 304 }), new Response(null, { status: 304 })]);
    const res = await t.transport.send({ method: "GET", path: "/x", ifNoneMatch: 'W/"a"' });
    expect(res.status).toBe(304);
    expect(res.body).toBeUndefined();
    expect(t.seen[0]!.headers["if-none-match"]).toBe('W/"a"');
    const e = await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    expect(isApiError(e, "unavailable")).toBe(true);
  });

  it.each([
    [400, "invalid_argument", "invalid_argument"],
    [400, "failed_precondition", "failed_precondition"],
    [401, "unauthenticated", "unauthenticated"],
    [403, "permission_denied", "permission_denied"],
    [404, "not_found", "not_found"],
    [409, "aborted", "aborted"],
    [429, "resource_exhausted", "resource_exhausted"],
    [500, "internal", "unavailable"],
    [503, "unavailable", "unavailable"],
  ] as const)(
    "maps %i with Encore's %s to %s, keeping the platform body's words",
    async (status, encore, family) => {
      const t = make([
        json(
          status,
          failBody(encore, "Words.", {
            reason: "why",
            fields: [{ field: "reason", message: "Write more." }],
            requestId: "srv-1",
          }),
        ),
      ]);
      const e = (await fails(() =>
        t.transport.send({ method: "POST", path: "/x", idempotencyKey: "k" }),
      )) as ApiError;
      expect(e).toBeInstanceOf(ApiError);
      expect(e.code).toBe(family);
      expect(e.message).toBe("Words.");
      expect(e.reason).toBe("why");
      expect(e.errorCode).toBe("oversight_why");
      expect(e.details).toEqual([{ field: "reason", message: "Write more." }]);
      expect(e.requestId).toBe("srv-1");
    },
  );

  it.each([
    [400, "invalid_argument"],
    [422, "invalid_argument"],
    [409, "aborted"],
    [412, "failed_precondition"],
  ] as const)("maps a %i with no platform body to %s from the status", async (status, family) => {
    const t = make([new Response("<html>proxy</html>", { status })]);
    const e = (await fails(() => t.transport.send({ method: "POST", path: "/x" }))) as ApiError;
    expect(e.code).toBe(family);
  });

  it("tells a stale revision (aborted, 409) from a state refusal (failed_precondition, 400)", async () => {
    const t = make([
      json(409, failBody("aborted", "Stale.", { reason: "stale_revision" })),
      json(400, failBody("failed_precondition", "Wrong.", { reason: "wrong_status" })),
    ]);
    const stale = (await fails(() =>
      t.transport.send({ method: "PUT", path: "/x", idempotencyKey: "k", ifMatch: "r" }),
    )) as ApiError;
    expect(stale.code).toBe("aborted");
    expect(stale.reason).toBe("stale_revision");
    const wrong = (await fails(() =>
      t.transport.send({ method: "POST", path: "/x", idempotencyKey: "k" }),
    )) as ApiError;
    expect(wrong.code).toBe("failed_precondition");
    expect(wrong.reason).toBe("wrong_status");
  });

  it("echoes the client's request id into the error when the server sent none", async () => {
    const t = make([json(404, failBody("not_found", "Gone."))]);
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(e.requestId).toBe("req-test");
  });

  it("prefers the server's X-Request-Id header over its own id", async () => {
    const t = make([json(404, failBody("not_found"), { "X-Request-Id": "srv-9" })]);
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(e.requestId).toBe("srv-9");
  });

  it("reads Retry-After in seconds and as a date", async () => {
    const t = make([
      json(429, failBody("resource_exhausted"), { "Retry-After": "12" }),
      json(429, failBody("resource_exhausted"), {
        "Retry-After": new Date(Date.now() + 30_000).toUTCString(),
      }),
    ]);
    const a = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(a.retryAfterSeconds).toBe(12);
    const b = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(b.retryAfterSeconds).toBeGreaterThanOrEqual(28);
    expect(b.retryAfterSeconds).toBeLessThanOrEqual(31);
  });

  it("reads a status from a body that is not the platform's (a proxy's page)", async () => {
    const t = make(
      [
        new Response("<html>Bad gateway</html>", { status: 502 }),
        new Response("nope", { status: 404 }),
      ],
      { retry: false },
    );
    const a = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(a.code).toBe("unavailable");
    const b = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(b.code).toBe("not_found");
  });

  it("fails a 200 whose body is not JSON as unavailable, not as data", async () => {
    const t = make([new Response("<html>login</html>", { status: 200 })]);
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(e.code).toBe("unavailable");
    expect(e.reason).toBe("bad_response");
  });

  it("turns a fetch that threw into the typed network error", async () => {
    const t = make([new TypeError("Failed to fetch")], { retry: false });
    const e = await fails(() =>
      t.transport.send({ method: "POST", path: "/x", idempotencyKey: "k" }),
    );
    expect(e).toBeInstanceOf(NetworkError);
    expect(isNetworkError(e)).toBe(true);
    expect((e as ApiError).code).toBe("unavailable");
  });
});

describe("transport: retries", () => {
  it("retries a GET once on 503, with a jittered backoff, and answers the second try", async () => {
    const t = make([json(503, failBody("unavailable")), json(200, { ok: 1 })], {
      random: () => 0.5,
    });
    const res = await t.transport.send({ method: "GET", path: "/x" });
    expect(res.body).toEqual({ ok: 1 });
    expect(res.attempts).toBe(2);
    expect(t.seen).toHaveLength(2);
    expect(t.delays).toEqual([Math.round(300 * 0.75)]);
  });

  it.each([502, 503, 504])("retries a GET on %i", async (status) => {
    const t = make([json(status, failBody("unavailable")), json(200, 1)]);
    expect((await t.transport.send({ method: "GET", path: "/x" })).attempts).toBe(2);
  });

  it("retries a GET on a network failure and on a timeout", async () => {
    const t = make([new TypeError("offline"), json(200, 1)]);
    expect((await t.transport.send({ method: "GET", path: "/x" })).attempts).toBe(2);
    const slow = make(
      [
        (_s, signal) =>
          new Promise((_, reject) =>
            signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
        json(200, 1),
      ],
      { timeoutMs: 15 },
    );
    expect((await slow.transport.send({ method: "GET", path: "/x" })).attempts).toBe(2);
  });

  it("gives up after the retries and marks the error as the transport's own", async () => {
    const t = make([json(503, failBody("unavailable"))]);
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(t.seen).toHaveLength(2);
    expect(e.attempts).toBe(2);
    expect(e.retryHandled).toBe(true);
    // react-query's rule does not retry it a second time: the layers do not multiply.
    expect(isRetryableError(e)).toBe(false);
  });

  it("goes to two retries at most, whatever is asked", async () => {
    const t = make([json(503, failBody("unavailable"))], { retry: { retries: 9 } });
    await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    expect(t.seen).toHaveLength(3);
    expect(t.delays).toEqual([300, 600]);
  });

  it("doubles the backoff up to its cap", async () => {
    const t = make([json(503, failBody("unavailable"))], {
      retry: { retries: 2, baseDelayMs: 1000, maxDelayMs: 1500 },
    });
    await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    expect(t.delays).toEqual([1000, 1500]);
  });

  it("never retries a write, not on 503 and not on a network failure", async () => {
    for (const method of ["POST", "PUT", "DELETE"] as const) {
      const a = make([json(503, failBody("unavailable")), json(200, 1)]);
      const e = (await fails(() =>
        a.transport.send({ method, path: "/x", idempotencyKey: "k" }),
      )) as ApiError;
      expect(a.seen, method).toHaveLength(1);
      expect(e.retryHandled).toBeUndefined();
      // The write is not retried here; a reader of this error may (react-query never retries a mutation).
      expect(isRetryableError(e)).toBe(true);
      const b = make([new TypeError("offline"), json(200, 1)]);
      await fails(() => b.transport.send({ method, path: "/x", idempotencyKey: "k" }));
      expect(b.seen, method).toHaveLength(1);
    }
  });

  it("does not retry the answers that are final: 400, 401, 403, 404, 409, 429, 500", async () => {
    for (const status of [400, 401, 403, 404, 409, 429, 500]) {
      const t = make([json(status, failBody("unavailable")), json(200, 1)]);
      await fails(() => t.transport.send({ method: "GET", path: "/x" }));
      expect(t.seen, String(status)).toHaveLength(1);
    }
  });

  it("honours a short Retry-After instead of the backoff", async () => {
    const t = make([json(503, failBody("unavailable"), { "Retry-After": "2" }), json(200, 1)]);
    await t.transport.send({ method: "GET", path: "/x" });
    expect(t.delays).toEqual([2000]);
  });

  it("does not sleep a Retry-After longer than its cap: the error is final and says how long", async () => {
    const t = make([json(503, failBody("unavailable"), { "Retry-After": "60" }), json(200, 1)]);
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(t.seen).toHaveLength(1);
    expect(t.delays).toEqual([]);
    expect(e.retryAfterSeconds).toBe(60);
    expect(e.retryHandled).toBe(true);
  });

  it("leaves the retry to react-query when the transport's own is off", async () => {
    const t = make([json(503, failBody("unavailable")), json(200, 1)], { retry: false });
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(t.seen).toHaveLength(1);
    expect(e.retryHandled).toBeUndefined();
    expect(isRetryableError(e)).toBe(true);
  });

  it("leaves an aborted (stale) answer to react-query's rule", async () => {
    const t = make([json(409, failBody("aborted", "Stale.", { reason: "stale_revision" }))]);
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(t.seen).toHaveLength(1);
    expect(isRetryableError(e)).toBe(true);
  });
});

describe("transport: timeout and abort", () => {
  const hang: Reply = (_seen, signal) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener(
        "abort",
        () => reject(signal.reason ?? new DOMException("x", "AbortError")),
        {
          once: true,
        },
      );
    });

  it("rejects a call that does not answer in time with the typed network error", async () => {
    const t = make([hang], { timeoutMs: 20, retry: false });
    const e = await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    expect(e).toBeInstanceOf(NetworkError);
    expect(isNetworkError(e)).toBe(true);
    expect(isCancelled(e)).toBe(false);
    expect((e as ApiError).code).toBe("unavailable");
    expect((e as ApiError).message).toMatch(/did not answer/);
  });

  it("gives every attempt its own timeout", async () => {
    const t = make([hang, json(200, { late: false })], { timeoutMs: 20 });
    const res = await t.transport.send({ method: "GET", path: "/x" });
    expect(res.attempts).toBe(2);
  });

  it("lets a call set its own timeout", async () => {
    const t = make([hang], { timeoutMs: 60_000, retry: false });
    const e = await fails(() => t.transport.send({ method: "GET", path: "/x", timeoutMs: 15 }));
    expect(e).toBeInstanceOf(NetworkError);
  });

  it("rejects a caller's abort in flight with CancelledError, never an ApiError, and never retries it", async () => {
    const controller = new AbortController();
    const t = make([hang, json(200, 1)]);
    const pending = fails(() =>
      t.transport.send({ method: "GET", path: "/x", signal: controller.signal }),
    );
    controller.abort();
    const e = await pending;
    expect(e).toBeInstanceOf(CancelledError);
    expect(e).not.toBeInstanceOf(ApiError);
    expect(isRetryableError(e)).toBe(false);
    expect(t.seen).toHaveLength(1);
  });

  it("rejects an already aborted signal without sending", async () => {
    const controller = new AbortController();
    controller.abort();
    const t = make([json(200, 1)]);
    const e = await fails(() =>
      t.transport.send({
        method: "POST",
        path: "/x",
        idempotencyKey: "k",
        signal: controller.signal,
      }),
    );
    expect(e).toBeInstanceOf(CancelledError);
    expect(t.seen).toHaveLength(0);
  });

  it("rejects an abort during the backoff with CancelledError and sends no second try", async () => {
    const controller = new AbortController();
    const t = make([json(503, failBody("unavailable")), json(200, 1)], {
      sleep: (_ms, signal) =>
        new Promise((_resolve, reject) => {
          controller.abort();
          if (signal?.aborted) reject(new CancelledError());
        }),
    });
    const e = await fails(() =>
      t.transport.send({ method: "GET", path: "/x", signal: controller.signal }),
    );
    expect(e).toBeInstanceOf(CancelledError);
    expect(t.seen).toHaveLength(1);
  });

  it("treats a cancel the fetch reports as CancelledError, not as a network failure", async () => {
    const t = make([new DOMException("aborted", "AbortError")]);
    const e = await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    expect(e).toBeInstanceOf(CancelledError);
  });
});

describe("transport: a 401 is never swallowed", () => {
  it("calls onUnauthenticated with the reason and still rejects", async () => {
    const calls: unknown[] = [];
    const t = make([json(401, failBody("unauthenticated", "Ended.", { reason: "session_idle" }))], {
      onUnauthenticated: (reason, error) => calls.push([reason, error.code]),
    });
    const e = (await fails(() => t.transport.send({ method: "GET", path: "/x" }))) as ApiError;
    expect(e.code).toBe("unauthenticated");
    expect(e.reason).toBe("session_idle");
    expect(calls).toEqual([["session_idle", "unauthenticated"]]);
  });

  it("calls it once for a burst of 401s, and again after a quiet while", async () => {
    let clock = 1_000_000;
    let n = 0;
    const t = make([json(401, failBody("unauthenticated"))], {
      now: () => clock,
      unauthenticatedBurstMs: 2000,
      onUnauthenticated: () => void (n += 1),
    });
    const hit = () => fails(() => t.transport.send({ method: "GET", path: "/x" }));
    await Promise.all([hit(), hit(), hit(), hit()]);
    expect(n).toBe(1);
    clock += 1500;
    await hit();
    // 1.5 s after the last 401 is still the same burst: the window moves with the last one.
    expect(n).toBe(1);
    clock += 2500;
    await hit();
    expect(n).toBe(2);
  });

  it("does not call it for a call whose 401 is its own answer", async () => {
    let n = 0;
    const t = make([json(401, failBody("unauthenticated"))], {
      onUnauthenticated: () => void (n += 1),
    });
    const e = await fails(() =>
      t.transport.send({ method: "GET", path: "/x", ignoreUnauthenticated: true }),
    );
    expect(isApiError(e, "unauthenticated")).toBe(true);
    expect(n).toBe(0);
  });

  it("does not call it for any other failure", async () => {
    let n = 0;
    const t = make([json(403, failBody("permission_denied")), json(503, failBody("unavailable"))], {
      onUnauthenticated: () => void (n += 1),
    });
    await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    expect(n).toBe(0);
  });

  it("keeps the call's answer when the handler throws", async () => {
    const t = make([json(401, failBody("unauthenticated"))], {
      onUnauthenticated: () => {
        throw new Error("handler broke");
      },
    });
    const e = await fails(() => t.transport.send({ method: "GET", path: "/x" }));
    expect(isApiError(e, "unauthenticated")).toBe(true);
  });
});

describe("encodeQuery: the table", () => {
  const cases: [string, Record<string, unknown> | undefined, string][] = [
    ["nothing", undefined, ""],
    ["an empty object", {}, ""],
    ["a string", { q: "nysa" }, "q=nysa"],
    ["a string that needs escaping", { q: "a b&c=d/é" }, "q=a+b%26c%3Dd%2F%C3%A9"],
    ["a number", { limit: 25 }, "limit=25"],
    ["zero and a negative", { a: 0, b: -3 }, "a=0&b=-3"],
    ["a decimal", { x: 0.25 }, "x=0.25"],
    ["true and false", { on: true, off: false }, "on=true&off=false"],
    ["undefined is skipped", { a: undefined, b: "y" }, "b=y"],
    ["null is skipped", { a: null, b: "y" }, "b=y"],
    ["a non-finite number is skipped", { a: Number.NaN, b: Number.POSITIVE_INFINITY, c: 1 }, "c=1"],
    ["an array is repeated", { ids: ["a", "b", "c"] }, "ids=a&ids=b&ids=c"],
    ["an empty array is skipped", { ids: [], q: "x" }, "q=x"],
    ["an array of numbers", { years: [2025, 2026] }, "years=2025&years=2026"],
    ["an array skips undefined items", { ids: ["a", undefined, "b"] }, "ids=a&ids=b"],
    [
      "a date is its ISO string",
      { from: new Date("2026-11-16T09:00:00.000Z") },
      "from=2026-11-16T09%3A00%3A00.000Z",
    ],
    ["an ISO date string stays", { from: "2026-11-16" }, "from=2026-11-16"],
    ["an invalid date is skipped", { from: new Date("nope"), q: "x" }, "q=x"],
    ["an object is its JSON", { filter: { a: 1 } }, "filter=%7B%22a%22%3A1%7D"],
    ["the order of the keys is kept", { b: 1, a: 2 }, "b=1&a=2"],
    ["a name that needs escaping", { "a b": "1" }, "a+b=1"],
  ];
  it.each(cases)("%s", (_name, query, expected) => {
    expect(encodeQuery(query)).toBe(expected);
  });
});
