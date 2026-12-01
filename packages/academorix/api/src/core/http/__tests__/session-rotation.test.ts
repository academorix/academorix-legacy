import { describe, expect, it, vi } from "vitest";

import {
  createHttpClient,
  isFoundingUrl,
  isRotatingUrl,
  isStepUpUrl,
  type HttpAuth,
} from "../client";
import { STEP_UP_CODES, stepUpFetch } from "../step-up";

/*
 * ACA-2769 in the transport: a session a role change marked swaps its token and the request goes
 * again; a member's `step_up_required` opens "Confirm it's you"; a bearer app drops its access JWT
 * after a step-up so the next one carries the proof.
 */

const BASE = "http://api.test";

interface Call {
  url: string;
  method: string;
  authorization: string | undefined;
  credentials: RequestCredentials | undefined;
}

/** Every answer here carries the Set-Cookie the server always sends on these routes (ACA-2769). */
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "set-cookie": "academorix-rotation-none=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
      ...headers,
    },
  });

const refusal = (code: string) =>
  json(
    {
      code: "permission_denied",
      message: "no",
      details: { fields: [{ field: "code", message: code }] },
    },
    403,
  );

const headerOf = (init: RequestInit | undefined, name: string): string | undefined =>
  new Headers(init?.headers).get(name) ?? undefined;

function harness(handler: (c: Call) => Response, auth: HttpAuth = { kind: "cookie" }) {
  const calls: Call[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      authorization: headerOf(init, "authorization"),
      credentials: init?.credentials,
    };
    calls.push(call);
    return handler(call);
  });
  const api = createHttpClient({
    baseURL: `${BASE}/`,
    auth,
    fetch: (input, init) => fetchFn(input, init),
    retry: { sleep: async () => undefined, random: () => 0.5 },
  });
  return { api, calls };
}

const snapshot = {
  account: null,
  tenant: { id: "ten_a", slug: "elite", name: "Elite" },
  memberships: [{ tenant: { id: "ten_a", slug: "elite", name: "Elite" }, personas: [] }],
  scopeConfig: { levels: [] },
  scopes: [],
  grantedPaths: ["t"],
  consoleRole: "owner",
  flags: {},
};

describe("session_rotation_due", () => {
  it("a cookie session rotates once and the same request goes again", async () => {
    let rotated = false;
    const { api, calls } = harness((c) => {
      if (c.url.endsWith("/identity/me/session/rotate")) {
        rotated = true;
        return json({ rotated: true });
      }
      return rotated ? json(snapshot) : refusal("session_rotation_due");
    });
    await expect(api.tenancy()).resolves.toMatchObject({ tenant: { id: "ten_a" } });
    expect(calls).toHaveLength(3);
    expect(calls[1]?.url).toBe(`${BASE}/identity/me/session/rotate`);
    expect(calls[2]?.url).toBe(calls[0]?.url);
    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.credentials).toBe("include");
  });

  it("a bearer app keeps the new token and sends it on the retry", async () => {
    let token = "old";
    const onToken = vi.fn(async (t: string) => {
      token = t;
    });
    const { api, calls } = harness(
      (c) => {
        if (c.url.endsWith("/identity/me/session/rotate"))
          return c.authorization === "Bearer old"
            ? json({ rotated: true, sessionToken: "fresh" })
            : json({ code: "unauthenticated", message: "no" }, 401);
        return c.authorization === "Bearer fresh"
          ? json(snapshot)
          : refusal("session_rotation_due");
      },
      { kind: "bearer", token: async () => token, onToken },
    );
    await expect(api.tenancy()).resolves.toMatchObject({ tenant: { id: "ten_a" } });
    expect(onToken).toHaveBeenCalledWith("fresh");
    expect(calls.map((c) => c.authorization)).toEqual(["Bearer old", "Bearer old", "Bearer fresh"]);
  });

  it("a failed rotation hands the refusal back (no loop)", async () => {
    const { api, calls } = harness((c) =>
      c.url.endsWith("/identity/me/session/rotate")
        ? json({ code: "unauthenticated", message: "no" }, 401)
        : refusal("session_rotation_due"),
    );
    await expect(api.tenancy()).rejects.toBeDefined();
    expect(calls).toHaveLength(2);
  });

  it("another refusal is not a rotation", async () => {
    const { api, calls } = harness(() => refusal("session_locked"));
    await expect(api.tenancy()).rejects.toBeDefined();
    expect(calls.every((c) => !c.url.endsWith("/session/rotate"))).toBe(true);
  });
});

describe("a member's step_up_required", () => {
  it("is a step-up the app confirms, then the same request goes again", async () => {
    expect(STEP_UP_CODES["step_up_required"]).toBe("step_up");
    let confirmed = false;
    const inner = vi.fn(async () => (confirmed ? json({ ok: true }) : refusal("step_up_required")));
    const confirm = vi.fn(async (reason: "step_up" | "locked") => {
      expect(reason).toBe("step_up");
      confirmed = true;
      return true;
    });
    const res = await stepUpFetch(inner, { confirm })(`${BASE}/identity/api-keys`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it("step_up_authenticator_required is never sent to the dialog", async () => {
    const confirm = vi.fn(async () => true);
    const inner = vi.fn(async () => refusal("step_up_authenticator_required"));
    const res = await stepUpFetch(inner, { confirm })(`${BASE}/identity/api-keys`);
    expect(res.status).toBe(403);
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("after a step-up, a bearer app mints a new access JWT", () => {
  it("knows the step-up endpoints", () => {
    expect(isStepUpUrl(`${BASE}/identity/me/step-up`)).toBe(true);
    expect(isStepUpUrl(`${BASE}/identity/me/step-up/passkey/verify`)).toBe(true);
    expect(isStepUpUrl(`${BASE}/identity/me/step-up/code`)).toBe(false);
    expect(isStepUpUrl(`${BASE}/identity/me/step-up/passkey/options`)).toBe(false);
    expect(isStepUpUrl("not a url at all")).toBe(false);
    expect(isRotatingUrl(`${BASE}/identity/switch-tenant`)).toBe(true);
    expect(isRotatingUrl(`${BASE}/identity/me/session/rotate`)).toBe(true);
    expect(isRotatingUrl(`${BASE}/identity/me/step-up`)).toBe(true);
    expect(isRotatingUrl(`${BASE}/identity/api-keys`)).toBe(false);
  });

  it("drops the cached JWT when the step-up answered without a new session token", async () => {
    const invalidate = vi.fn();
    const onToken = vi.fn();
    const { api } = harness(() => json({ confirmedAt: "2026-11-29T10:00:00.000Z" }), {
      kind: "bearer",
      token: async () => "jwt",
      invalidate,
      onToken,
    });
    await api.confirmSecondFactor({ idempotencyKey: "k", code: "123456" });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(onToken).not.toHaveBeenCalled();
  });

  it("keeps the rotated session token instead when the answer carries one", async () => {
    const invalidate = vi.fn();
    const onToken = vi.fn();
    const { api } = harness(
      () => json({ confirmedAt: "2026-11-29T10:00:00.000Z", sessionToken: "next" }),
      { kind: "bearer", token: async () => "old", invalidate, onToken },
    );
    await api.confirmSecondFactor({ idempotencyKey: "k", code: "123456" });
    expect(onToken).toHaveBeenCalledWith("next");
  });
});

/*
 * The founder stays signed in after founding an academy (ACA-2769): the founding endpoints enter
 * the new academy, which replaces the session's token; the answer hands the new one on as a switch
 * does (a bearer app's `sessionToken`, a cookie session's `Set-Cookie` the browser keeps).
 */
describe("founding an academy keeps the founder signed in", () => {
  const founded = {
    tenantId: "ten_new",
    slug: "happy",
    name: "Happy Swim Club",
    plan: { plan: "pro", status: "trialing", daysLeft: 15 },
    conversionEventId: null,
  };
  const create = (api: ReturnType<typeof harness>["api"]) =>
    api.createAcademy({
      idempotencyKey: "k",
      name: "Happy Swim Club",
      sports: ["swimming"],
      country: "AE",
      language: "en",
      slug: "happy",
    });

  it("knows the founding endpoints (and nothing next to them)", () => {
    expect(isFoundingUrl(`${BASE}/signup/academy`)).toBe(true);
    expect(isFoundingUrl(`${BASE}/academies`)).toBe(true);
    expect(isFoundingUrl(`${BASE}/organizations/org_1/academies`)).toBe(true);
    expect(isFoundingUrl(`${BASE}/api/signup/academy`)).toBe(true);
    expect(isFoundingUrl(`${BASE}/organizations/org_1/academies/move`)).toBe(false);
    expect(isFoundingUrl(`${BASE}/signup/academy/extra`)).toBe(false);
    expect(isFoundingUrl(`${BASE}/signup/slug-availability`)).toBe(false);
    expect(isRotatingUrl(`${BASE}/signup/academy`)).toBe(true);
  });

  it("the phone app (bearer) keeps the new token and its next request carries it", async () => {
    let token = "old";
    const onToken = vi.fn(async (t: string) => {
      token = t;
    });
    const { api, calls } = harness(
      (c) => {
        if (c.url.endsWith("/signup/academy"))
          return c.authorization === "Bearer old"
            ? json({ ...founded, sessionToken: "fresh" })
            : json({ code: "unauthenticated", message: "no" }, 401);
        // The old token is refused once the founding replaced it.
        return c.authorization === "Bearer fresh"
          ? json(snapshot)
          : json({ code: "unauthenticated", message: "no" }, 401);
      },
      { kind: "bearer", token: async () => token, onToken },
    );
    const created = await create(api);
    expect(created).toMatchObject({ tenantId: "ten_new" });
    // The token went to the token store only, never into the screen's result.
    expect(JSON.stringify(created)).not.toContain("fresh");
    expect(onToken).toHaveBeenCalledTimes(1);
    expect(onToken).toHaveBeenCalledWith("fresh");
    await expect(api.tenancy()).resolves.toMatchObject({ tenant: { id: "ten_a" } });
    expect(calls.map((c) => c.authorization)).toEqual(["Bearer old", "Bearer fresh"]);
  });

  it("the console (cookie) sends its cookie and reads no token from the body", async () => {
    const { api, calls } = harness(() => json(founded));
    await expect(create(api)).resolves.toMatchObject({ tenantId: "ten_new" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.credentials).toBe("include");
    expect(calls[0]?.authorization).toBeUndefined();
  });

  it("with rotation off (no token in the answer) the bearer app keeps the token it had", async () => {
    const onToken = vi.fn();
    const { api, calls } = harness(() => json(founded), {
      kind: "bearer",
      token: async () => "old",
      onToken,
    });
    await expect(create(api)).resolves.toMatchObject({ tenantId: "ten_new" });
    expect(onToken).not.toHaveBeenCalled();
    expect(calls.map((c) => c.authorization)).toEqual(["Bearer old"]);
  });

  it("a refused founding hands over no token, even if its body names one", async () => {
    const onToken = vi.fn();
    const { api } = harness(
      () => json({ code: "already_exists", message: "taken", sessionToken: "leaked" }, 409),
      { kind: "bearer", token: async () => "old", onToken },
    );
    await expect(create(api)).rejects.toBeDefined();
    expect(onToken).not.toHaveBeenCalled();
  });
});
