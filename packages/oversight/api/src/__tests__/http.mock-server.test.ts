import { describe, expect, it } from "vitest";

import { START, key, makeAuth } from "../testing/auth-test-kit";
import { ApiError, apiErrorFromWire, isApiError, type OversightApi } from "../index";
import {
  createMockFetch,
  createMockServer,
  type MockFetch,
  type MockResponse,
} from "../core/http/mock-server";
import {
  OFFICIAL_COOKIE,
  PORTAL_COOKIE,
  pathFor,
  routeFor,
  type OversightMethod,
} from "../core/http/routes";

/*
 * The mock server answers the HTTP form of the contract from the fixture. These tests make a
 * representative request for every domain through `createMockFetch`, built from the route table
 * the way the HTTP adapter will build it, and expect the very answer the fixture gives when it is
 * called directly; then the wire protocol: the error envelope and its status map, the CSRF header,
 * `Idempotency-Key`, `If-Match`, `Retry-After`, `202` for a held write and the session cookies.
 */

type Input = Record<string, unknown>;

/** What the adapter will send for a call: the route table says where each field of the input goes. */
function requestFor(method: OversightMethod, input: Input = {}) {
  const route = routeFor(method);
  const url = new URL(pathFor(method, input), "http://oversight.mock");
  for (const q of route.query) {
    const v = input[q];
    if (v === undefined) continue;
    for (const item of Array.isArray(v) ? v : [v]) url.searchParams.append(q, String(item));
  }
  const headers: Record<string, string> = {};
  let body: string | undefined;
  if (route.verb !== "GET") {
    headers["X-Oversight-Request"] = "1";
    headers["Content-Type"] = "application/json";
    const picked: Input =
      route.body === "whole"
        ? { ...input }
        : Object.fromEntries(
            route.body.filter((f) => input[f] !== undefined).map((f) => [f, input[f]]),
          );
    delete picked["idempotencyKey"];
    if (route.body !== "whole" ? route.body.length : true) body = JSON.stringify(picked);
  }
  if (route.idempotent && typeof input["idempotencyKey"] === "string")
    headers["Idempotency-Key"] = input["idempotencyKey"];
  return { url: url.pathname + url.search, init: { method: route.verb, headers, body } };
}

const plain = (value: unknown) =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

function make(authorityId = "auth_nysa", options: { approvalsEnforced?: boolean } = {}) {
  const t = makeAuth(authorityId, options);
  const server = createMockServer({ api: t.api });
  const fetcher: MockFetch = createMockFetch({ server });
  const send = (
    method: OversightMethod,
    input: Input = {},
    headers: Record<string, string> = {},
  ) => {
    const r = requestFor(method, input);
    return fetcher(r.url, { ...r.init, headers: { ...r.init.headers, ...headers } });
  };
  /** The answer's JSON, after asserting the status. */
  const ok = async (method: OversightMethod, input: Input = {}, status?: number) => {
    const res = await send(method, input);
    const text = await res.text();
    expect(res.status, `${method}: ${text.slice(0, 200)}`).toBe(status ?? routeFor(method).success);
    return text ? (JSON.parse(text) as unknown) : undefined;
  };
  /** Signs in through the demo (no HTTP step) and opens the HTTP session of the same person. */
  const signIn = async (role: string) => {
    await t.signInAs(role);
    fetcher.cookies.clear();
    const cookie = server.issueSession("official");
    const [name, value] = cookie.split("=") as [string, string];
    fetcher.cookies.set(name, value);
  };
  return { ...t, server, fetcher, send, ok, signIn };
}

const errorOf = async (res: Response) => {
  const body = (await res.json()) as unknown;
  return apiErrorFromWire(res.status, body, res.headers);
};

describe("mock server: the same answers as the fixture, domain by domain", () => {
  it("answers the public reads without a session", async () => {
    const t = make();
    for (const [method, input] of [
      ["getSignInContext", { host: "localhost" }],
      ["getRegisterContext", {}],
      ["searchRegister", { limit: 5 }],
      ["getPortalApiGuide", {}],
      ["getBetaAccess", {}],
      ["getSignInHelp", {}],
    ] as [OversightMethod, Input][]) {
      const direct = await (t.api[method] as (i?: unknown) => Promise<unknown>)(input);
      expect(await t.ok(method, input), method).toEqual(plain(direct));
    }
  });

  it("answers an official's reads as the fixture does, one or more from each domain", async () => {
    const t = make();
    await t.signIn("head_of_licensing");
    const academies = await t.api.listAcademies({ limit: 3 });
    const academyId = academies.items[0]!.academy.id;
    const second = academies.items[1]!.academy.id;
    const cases = await t.api.listCases({ limit: 5 });
    const caseId = cases.items[0]!.id;
    const reports = await t.api.listReports();
    const reportId = [...reports.composed, ...reports.groups.flatMap((g) => g.reports)][0]!.id;
    const packs = await t.api.listStandardPacks();
    const requests = await t.api.listRequests({ limit: 5 });
    const evidence = await t.api.listEvidence({ limit: 5 });
    const alerts = await t.api.listAlerts({ limit: 5 });
    const answered = new Set<string>();
    const calls: [OversightMethod, Input][] = [
      ["getSession", {}],
      ["listMySessions", {}],
      ["getLiveStatus", {}],
      ["listChanges", { limit: 5 }],
      ["getWall", {}],
      ["getOverview", {}],
      ["getNational", {}],
      ["getMapAcademies", {}],
      ["getHeatmap", { metric: "participation" }],
      ["getGisRules", {}],
      ["getEntity", { kind: "academy", id: academyId }],
      ["listAcademies", { limit: 3 }],
      ["getAcademy", { academyId }],
      ["getScorecard", { academyId }],
      ["getCompare", { academyIds: [academyId, second] }],
      ["getRegisterSummary", {}],
      ["listApplications", { limit: 5 }],
      ["listInspections", { from: "2026-11-01", to: "2026-11-30" }],
      ["getRiskList", {}],
      ["listCorrectiveActions", { limit: 5 }],
      ["listCases", { limit: 5 }],
      ["getCase", { caseId }],
      ["getEnforcementLadder", {}],
      ["getSafeguarding", {}],
      ["getParticipation", {}],
      ["listReports", {}],
      ["getReport", { reportId }],
      ["listRequests", { limit: 5 }],
      ["getRequestOptions", {}],
      ["getAssistant", {}],
      ["getFirstRun", {}],
      ["listStandardPacks", {}],
      ["getStandardPack", { packId: packs.packs[0]!.id }],
      ["getRulebook", {}],
      ["listEvidence", { limit: 5 }],
      ["getAccess", {}],
      ["listApprovals", {}],
      ["listAuditEntries", { limit: 5 }],
      ["getSignInSettings", {}],
      ["listApiKeys", {}],
      ["listAlerts", { limit: 5 }],
      ["getAcademyDocuments", { academyId }],
    ];
    expect(requests.total).toBeGreaterThanOrEqual(0);
    expect(evidence.total).toBeGreaterThanOrEqual(0);
    expect(alerts.total).toBeGreaterThanOrEqual(0);
    const refusals: { method: string; http: string; direct: string }[] = [];
    for (const [method, input] of calls) {
      const run = () =>
        (t.api[method] as (i?: unknown) => Promise<unknown>)(
          Object.keys(input).length ? input : undefined,
        );
      let direct: unknown;
      let refused: ApiError | undefined;
      try {
        direct = await run();
      } catch (error) {
        if (!isApiError(error)) throw error;
        refused = error;
      }
      const res = await t.send(method, input);
      if (refused) {
        // A section this role lacks answers the same way over HTTP.
        refusals.push({ method, http: (await errorOf(res)).code, direct: refused.code });
        continue;
      }
      expect(res.status, method).toBe(200);
      expect(await res.json(), method).toEqual(plain(direct));
      answered.add(method);
    }
    expect(refusals.filter((r) => r.http !== r.direct)).toEqual([]);
    // Most of the calls are answered, not refused: the sample official sees what the role includes.
    expect(answered.size, [...answered].join(",")).toBeGreaterThanOrEqual(30);
  });

  it("answers the call desk to the call centre and the field app to an inspector", async () => {
    const desk = make();
    await desk.signIn("call_centre");
    expect(await desk.ok("getCallDesk")).toEqual(plain(await desk.api.getCallDesk()));
    const field = make();
    await field.signIn("inspector");
    expect(await field.ok("getInspectorHome")).toEqual(plain(await field.api.getInspectorHome()));
  });

  it("answers the academy side on the portal cookie, and refuses an official's", async () => {
    const t = make();
    const demo = t.api.demo!;
    const viewers = await demo.listAcademyViewers();
    await demo.signInAsAcademy({
      academyId: viewers[0]!.academyId,
      role: "owner",
      idempotencyKey: key(),
    });
    const portal = t.server.issueSession("portal");
    const [name, value] = portal.split("=") as [string, string];
    t.fetcher.cookies.set(name, value);
    expect(await t.ok("getAcademySide")).toEqual(plain(await t.api.getAcademySide()));
    t.fetcher.cookies.clear();
    t.fetcher.cookies.set(OFFICIAL_COOKIE, t.server.issueSession("official").split("=")[1]!);
    expect((await t.send("getAcademySide")).status).toBe(401);
  });
});

describe("mock server: writes", () => {
  it("answers a write with the status of its route and replays on the same key", async () => {
    const t = make();
    await t.signIn("chairman");
    const reports = await t.api.listReports();
    const reportId = [...reports.composed, ...reports.groups.flatMap((g) => g.reports)][0]!.id;
    const input = { reportId, starred: true, idempotencyKey: key() };
    const first = await t.send("setReportStarred", input);
    expect(first.status).toBe(200);
    expect(first.headers.get("Idempotency-Replayed")).toBeNull();
    const firstBody = await first.json();
    const again = await t.send("setReportStarred", input);
    expect(again.status).toBe(200);
    expect(again.headers.get("Idempotency-Replayed")).toBe("true");
    expect(await again.json()).toEqual(firstBody);
    expect(await t.api.setReportStarred({ ...input })).toEqual(plain(firstBody));
  });

  it("answers 201 for a made record and 204 with no body for a sign-out that answers nothing", async () => {
    const t = make();
    await t.signIn("head_of_licensing");
    const academies = await t.api.listAcademies({ limit: 1 });
    const academyId = academies.items[0]!.academy.id;
    const created = await t.send("addAcademyNote", {
      academyId,
      note: "Reviewed the visit plan with the office.",
      idempotencyKey: key(),
    });
    expect(created.status).toBe(201);
    const out = await t.send("signOut", { idempotencyKey: key() });
    expect(out.status).toBe(204);
    expect(await out.text()).toBe("");
    expect(t.fetcher.cookies.has(OFFICIAL_COOKIE)).toBe(false);
    expect((await t.send("getSession")).status).toBe(401);
  });

  it("sets the session cookie on a sign-in and uses it afterwards", async () => {
    const t = make();
    const context = await t.api.getSignInContext({ host: "localhost" });
    expect((await t.send("getSession")).status).toBe(401);
    const res = await t.send("startSignIn", {
      method: context.methods!.sso[0]!.key,
      idempotencyKey: key(),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Set-Cookie")).toContain(`${OFFICIAL_COOKIE}=`);
    expect(res.headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(t.fetcher.cookies.has(OFFICIAL_COOKIE)).toBe(true);
    expect((await t.send("getSession")).status).toBe(200);
    expect(t.fetcher.cookies.has(PORTAL_COOKIE)).toBe(false);
  });

  it("holds a governed write for approval with a 202 and applies nothing", async () => {
    const t = make("auth_nysa", { approvalsEnforced: true });
    await t.signIn("head_of_licensing");
    const chairman = (await t.api.demo!.listDemoOfficials()).find((o) => o.role === "chairman")!;
    let caseId = "";
    for (const c of (await t.api.listCases({ limit: 100 })).items) {
      const v = await t.api.getCase({ caseId: c.id });
      if (v.nextSteps.includes("measure") && v.pendingSteps.length === 0) {
        caseId = v.id;
        break;
      }
    }
    expect(caseId).not.toBe("");
    const res = await t.send("issueCaseStep", {
      caseId,
      kind: "measure",
      reason: "The measure follows the corrective period that ended without a reply.",
      measure: { kind: "pause_new_members", until: "2027-02-01" },
      secondApproverId: chairman.id,
      idempotencyKey: key(),
    });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ outcome: "pending_approval" });
    expect((await t.api.getCase({ caseId })).pendingSteps).toHaveLength(1);
  });

  it("answers 202 for an export job to poll", async () => {
    const t = make();
    await t.signIn("head_of_licensing");
    const res = await t.send("requestExport", {
      surface: "export_register",
      format: "csv",
      idempotencyKey: key(),
    });
    expect(res.status).toBe(202);
    const job = (await res.json()) as { exportId: string };
    expect(job.exportId).toBeTruthy();
    expect(await t.ok("getExport", { exportId: job.exportId })).toMatchObject({
      exportId: job.exportId,
    });
  });
});

describe("mock server: the wire protocol", () => {
  it("answers 401 with no session and an unknown route with 404", async () => {
    const t = make();
    const res = await t.send("getWall");
    expect(res.status).toBe(401);
    const e = await errorOf(res);
    expect(e.code).toBe("unauthenticated");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
    const none = await t.fetcher("/oversight/nothing-here");
    expect(none.status).toBe(404);
  });

  it("echoes X-Request-Id on success and in the error body", async () => {
    const t = make();
    await t.signIn("chairman");
    const ok = await t.fetcher("/oversight/session", { headers: { "X-Request-Id": "abc-123" } });
    expect(ok.headers.get("X-Request-Id")).toBe("abc-123");
    const bad = await t.fetcher("/oversight/academies/nobody", {
      headers: { "X-Request-Id": "abc-124" },
    });
    expect(bad.status).toBe(404);
    // The platform's body: `details.requestId` repeats the header.
    expect(((await bad.json()) as { details: { requestId: string } }).details.requestId).toBe(
      "abc-124",
    );
    expect(bad.headers.get("X-Request-Id")).toBe("abc-124");
  });

  it("ignores X-Tenant-Hint and X-Scope-Path: the authority and the reach come from the session (two-tab rule)", async () => {
    // backend-brief 5: an authority is a realm, not a tenant. A second tab (or a script) that sends the
    // hint headers of the academy apps must get the very answer of a request without them.
    const t = make();
    await t.signIn("chairman");
    const hints = { "X-Tenant-Hint": "tnt_other_academy", "X-Scope-Path": "/other/branch" };
    for (const [method, input] of [
      ["getSession", {}],
      ["getNational", {}],
      ["listAcademies", { limit: 3 }],
    ] as [OversightMethod, Input][]) {
      const plainRes = await t.send(method, input);
      const hinted = await t.send(method, input, hints);
      expect(hinted.status, method).toBe(plainRes.status);
      expect(await hinted.json(), method).toEqual(await plainRes.json());
    }
    // A write: the hints change neither the CSRF check nor the status.
    const write = await t.fetcher("/auth/revoke-other-sessions", {
      method: "POST",
      headers: { ...hints, "Idempotency-Key": key() },
    });
    expect(write.status).toBe(403);
    expect(await errorOf(write)).toMatchObject({ code: "permission_denied", reason: "csrf" });
  });

  it("answers 403 reason csrf for a write without the custom header", async () => {
    const t = make();
    await t.signIn("chairman");
    const res = await t.fetcher("/auth/revoke-other-sessions", {
      method: "POST",
      headers: { "Idempotency-Key": key() },
    });
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toMatchObject({ code: "permission_denied", reason: "csrf" });
  });

  it("answers 403 for a role the call does not include", async () => {
    const t = make();
    await t.signIn("inspector");
    const res = await t.send("getNational");
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe("permission_denied");
  });

  it("answers 404 for an id outside the world, the same as one that does not exist", async () => {
    const t = make();
    await t.signIn("chairman");
    const res = await t.send("getCase", { caseId: "CC-0000-000" });
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe("not_found");
  });

  it("answers 400 with details for a person in free text", async () => {
    const t = make();
    await t.signIn("head_of_licensing");
    const academyId = (await t.api.listAcademies({ limit: 1 })).items[0]!.academy.id;
    const res = await t.send("addAcademyNote", {
      academyId,
      note: "Ask the coach on coach.name@example.org about it.",
      idempotencyKey: key(),
    });
    expect(res.status).toBe(400);
    const e = await errorOf(res);
    expect(e.code).toBe("invalid_argument");
    expect(e.reason).toBe("person_in_text");
    expect(e.details.length).toBeGreaterThan(0);
  });

  it("answers 400 for a missing Idempotency-Key, an unknown field and an unknown query", async () => {
    const t = make();
    await t.signIn("chairman");
    const noKey = await t.fetcher("/auth/revoke-other-sessions", {
      method: "POST",
      headers: { "X-Oversight-Request": "1" },
    });
    expect(noKey.status).toBe(400);
    expect((await errorOf(noKey)).details[0]).toMatchObject({ field: "Idempotency-Key" });
    const extra = await t.fetcher("/oversight/alerts/alr_1/acknowledge", {
      method: "POST",
      headers: {
        "X-Oversight-Request": "1",
        "Idempotency-Key": key(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ surprise: true }),
    });
    expect(extra.status).toBe(400);
    expect((await errorOf(extra)).details[0]).toMatchObject({ field: "surprise" });
    const query = await t.fetcher("/oversight/academies?colour=red");
    expect(query.status).toBe(400);
  });

  it("answers 400 failed_precondition (Encore's status for it) when a key is reused with another request", async () => {
    const t = make();
    await t.signIn("chairman");
    const reports = await t.api.listReports();
    const ids = [...reports.composed, ...reports.groups.flatMap((g) => g.reports)].map((r) => r.id);
    const k = key();
    expect(
      (await t.send("setReportStarred", { reportId: ids[0], starred: true, idempotencyKey: k }))
        .status,
    ).toBe(200);
    const res = await t.send("setReportStarred", {
      reportId: ids[1],
      starred: true,
      idempotencyKey: k,
    });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toMatchObject({
      code: "failed_precondition",
      reason: "idempotency_key_reused",
    });
  });

  describe("a stale revision", () => {
    async function staleRule(t: ReturnType<typeof make>) {
      await t.signIn("head_of_licensing");
      const view = await t.api.getAlertRules();
      const rule = view.rules.find((r) => r.threshold && !r.locked?.statutory) ?? view.rules[0]!;
      const th = rule.threshold!;
      const base = {
        ruleId: rule.ruleId,
        enabled: rule.enabled,
        audience: [...rule.audience],
      };
      // Move the revision on (a new threshold), then send the one the screen was showing.
      const moved = th.value + th.step <= th.max ? th.value + th.step : th.value - th.step;
      await t.api.saveAlertRule({
        ...base,
        threshold: moved,
        revision: rule.revision,
        idempotencyKey: key(),
      });
      return { rule, input: { ...base, threshold: th.value } };
    }

    it("is 409 aborted stale_revision when the revision is in the body", async () => {
      const t = make();
      const { rule, input } = await staleRule(t);
      const res = await t.send("saveAlertRule", {
        ...input,
        revision: rule.revision,
        idempotencyKey: key(),
      });
      expect(res.status).toBe(409);
      expect(await errorOf(res)).toMatchObject({ code: "aborted", reason: "stale_revision" });
    });

    it("is 409 aborted stale_revision when If-Match is what failed (an Encore endpoint cannot answer 412)", async () => {
      const t = make();
      const { rule, input } = await staleRule(t);
      const r = requestFor("saveAlertRule", { ...input, idempotencyKey: key() });
      const res = await t.fetcher(r.url, {
        ...r.init,
        headers: { ...r.init.headers, "If-Match": rule.revision },
      });
      expect(res.status).toBe(409);
      expect(await errorOf(res)).toMatchObject({ code: "aborted", reason: "stale_revision" });
    });
  });

  it("answers 429 with Retry-After and 503 with Retry-After from a failure asked for", async () => {
    const t = make();
    await t.signIn("chairman");
    t.server.inject(
      "getWall",
      new ApiError("resource_exhausted", "Slow down.", [], "rate_limit", undefined, 7),
    );
    const limited = await t.send("getWall");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("7");
    const e = await errorOf(limited);
    expect(e).toMatchObject({ code: "resource_exhausted", retryAfterSeconds: 7 });
    t.server.inject(
      "getWall",
      new ApiError("unavailable", "Try later.", [], undefined, undefined, 2),
    );
    const down = await t.send("getWall");
    expect(down.status).toBe(503);
    expect(down.headers.get("Retry-After")).toBe("2");
    // Once spent, the call works again.
    expect((await t.send("getWall")).status).toBe(200);
  });

  it("answers 429 with Retry-After past six Assistant starts a minute, as the fixture does", async () => {
    const t = make();
    await t.signIn("head_of_licensing");
    const statuses: number[] = [];
    let limited: Response | undefined;
    for (let i = 0; i < 8; i += 1) {
      const res = await t.send("startAssistantRun", {
        question: { questionId: "licences_expiring" },
        idempotencyKey: key(),
      });
      statuses.push(res.status);
      if (res.status === 429) limited ??= res;
    }
    expect(statuses.slice(0, 6)).toEqual([202, 202, 202, 202, 202, 202]);
    expect(statuses.slice(6)).toEqual([429, 429]);
    expect(await errorOf(limited!)).toMatchObject({
      code: "resource_exhausted",
      reason: "assistant_rate_limit",
    });
    expect(Number(limited!.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("sends a union input as the whole body", async () => {
    const t = make();
    await t.signIn("head_of_licensing");
    const res = await t.send("askAssistant", {
      text: "How many licences expire this month?",
      idempotencyKey: key(),
    });
    expect([200, 400]).toContain(res.status);
    expect(res.status).not.toBe(404);
  });

  it("turns an aborted fetch into an AbortError and keeps the server alive", async () => {
    const t = make();
    await t.signIn("chairman");
    const controller = new AbortController();
    controller.abort();
    await expect(
      t.fetcher("/oversight/session", { signal: controller.signal }),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect((await t.send("getSession")).status).toBe(200);
  });

  it("maps every status the spec lists back to the same typed error with apiErrorFromWire", async () => {
    const t = make();
    await t.signIn("chairman");
    const list: [ApiError, number][] = [
      [new ApiError("unauthenticated", "x", [], "session_idle"), 401],
      [new ApiError("permission_denied", "x"), 403],
      [new ApiError("not_found", "x"), 404],
      [new ApiError("invalid_argument", "x", [{ field: "q", message: "m" }]), 400],
      [new ApiError("failed_precondition", "x", [], "wrong_status"), 400],
      [new ApiError("aborted", "x", [], "stale_revision"), 409],
      [new ApiError("resource_exhausted", "x", [], undefined, undefined, 1), 429],
      [new ApiError("unavailable", "x"), 503],
    ];
    for (const [error, status] of list) {
      t.server.inject("getFirstRun", error);
      const res = await t.send("getFirstRun");
      expect(res.status).toBe(status);
      const back = await errorOf(res);
      expect(back.code).toBe(error.code);
      expect(back.reason).toBe(error.reason);
      expect(isApiError(back)).toBe(true);
    }
  });
});

describe("mock server: a handler with no fetch", () => {
  it("is a pure function of the request: the same answer through handleRequest", async () => {
    const t = make();
    await t.signIn("chairman");
    const cookie = t.server.issueSession("official");
    const res: MockResponse = await t.server.handleRequest({
      verb: "GET",
      path: "/oversight/academies",
      query: { limit: "2", sport: "football" },
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(plain(await t.api.listAcademies({ limit: 2, sport: "football" })));
    expect(res.headers["Content-Type"]).toBe("application/json");
  });

  it("starts from a clock a test owns", () => {
    expect(START).toBeGreaterThan(0);
    const api: OversightApi = make().api;
    expect(typeof api.getSession).toBe("function");
  });
});
