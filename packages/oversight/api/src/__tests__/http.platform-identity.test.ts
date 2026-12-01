import { describe, expect, it, vi } from "vitest";

import { reasonOfCode } from "../core/reason-codes";
import { createHttpOversightApi } from "../core/http/adapter";
import {
  invitationFromWire,
  principalFromWire,
  securityEventsFromWire,
  signInContextFromWire,
  stepUpFromWire,
} from "../core/http/identity-wire";
import { type ApiError, isApiError, isUnauthenticated, sessionEndReason } from "../index";

/*
 * The sign-in session's services (identity, tenancy) answer in their own shapes. The bodies below are
 * what the local instance of that branch answered on 16 Nov 2026 (`GET /public/sign-in/context`,
 * `GET /identity/authority/me`, `GET /authority/security-events`, `POST /public/authority/invitations/lookup`,
 * `POST /identity/me/step-up`, a 401 and a 400), read into the contract (`http/identity-wire.ts`).
 */

const CONTEXT = {
  realm: {
    kind: "authority",
    name: "National Youth Sports Authority",
    shortName: "NYSA",
    surface: "officials",
  },
  languages: ["en", "ar"],
  outcome: "found",
  defaultLocale: "en",
  legal: { privacyUrl: null, termsUrl: "https://nysa.example/terms" },
  environment: "beta",
  discovery: false,
  brand: { accent: "#1f6feb", logoDarkUrl: null, logoUrl: null },
  host: "oversight.nysa.localhost",
  methods: { allowed: ["passkey"], required: null, sso: [] },
  copy: { heading: null, welcome: null },
};
const UNKNOWN_HOST = { realm: null, languages: [], outcome: "unknown_host", defaultLocale: null };
const CHAIR = {
  principal: {
    admin: true,
    allReach: true,
    areaIDs: [],
    authorityID: "aut_01m7j8jn98eqqbqg4yj800t2tz",
    officeIDs: [],
    role: "chairman",
    sports: null,
  },
};
const INSPECTOR = {
  principal: {
    admin: false,
    allReach: false,
    areaIDs: [],
    authorityID: "aut_01m7j8jn98eqqbqg4yj800t2tz",
    officeIDs: ["office-north"],
    role: "inspector",
    sports: null,
  },
};
const ENDED = {
  code: "unauthenticated",
  message: "the session ended; sign in again",
  details: { fields: [{ field: "code", message: "identity_session_ended" }] },
};
const NO_SESSION = {
  code: "unauthenticated",
  message: "invalid or missing credentials",
  details: { fields: [{ field: "code", message: "identity_invalid_or_missing_credentials" }] },
};

describe("the platform's answers read into the contract", () => {
  it("the sign-in context: plain names become localized text, nulls get their defaults", () => {
    const c = signInContextFromWire(CONTEXT);
    if (c.outcome !== "found") throw new Error("found");
    expect(c.realm).toEqual({
      kind: "authority",
      name: { en: "National Youth Sports Authority" },
      shortName: "NYSA",
      surface: "officials",
    });
    expect(c.brand).toEqual({ accent: "#1f6feb", logoUrl: null, logoDarkUrl: null });
    expect(c.copy).toEqual({ heading: { en: "" }, welcome: { en: "" } });
    expect(c.languages).toEqual(["en", "ar"]);
    expect(c.defaultLocale).toBe("en");
    expect(c.methods).toEqual({ allowed: ["passkey"], required: null, sso: [] });
    expect(c.legal).toEqual([
      { key: "terms", label: { en: "Terms" }, url: "https://nysa.example/terms" },
    ]);
    expect(c.environment).toBe("beta");
    expect(c.host).toBe("oversight.nysa.localhost");
  });
  it("an unknown host, and a host of another kind of realm, are `unknown_host` with everything null", () => {
    for (const body of [
      UNKNOWN_HOST,
      { ...CONTEXT, realm: { ...CONTEXT.realm, kind: "organization" } },
      null,
      "x",
    ]) {
      const c = signInContextFromWire(body);
      expect(c).toMatchObject({
        outcome: "unknown_host",
        realm: null,
        brand: null,
        methods: null,
        host: null,
      });
    }
  });
  it("single sign-on buttons keep their key, label and protocol only", () => {
    const c = signInContextFromWire({
      ...CONTEXT,
      methods: {
        allowed: ["sso", "passkey", "password"],
        required: ["sso"],
        sso: [{ key: "okta", label: "Okta", protocol: "oidc", issuer: "https://leak.example" }],
      },
    });
    if (c.outcome !== "found") throw new Error("found");
    expect(c.methods.allowed).toEqual(["sso", "passkey"]);
    expect(c.methods.required).toEqual(["sso"]);
    expect(c.methods.sso).toEqual([{ key: "okta", label: { en: "Okta" }, protocol: "oidc" }]);
  });
  it("the principal: ids and reach, with the realm", () => {
    expect(principalFromWire(CHAIR)).toEqual({
      principal: "authority",
      authority: {
        authorityId: "aut_01m7j8jn98eqqbqg4yj800t2tz",
        role: "chairman",
        admin: true,
        allReach: true,
        officeIds: [],
        areaIds: [],
        sports: null,
      },
      realm: { kind: "authority", id: "aut_01m7j8jn98eqqbqg4yj800t2tz" },
    });
    const i = principalFromWire(INSPECTOR);
    expect(i.authority).toMatchObject({
      role: "inspector",
      admin: false,
      allReach: false,
      officeIds: ["office-north"],
    });
  });
  it("the security log: an id is made, the actor is an id only, the reason and counts are kept", () => {
    const out = securityEventsFromWire({
      events: [
        {
          action: "session.ended_by_policy",
          actorId: null,
          at: "2026-11-16T13:26:15.883Z",
          details: { reason: "method" },
          realmKind: "authority",
          subjectId: "usr_x",
        },
        {
          action: "authority.member.joined",
          actorId: "usr_y",
          at: "2026-11-16T13:00:00.000Z",
          details: { joiners: 2, role: "inspector" },
          realmKind: "authority",
          subjectId: "usr_y",
        },
        { nonsense: true },
      ],
    });
    expect(out.items).toHaveLength(2);
    // The wire does not page: one page, its length is the total, and no cursor is made up.
    expect(out.total).toBe(2);
    expect(out.nextCursor).toBeUndefined();
    expect(out.items[0]).toMatchObject({
      action: "session.ended_by_policy",
      actor: null,
      reason: "method",
    });
    expect(out.items[1]).toMatchObject({ actor: { id: "usr_y" }, counts: { joiners: 2 } });
    expect(out.items[1]!.actor).not.toHaveProperty("role");
    expect(new Set(out.items.map((e) => e.id)).size).toBe(2);
  });
  it("an invitation: open and expired carry the authority, used and unknown nothing", () => {
    expect(
      invitationFromWire({
        authority: null,
        emailDomain: null,
        state: "unknown",
        expiresAt: null,
        role: null,
      }),
    ).toEqual({ state: "unknown" });
    expect(
      invitationFromWire({
        state: "used",
        authority: { shortName: "NYSA", name: "N" },
        role: null,
        emailDomain: null,
        expiresAt: null,
      }),
    ).toEqual({ state: "used" });
    const open = invitationFromWire({
      state: "open",
      authority: { shortName: "NYSA", name: "National" },
      role: "inspector",
      emailDomain: "nysa.example",
      expiresAt: "2026-11-30T00:00:00.000Z",
    });
    expect(open).toMatchObject({
      state: "open",
      role: "inspector",
      emailDomain: "nysa.example",
      expiresAt: "2026-11-30T00:00:00.000Z",
    });
    if (open.state !== "open") throw new Error("open");
    expect(open.authority).toMatchObject({
      shortName: "NYSA",
      name: { en: "National" },
      brand: { published: false },
    });
    expect(invitationFromWire({ state: "expired", authority: null })).toEqual({ state: "unknown" });
  });
  it("a confirmed step-up counts for the default window from the time the API gave", () => {
    expect(stepUpFromWire({ confirmedAt: "2026-11-16T13:00:00.000Z" })).toEqual({
      outcome: "elevated",
      authLevel: "elevated",
      stepUpUntil: "2026-11-16T13:10:00.000Z",
    });
  });
  it("the identity service's codes are the words the screens switch on", () => {
    expect(reasonOfCode("identity_session_ended")).toBe("session_expired");
    expect(reasonOfCode("identity_step_up_bad_code")).toBe("wrong_code");
    expect(reasonOfCode("identity_step_up_no_factor")).toBe("no_second_factor");
    expect(reasonOfCode("identity_invalid_or_missing_credentials")).toBeUndefined();
    expect(reasonOfCode("realm_second_factor_required")).toBe("second_factor_required");
    expect(reasonOfCode("principal_not_allowed")).toBe("principal_not_allowed");
    expect(reasonOfCode("step_up_required")).toBe("reauth_required");
  });
});

/** A `fetch` that records the paths it was asked for and answers from a table. */
function service(answers: Record<string, () => Response>) {
  const seen: { path: string; method: string; headers: Headers }[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://page.test");
    seen.push({
      path: url.pathname,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
    });
    const make = answers[url.pathname];
    return make ? make() : new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { f, seen };
}
const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });

describe("per-service routing", () => {
  it("sends each route to its service's fetch, tenancy with identity, on the same paths", async () => {
    const oversight = service({ "/api/oversight/session": json({ ok: true }) });
    const identity = service({
      "/api/identity/authority/me": json(CHAIR),
      "/api/public/sign-in/context": json(CONTEXT),
    });
    const api = createHttpOversightApi({
      services: { oversight: oversight.f, identity: identity.f },
      platformIdentity: true,
    });
    await api.getAuthorityPrincipal();
    await api.getSignInContext({ host: "oversight.nysa.localhost" });
    await api.getSession();
    expect(identity.seen.map((s) => s.path)).toEqual([
      "/api/identity/authority/me",
      "/api/public/sign-in/context",
    ]);
    expect(oversight.seen.map((s) => s.path)).toEqual(["/api/oversight/session"]);
  });
  it("a service with no fetch of its own uses the plain one", async () => {
    const plain = service({ "/api/identity/authority/me": json(CHAIR) });
    const oversight = service({});
    const api = createHttpOversightApi({ fetch: plain.f, services: { oversight: oversight.f } });
    await api.getAuthorityPrincipal();
    expect(plain.seen).toHaveLength(1);
    expect(oversight.seen).toHaveLength(0);
  });
  it("without platformIdentity the bodies pass through untouched (the mock server speaks the contract)", async () => {
    const identity = service({ "/api/identity/authority/me": json(CHAIR) });
    const api = createHttpOversightApi({ fetch: identity.f });
    expect(await api.getAuthorityPrincipal()).toEqual(CHAIR);
  });
});

describe("the session, first asked of the identity service", () => {
  const make = (me: () => Response) => {
    const oversight = service({ "/api/oversight/session": json({ composite: true }) });
    const identity = service({ "/api/identity/authority/me": me });
    const onUnauthenticated = vi.fn();
    const api = createHttpOversightApi({
      services: { oversight: oversight.f, identity: identity.f },
      platformIdentity: true,
      principalFirst: true,
      onUnauthenticated,
      retry: false,
    });
    return { api, oversight, identity, onUnauthenticated };
  };
  it("a live session asks the principal, then the composite", async () => {
    const { api, oversight, identity } = make(json(CHAIR));
    expect(await api.getSession()).toEqual({ composite: true });
    expect(identity.seen).toHaveLength(1);
    expect(oversight.seen).toHaveLength(1);
  });
  it("a session the policy ended is a 401 with its reason, the composite is never asked and the page is not told twice", async () => {
    const { api, oversight, onUnauthenticated } = make(json(ENDED, 401));
    const e = await api.getSession().catch((x: unknown) => x);
    expect(isUnauthenticated(e)).toBe(true);
    expect(sessionEndReason(e)).toBe("session_expired");
    expect(oversight.seen).toHaveLength(0);
    // The probe's 401 is the session read's own answer: the handler is for the calls that follow.
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });
  it("a session that is gone (signed out, ended elsewhere) is a 401 with no reason", async () => {
    const { api } = make(json(NO_SESSION, 401));
    const e = await api.getSession().catch((x: unknown) => x);
    expect(isUnauthenticated(e)).toBe(true);
    expect(sessionEndReason(e)).toBeUndefined();
  });
  it("a 401 of any other call tells the page once, whichever service answered", async () => {
    const oversight = service({ "/api/oversight/wall": json(NO_SESSION, 401) });
    const identity = service({ "/api/identity/authority/me": json(NO_SESSION, 401) });
    const onUnauthenticated = vi.fn();
    const api = createHttpOversightApi({
      services: { oversight: oversight.f, identity: identity.f },
      platformIdentity: true,
      onUnauthenticated,
      retry: false,
    });
    await api.getWall().catch(() => undefined);
    await api.getAuthorityPrincipal().catch(() => undefined);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });
});

describe("the step-up against the platform", () => {
  const make = (answers: (() => Response)[]) => {
    const identity = service({
      "/api/identity/me/step-up": () => (answers.length > 1 ? answers.shift()!() : answers[0]!()),
    });
    return { api: createHttpOversightApi({ fetch: identity.f, platformIdentity: true }), identity };
  };
  const bad = json(
    {
      code: "permission_denied",
      message: "x",
      details: { fields: [{ field: "code", message: "identity_step_up_bad_code" }] },
    },
    403,
  );
  it("sends a code and a fresh Idempotency-Key, and a right code is `elevated`", async () => {
    const { api, identity } = make([json({ confirmedAt: new Date().toISOString() })]);
    const r = await api.completeStepUp({ code: "123456" });
    expect(r.outcome).toBe("elevated");
    await api.completeStepUp({ code: "123456" });
    const keys = identity.seen.map((s) => s.headers.get("idempotency-key"));
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(2);
    expect(identity.seen[0]!.headers.get("x-oversight-request")).toBe("1");
  });
  it("a wrong code is an outcome with the attempts left, counting down from 5", async () => {
    const { api } = make([bad]);
    const left: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await api.completeStepUp({ code: "000000" });
      if (r.outcome !== "wrong_code") throw new Error("wrong_code");
      left.push(r.attemptsLeft);
    }
    expect(left).toEqual([4, 3, 2]);
  });
  it("the 429 is a lock until the API's own wait", async () => {
    const { api } = make([
      () =>
        new Response(
          JSON.stringify({
            code: "resource_exhausted",
            message: "slow down",
            details: { retryAfter: 600 },
          }),
          { status: 429, headers: { "content-type": "application/json" } },
        ),
    ]);
    const r = await api.completeStepUp({ code: "000000" });
    if (r.outcome !== "locked") throw new Error("locked");
    expect(r.reason).toBe("too_many_attempts");
    expect(Date.parse(r.until) - Date.now()).toBeGreaterThan(590_000);
    expect(Date.parse(r.until) - Date.now()).toBeLessThanOrEqual(600_000);
  });
  it("no authenticator set up stays an error with its reason", async () => {
    const { api } = make([
      json(
        {
          code: "failed_precondition",
          message: "turn on two-step verification in Settings",
          details: { fields: [{ field: "code", message: "identity_step_up_no_factor" }] },
        },
        400,
      ),
    ]);
    const e = await api.completeStepUp({ code: "123456" }).catch((x: unknown) => x);
    expect(isApiError(e, "failed_precondition") && (e as ApiError).reason).toBe("no_second_factor");
  });
});
