import { describe, expect, it } from "vitest";

import { OVERSIGHT_METHOD_DOMAINS } from "./contracts/api";
import { buildRequest, createHttpOversightApi } from "./http/adapter";
import { createMockFetch, createMockServer } from "./http/mock-server";
import { OVERSIGHT_ROUTES, type OversightMethod } from "./http/routes";
import { makeWorld, keyFor } from "./http-parity-kit";
import {
  ApiError,
  CancelledError,
  NotAvailableError,
  isApiError,
  isCancelled,
  isNetworkError,
  isPendingApproval,
  isRetryableError,
} from "./index";

/*
 * The adapter's own behaviour on top of the transport: what a call sends (from the route table),
 * the calls it does not make, the headers a real session needs, the retry ownership, the 401
 * callback, the held write, the polled job, a cancel before the commit. The answers themselves are
 * the parity suite's (`http.parity.test.ts`).
 */

interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  status?: number;
}

/** The world's `fetch` with a note of every request and its status. */
function spied(world: Awaited<ReturnType<typeof makeWorld>>) {
  const sent: Sent[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const entry: Sent = { method: init?.method ?? "GET", url: String(input), headers };
    sent.push(entry);
    const res = await world.fetcher(input, init);
    entry.status = res.status;
    return res;
  }) as typeof fetch;
  return { sent, fetcher };
}

describe("buildRequest: what a call sends", () => {
  it("puts each field where the route says: path, query, body, headers", () => {
    const get = buildRequest("getAcademy", { academyId: "aca a/1" });
    expect(get.method).toBe("GET");
    expect(get.path).toBe("/oversight/academies/aca%20a%2F1");
    expect(get.body).toBeUndefined();
    expect(get.query).toEqual({});

    const list = buildRequest("listAcademies", {
      sort: "name",
      q: undefined,
      sport: "football",
      limit: 10,
    });
    expect(list.query).toEqual({ sort: "name", sport: "football", limit: 10 });

    const write = buildRequest("issueCaseStep", {
      caseId: "CC-1",
      kind: "warning",
      reason: "R".repeat(30),
      revision: "r4",
      idempotencyKey: "k-1",
    });
    expect(write.method).toBe("POST");
    expect(write.path).toBe("/oversight/cases/CC-1/steps");
    expect(write.body).toEqual({ kind: "warning", reason: "R".repeat(30), revision: "r4" });
    expect(write.idempotencyKey).toBe("k-1");
    expect(write.ifMatch).toBe("r4");
    expect(JSON.stringify(write.body)).not.toContain("idempotencyKey");
    expect(JSON.stringify(write.body)).not.toContain("CC-1");
  });

  it("sends no If-Match for a route that has none, and no key for a read", () => {
    const r = buildRequest("setReportStarred", {
      reportId: "x",
      starred: true,
      revision: "r1",
      idempotencyKey: "k",
    } as never);
    expect(r.ifMatch).toBeUndefined();
    expect(
      buildRequest("getWall", { scope: "off_dubai", idempotencyKey: "k" } as never).idempotencyKey,
    ).toBeUndefined();
  });

  it("sends the whole input of a union as the body (askAssistant)", () => {
    const r = buildRequest("askAssistant", { text: "How many?", idempotencyKey: "k" });
    expect(r.body).toEqual({ text: "How many?" });
    expect(r.idempotencyKey).toBe("k");
  });

  it("sends a write with no body fields without a body", () => {
    expect(buildRequest("signOut", { idempotencyKey: "k" }).body).toBeUndefined();
  });

  it("refuses a field the route has no place for when strict, and drops it otherwise", () => {
    const input = { academyId: "a", surprise: 1 };
    expect(() => buildRequest("getAcademy", input, { strict: true })).toThrow(/surprise/);
    expect(buildRequest("getAcademy", input).path).toBe("/oversight/academies/a");
  });

  it("makes a request for every call of the contract from its route", () => {
    for (const method of Object.keys(OVERSIGHT_METHOD_DOMAINS) as OversightMethod[]) {
      const route = OVERSIGHT_ROUTES[method];
      const input: Record<string, unknown> = {};
      for (const p of route.pathParams) input[p] = "id";
      const built = buildRequest(method, input);
      expect(built.method, method).toBe(route.verb);
      expect(built.path.startsWith("/"), method).toBe(true);
      expect(built.path, method).not.toContain(":");
      expect(built.ignoreUnauthenticated, method).toBe(
        route.session === "none" || method === "getSession" || method === "getPortalSession",
      );
    }
  });
});

describe("the adapter's shape", () => {
  it("has every call of the contract, in its domain, and no demo extension", () => {
    const api = createHttpOversightApi({ fetch: createMockFetch() });
    expect(api.demo).toBeNull();
    for (const method of Object.keys(OVERSIGHT_METHOD_DOMAINS))
      expect(typeof (api as unknown as Record<string, unknown>)[method], method).toBe("function");
  });

  it("rejects the demo's call with NotAvailableError and sends nothing", async () => {
    let calls = 0;
    const api = createHttpOversightApi({
      fetch: (async () => {
        calls += 1;
        return new Response("{}");
      }) as unknown as typeof fetch,
    });
    const e = await api
      .setInspectorDeviceOffline({ offline: true, idempotencyKey: "k" })
      .catch((x) => x);
    expect(e).toBeInstanceOf(NotAvailableError);
    expect(isRetryableError(e)).toBe(false);
    expect(calls).toBe(0);
  });

  it("rejects every call of the sign-in conversation with NotAvailableError(provider-side) and sends nothing", async () => {
    let calls = 0;
    const api = createHttpOversightApi({
      fetch: (async () => {
        calls += 1;
        return new Response("{}");
      }) as unknown as typeof fetch,
    });
    const providerSide = (Object.keys(OVERSIGHT_ROUTES) as OversightMethod[]).filter(
      (m) => OVERSIGHT_ROUTES[m].providerSide,
    );
    // The conversation lives on the sign-in host; none of it is an endpoint of this API.
    for (const m of [
      "beginSignIn",
      "completeSignIn",
      "beginPasskeyAuthentication",
      "finishPasskeyAuthentication",
      "submitSecondFactor",
      "beginPasskeyRegistration",
      "finishPasskeyRegistration",
      "listMyPasskeys",
      "removePasskey",
      "beginStepUp",
      "beginPortalSignIn",
      "completePortalSignIn",
      "requestNewInvitation",
    ] as const)
      expect(providerSide, m).toContain(m);
    for (const m of providerSide) {
      const e = await (api as unknown as Record<string, (i?: unknown) => Promise<unknown>>)[m]!(
        {},
      ).catch((x: unknown) => x);
      expect(e, m).toBeInstanceOf(NotAvailableError);
      expect((e as NotAvailableError).why, m).toBe("provider-side");
      expect(isRetryableError(e), m).toBe(false);
    }
    // The real step-up call is not the conversation: it is a request.
    expect(OVERSIGHT_ROUTES.completeStepUp.providerSide).toBeUndefined();
    expect(calls).toBe(0);
  });

  it("offers buildSignInRedirect, which the fixture adapter does not", () => {
    const api = createHttpOversightApi({
      fetch: createMockFetch(),
      signIn: { authOrigin: "https://auth.academorix.online", random: (n) => new Uint8Array(n) },
    });
    const out = api.buildSignInRedirect!({
      host: "Officials.NYSA.example:443",
      returnTo: "/cases",
    });
    const url = new URL(out.url);
    expect(url.origin).toBe("https://auth.academorix.online");
    expect(url.searchParams.get("return")).toBe("officials.nysa.example");
    expect(url.searchParams.get("state")).toBe(out.state);
    expect(out.returnTo).toBe("/cases");
  });

  it("answers an unreachable server with the typed network error, never a bare TypeError", async () => {
    const api = createHttpOversightApi({
      retry: false,
      fetch: (async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch,
    });
    const e = await api.getSignInContext({ host: "localhost" }).catch((x) => x);
    expect(isNetworkError(e)).toBe(true);
    expect(e).toBeInstanceOf(ApiError);
  });
});

describe("a signed-in caller over the wire", () => {
  it("sends the CSRF header and the key only on a write, the request id and the language on every call", async () => {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    const { sent, fetcher } = spied(world);
    const api = createHttpOversightApi({
      baseUrl: "",
      fetch: fetcher,
      language: () => "ar",
      strict: true,
    });
    await api.getSession();
    await api.setReportStarred({
      reportId: "licences_expiring",
      starred: true,
      idempotencyKey: "key-77",
    });
    const [read, write] = sent;
    expect(read!.headers["x-oversight-request"]).toBeUndefined();
    expect(read!.headers["idempotency-key"]).toBeUndefined();
    expect(write!.headers["x-oversight-request"]).toBe("1");
    expect(write!.headers["idempotency-key"]).toBe("key-77");
    for (const s of sent) {
      expect(s.headers["accept-language"]).toBe("ar");
      expect(s.headers["x-request-id"]).toMatch(/^[0-9a-f-]{20,}$/i);
    }
    expect(sent[0]!.headers["x-request-id"]).not.toBe(sent[1]!.headers["x-request-id"]);
  });

  it("sends the revision as If-Match, and a stale one answers aborted with its reason", async () => {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    const { sent, fetcher } = spied(world);
    const api = createHttpOversightApi({ baseUrl: "", fetch: fetcher, strict: true });
    const rules = await api.getAlertRules();
    const rule = rules.rules.find((r) => r.ruleId === "sessions_below_ratio")!;
    const save = (revision: string | undefined, idempotencyKey: string) =>
      api.saveAlertRule({
        ruleId: "sessions_below_ratio",
        threshold: 8,
        enabled: true,
        audience: ["chairman"],
        revision,
        idempotencyKey,
      });
    await save(rule.revision, "k-1");
    expect(sent.at(-1)!.headers["if-match"]).toBe(rule.revision);
    const stale = await save(rule.revision, "k-2").catch((e) => e);
    expect(isApiError(stale, "aborted")).toBe(true);
    expect((stale as ApiError).reason).toBe("stale_revision");
    // An Encore endpoint answers `aborted` as 409; it cannot answer 412.
    expect(sent.at(-1)!.status).toBe(409);
  });

  it("answers a 204 with nothing and clears the session", async () => {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    const api = createHttpOversightApi({ baseUrl: "", fetch: world.fetcher, strict: true });
    expect(await api.signOut({ idempotencyKey: keyFor("out") })).toBeUndefined();
    const e = await api.getWall().catch((x) => x);
    expect(isApiError(e, "unauthenticated")).toBe(true);
  });

  it("returns a held write as the typed answer, and an applied one as the record", async () => {
    const world = await makeWorld(
      { kind: "official", role: "head_of_licensing" },
      { approvalsEnforced: true },
    );
    const { sent, fetcher } = spied(world);
    const api = createHttpOversightApi({ baseUrl: "", fetch: fetcher, strict: true });
    const chairman = (await world.api.demo!.listDemoOfficials()).find(
      (o) => o.role === "chairman",
    )!;
    let caseId = "";
    for (const c of (await api.listCases({ limit: 100 })).items) {
      const v = await api.getCase({ caseId: c.id });
      if (v.nextSteps.includes("measure") && v.pendingSteps.length === 0) {
        caseId = v.id;
        break;
      }
    }
    const held = await api.issueCaseStep({
      caseId,
      kind: "measure",
      reason: "The measure follows the corrective period that ended without a reply.",
      measure: { kind: "pause_new_members", until: "2027-02-01" },
      secondApproverId: chairman.id,
      idempotencyKey: "held-1",
    });
    expect(sent.at(-1)!.status).toBe(202);
    expect(isPendingApproval(held)).toBe(true);
    expect(isPendingApproval(held) ? held.approvalId : "").toMatch(/^apr_/);
    expect(isPendingApproval(held) ? held.approval : undefined).toBeTruthy();
    expect((await api.getCase({ caseId })).pendingSteps).toHaveLength(1);
  });

  it("refuses a 202 from a governed route that is not a pending approval", async () => {
    const api = createHttpOversightApi({
      fetch: (async () =>
        new Response(JSON.stringify({ id: "CC-1" }), { status: 202 })) as unknown as typeof fetch,
    });
    const e = await api
      .issueCaseStep({
        caseId: "CC-1",
        kind: "warning",
        reason: "x".repeat(30),
        idempotencyKey: "k",
      })
      .catch((x) => x);
    expect(isApiError(e, "unavailable")).toBe(true);
    expect((e as ApiError).reason).toBe("bad_response");
  });
});

describe("retries: the transport owns a failing read, a write is never retried", () => {
  async function injected() {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    const { sent, fetcher } = spied(world);
    const api = createHttpOversightApi({
      baseUrl: "",
      fetch: fetcher,
      strict: true,
      retry: { baseDelayMs: 1, maxDelayMs: 2 },
    });
    return { world, sent, api };
  }
  const unavailable = () => new ApiError("unavailable", "Down.");

  it("retries a GET once on a 503 and answers the second try", async () => {
    const { world, sent, api } = await injected();
    world.server.inject("getWall", unavailable(), 1);
    expect(await api.getWall()).toEqual(JSON.parse(JSON.stringify(await world.api.getWall())));
    expect(sent.filter((s) => s.url.endsWith("/oversight/wall"))).toHaveLength(2);
    expect(sent[0]!.status).toBe(503);
  });

  it("gives up after its retry, once, and react-query's rule leaves the error alone", async () => {
    const { world, sent, api } = await injected();
    world.server.inject("getWall", unavailable(), 5);
    const e = (await api.getWall().catch((x) => x)) as ApiError;
    expect(sent).toHaveLength(2);
    expect(e.code).toBe("unavailable");
    expect(e.attempts).toBe(2);
    expect(e.retryHandled).toBe(true);
    expect(isRetryableError(e)).toBe(false);
    // Up to now: one try and one retry for the read, not the three tries of two layers on top of each other.
    expect(sent.length).toBeLessThan(3);
  });

  it("never retries a write on a 503: the caller presses again with the same key and it goes through", async () => {
    const { world, sent, api } = await injected();
    world.server.inject("setReportStarred", unavailable(), 1);
    const input = { reportId: "licences_expiring", starred: true, idempotencyKey: "same-intent" };
    const first = (await api.setReportStarred(input).catch((x) => x)) as ApiError;
    expect(first.code).toBe("unavailable");
    expect(sent).toHaveLength(1);
    expect(first.retryHandled).toBeUndefined();
    const again = await api.setReportStarred(input);
    expect(sent).toHaveLength(2);
    expect(again).toBeDefined();
    // A third press of the same intent replays the answer and changes nothing.
    await api.setReportStarred(input);
    expect(sent.at(-1)!.headers["idempotency-key"]).toBe("same-intent");
  });

  it("honours Retry-After on a short wait and surfaces a long one", async () => {
    const { world, sent, api } = await injected();
    world.server.inject(
      "getWall",
      new ApiError("unavailable", "Busy.", [], undefined, undefined, 0),
      1,
    );
    await api.getWall();
    expect(sent).toHaveLength(2);
    sent.length = 0;
    world.server.inject(
      "getWall",
      new ApiError("unavailable", "Busy.", [], undefined, undefined, 120),
      1,
    );
    const e = (await api.getWall().catch((x) => x)) as ApiError;
    expect(sent).toHaveLength(1);
    expect(e.retryAfterSeconds).toBe(120);
  });

  it("does not retry a 429: the person sees the wait", async () => {
    const { world, sent, api } = await injected();
    world.server.inject(
      "getWall",
      new ApiError("resource_exhausted", "Slow down.", [], undefined, undefined, 30),
      1,
    );
    const e = (await api.getWall().catch((x) => x)) as ApiError;
    expect(sent).toHaveLength(1);
    expect(e.code).toBe("resource_exhausted");
    expect(e.retryAfterSeconds).toBe(30);
    expect(e.retryHandled).toBeUndefined();
  });
});

describe("a cancelled call", () => {
  it("rejects an abort in flight with CancelledError and a write that had not committed does not commit", async () => {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    // A slow fixture, so the abort lands before the commit point.
    const slow = createMockServer({ fixture: { latencyMs: 80 } });
    const demo = slow.api.demo!;
    const who = (await demo.listDemoOfficials()).find((o) => o.role === "head_of_licensing")!;
    await demo.signInAs({ officialId: who.id, idempotencyKey: "slow-in" });
    const fetcher = createMockFetch({ server: slow });
    fetcher.cookies.set(...(slow.issueSession("official").split("=") as [string, string]));
    const api = createHttpOversightApi({ baseUrl: "", fetch: fetcher, strict: true });
    const flat = async () => {
      const r = await slow.api.listReports();
      return [...r.composed, ...r.groups.flatMap((g) => g.reports)];
    };
    const target = (await flat()).find((r) => !r.starred)!;
    const input = { reportId: target.id, starred: true, idempotencyKey: "abort-1" };
    const controller = new AbortController();
    const pending = api.setReportStarred(input, { signal: controller.signal }).catch((e) => e);
    setTimeout(() => controller.abort(), 15);
    const e = await pending;
    expect(e).toBeInstanceOf(CancelledError);
    expect(isCancelled(e)).toBe(true);
    expect(isApiError(e)).toBe(false);
    // Nothing was written: the abort came before the commit.
    expect((await flat()).find((r) => r.id === target.id)!.starred).toBe(false);
    // The same intent, sent again without the abort, does it.
    await api.setReportStarred(input);
    expect((await flat()).find((r) => r.id === target.id)!.starred).toBe(true);
    void world;
  });

  it("rejects before sending when the signal is already aborted", async () => {
    let calls = 0;
    const api = createHttpOversightApi({
      fetch: (async () => {
        calls += 1;
        return new Response("{}");
      }) as unknown as typeof fetch,
    });
    const controller = new AbortController();
    controller.abort();
    const e = await api.getWall(undefined, { signal: controller.signal }).catch((x) => x);
    expect(e).toBeInstanceOf(CancelledError);
    expect(calls).toBe(0);
  });
});

describe("a 401 reaches the app once per burst", () => {
  async function ended() {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    const calls: unknown[] = [];
    const api = createHttpOversightApi({
      baseUrl: "",
      fetch: world.fetcher,
      strict: true,
      onUnauthenticated: (reason) => calls.push(reason),
    });
    return { world, api, calls };
  }

  it("calls onUnauthenticated with why the session ended, once for several calls, and still rejects each", async () => {
    const { world, api, calls } = await ended();
    await world.api.demo!.setDemoAuth({ revokeCurrentSession: true, idempotencyKey: "revoke" });
    const results = await Promise.all([
      api.getWall().catch((e) => e),
      api.getOverview().catch((e) => e),
      api.listAcademies({ limit: 5 }).catch((e) => e),
    ]);
    for (const e of results) expect(isApiError(e, "unauthenticated")).toBe(true);
    expect(calls).toEqual(["session_revoked"]);
  });

  it("does not call it for the session probe or a public call", async () => {
    const world = await makeWorld({ kind: "public" });
    const calls: unknown[] = [];
    const api = createHttpOversightApi({
      baseUrl: "",
      fetch: world.fetcher,
      strict: true,
      onUnauthenticated: (reason) => calls.push(reason),
    });
    const e = await api.getSession().catch((x) => x);
    expect(isApiError(e, "unauthenticated")).toBe(true);
    await api.getSignInContext({ host: "localhost" });
    expect(calls).toEqual([]);
    // A call that needs a session does.
    await api.getWall().catch(() => undefined);
    expect(calls).toHaveLength(1);
  });
});

describe("a polled export job: ETag and 304", () => {
  it("asks with If-None-Match once it holds an answer, takes a 304 as that answer, and takes a changed job whole", async () => {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    const { sent, fetcher } = spied(world);
    const api = createHttpOversightApi({ baseUrl: "", fetch: fetcher, strict: true });
    const job = await api.requestExport({
      surface: "export_register",
      format: "csv",
      idempotencyKey: "export-1",
    });
    const first = await api.getExport({ exportId: job.exportId });
    const polls = () =>
      sent.filter((s) => s.method === "GET" && s.url.includes("/oversight/exports/"));
    expect(polls()[0]!.headers["if-none-match"]).toBeUndefined();
    expect(polls()[0]!.status).toBe(200);

    const second = await api.getExport({ exportId: job.exportId });
    expect(polls()[1]!.headers["if-none-match"]).toBe(first.etag);
    expect(polls()[1]!.status).toBe(304);
    expect(second).toEqual(first);

    // The job moves on (its clock): the same ask answers a new job with a new etag.
    world.clock.now += 3_000;
    const third = await api.getExport({ exportId: job.exportId });
    expect(polls()[2]!.headers["if-none-match"]).toBe(first.etag);
    expect(polls()[2]!.status).toBe(200);
    expect(third.etag).not.toBe(first.etag);
    expect(third.state).not.toBe(first.state);
    // And the new answer is the one kept.
    await api.getExport({ exportId: job.exportId });
    expect(polls()[3]!.headers["if-none-match"]).toBe(third.etag);
  });

  it("forgets what it kept when the person signs out", async () => {
    const world = await makeWorld({ kind: "official", role: "head_of_licensing" });
    const { sent, fetcher } = spied(world);
    const api = createHttpOversightApi({ baseUrl: "", fetch: fetcher, strict: true });
    const job = await api.requestExport({
      surface: "export_register",
      format: "csv",
      idempotencyKey: "export-2",
    });
    await api.getExport({ exportId: job.exportId });
    await api.signOut({ idempotencyKey: "out-2" });
    await world.api.demo!.signInAs({
      officialId: (await world.api.demo!.listDemoOfficials()).find(
        (o) => o.role === "head_of_licensing",
      )!.id,
      idempotencyKey: "in-2",
    });
    world.fetcher.cookies.set(
      ...(world.server.issueSession("official").split("=") as [string, string]),
    );
    sent.length = 0;
    await api.getExport({ exportId: job.exportId }).catch(() => undefined);
    expect(sent[0]!.headers["if-none-match"]).toBeUndefined();
  });
});
