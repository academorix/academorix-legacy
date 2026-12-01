/*
 * MOCK mode's API: the sign-in session's identity and tenancy endpoints that an authority host calls, in
 * memory, in the shapes the real instance answered on 16 Nov 2026 (apps/academorix/docs/src/internal/specs/oversight-api.md 11). It is a
 * stand-in, labelled MOCK in every report: it proves the Worker and the page against those shapes where no
 * backend runs, and reaches the states the real one cannot be made to show on demand (a session ended by the
 * realm's policy, a second factor due, an invitation in each state, a lock).
 *
 * Test controls (not part of the API): POST /_test/{end-session,factor-due,reset}.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const AUTHORITY_ID = "aut_mock0000000000000000000000";
const HOSTS = {
  "oversight.nysa.localhost": { methods: { allowed: ["passkey"], required: null, sso: [] } },
  // An authority that connected single sign-on: required, one provider.
  "oversight.sso.localhost": {
    methods: {
      allowed: ["sso"],
      required: ["sso"],
      sso: [{ key: "okta", label: "Okta", protocol: "oidc" }],
    },
  },
};
const PEOPLE = {
  "chair@nysa.test": {
    id: "usr_chair",
    role: "chairman",
    admin: true,
    allReach: true,
    officeIDs: [],
  },
  "inspector@nysa.test": {
    id: "usr_insp",
    role: "inspector",
    admin: false,
    allReach: false,
    officeIDs: ["office-north"],
  },
};
const sha = (v) => createHash("sha256").update(v).digest("base64url");
const token = () => randomBytes(24).toString("base64url");

export function startMockIdentity(port) {
  let seq = 0;
  const state = {
    sessions: new Map(),
    codes: new Map(),
    factorDue: new Set(),
    stepUpMisses: new Map(),
    calls: [],
  };
  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
  };
  const err = (res, status, code, stable, message, extra = {}) =>
    json(res, status, {
      code,
      message,
      details: { fields: [{ field: "code", message: stable }], ...extra },
      internal_message: null,
    });
  const bearer = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? null;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    let body = {};
    if (req.method !== "GET") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      try {
        body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      } catch {
        body = {};
      }
    }
    state.calls.push(`${req.method} ${url.pathname}`);
    const p = url.pathname;

    // ---- test controls
    if (p === "/_test/reset") {
      state.sessions.clear();
      state.codes.clear();
      state.factorDue.clear();
      state.stepUpMisses.clear();
      state.defaultFactorDue = false;
      state.calls.length = 0;
      return json(res, 200, {});
    }
    if (p === "/_test/factor-due") {
      for (const s of state.sessions.values())
        if (s.kind === "realm") s.factorDue = body.on === true;
      state.defaultFactorDue = body.on === true;
      return json(res, 200, {});
    }
    if (p === "/_test/end-session") {
      for (const s of state.sessions.values())
        if (s.kind === "realm") s.ended = body.reason ?? "policy";
      return json(res, 200, {});
    }
    if (p === "/_test/calls") return json(res, 200, state.calls);

    // ---- public
    if (p === "/public/sign-in/context") {
      const host = (url.searchParams.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
      const h = HOSTS[host];
      if (!h)
        return json(res, 200, {
          realm: null,
          languages: [],
          outcome: "unknown_host",
          defaultLocale: null,
        });
      return json(res, 200, {
        realm: {
          kind: "authority",
          name: "National Youth Sports Authority",
          shortName: "NYSA",
          surface: "officials",
        },
        languages: ["en", "ar"],
        outcome: "found",
        defaultLocale: "en",
        legal: { privacyUrl: "https://nysa.example/privacy", termsUrl: null },
        environment: "beta",
        discovery: false,
        brand: { accent: "#1f6feb", logoDarkUrl: null, logoUrl: null },
        host,
        methods: h.methods,
        copy: { heading: null, welcome: null },
      });
    }
    const inv = /^\/public\/authority\/invitations\/(.+)$/.exec(p);
    if (inv) {
      const t = decodeURIComponent(inv[1]);
      const authority = { shortName: "NYSA", name: "National Youth Sports Authority" };
      if (t.startsWith("open"))
        return json(res, 200, {
          state: "open",
          authority,
          role: "inspector",
          emailDomain: "nysa.test",
          expiresAt: "2026-11-30T09:00:00.000Z",
        });
      if (t.startsWith("expired"))
        return json(res, 200, {
          state: "expired",
          authority,
          role: null,
          emailDomain: null,
          expiresAt: "2026-11-02T09:00:00.000Z",
        });
      if (t.startsWith("used"))
        return json(res, 200, {
          state: "used",
          authority,
          role: null,
          emailDomain: null,
          expiresAt: null,
        });
      return json(res, 200, {
        authority: null,
        emailDomain: null,
        state: "unknown",
        expiresAt: null,
        role: null,
      });
    }

    // ---- the person's session on the sign-in host (what a dev sign-in gives)
    if (p === "/dev/sign-in") {
      const email = String(body.email ?? "").toLowerCase();
      if (!PEOPLE[email])
        return err(
          res,
          404,
          "not_found",
          "identity_no_account_with_that_email",
          "no account with that email",
        );
      const t = token();
      state.sessions.set(t, { kind: "parent", email, created: Date.now(), id: `s-${++seq}` });
      return json(res, 200, { token: t, userId: PEOPLE[email].id });
    }
    if (p === "/identity/realm-host/authorize") {
      const s = state.sessions.get(bearer(req) ?? "");
      if (!s || s.kind !== "parent")
        return err(
          res,
          401,
          "unauthenticated",
          "identity_invalid_or_missing_credentials",
          "invalid or missing credentials",
        );
      const host = String(body.host ?? "").toLowerCase();
      if (!HOSTS[host])
        return err(res, 404, "not_found", "identity_address_not_found", "address not found");
      const code = token();
      state.codes.set(sha(code), {
        session: s,
        host,
        challenge: body.codeChallenge,
        at: Date.now(),
        used: false,
      });
      return json(res, 200, { code, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    if (p === "/identity/realm-host/exchange") {
      const c = state.codes.get(sha(String(body.code ?? "")));
      const refuse = () =>
        err(
          res,
          403,
          "permission_denied",
          "identity_sign_in_link_expired_sign",
          "sign-in link expired; sign in again",
        );
      if (!c || c.used || Date.now() - c.at > 60_000) {
        if (c) c.used = true;
        return refuse();
      }
      c.used = true; // burnt on the first attempt, right or wrong
      if (
        c.host !== String(body.host ?? "").toLowerCase() ||
        sha(String(body.codeVerifier ?? "")) !== c.challenge
      )
        return refuse();
      const t = token();
      state.sessions.set(t, {
        kind: "realm",
        email: c.session.email,
        host: c.host,
        created: c.session.created,
        parent: c.session,
        id: `s-${++seq}`,
        ua: "academorix-custom-host",
        method: "passkey",
        last: Date.now(),
        factorDue: state.defaultFactorDue === true,
      });
      return json(res, 200, {
        token: t,
        expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
      });
    }

    // ---- an authority session
    const s = state.sessions.get(bearer(req) ?? "");
    const live = s && s.kind === "realm" && !s.ended ? s : null;
    const unauth = () => {
      if (s?.ended) {
        // The real API names the end once and deletes the session: the next call finds none.
        state.sessions.delete(bearer(req));
        return err(
          res,
          401,
          "unauthenticated",
          "identity_session_ended",
          "the session ended; sign in again",
        );
      }
      return err(
        res,
        401,
        "unauthenticated",
        "identity_invalid_or_missing_credentials",
        "invalid or missing credentials",
      );
    };
    if (p === "/identity/authority/me") {
      if (!live) return unauth();
      if (live.factorDue)
        return err(
          res,
          400,
          "failed_precondition",
          "realm_second_factor_required",
          "confirm a second factor (a code or a passkey) to continue here",
        );
      live.last = Date.now();
      const who = PEOPLE[live.email];
      return json(res, 200, {
        principal: {
          admin: who.admin,
          allReach: who.allReach,
          areaIDs: [],
          authorityID: AUTHORITY_ID,
          officeIDs: who.officeIDs,
          role: who.role,
          sports: null,
        },
      });
    }
    if (p === "/auth/list-sessions") {
      if (!live) return unauth();
      const mine = [...state.sessions.entries()].filter(([, x]) => x.email === live.email);
      return json(
        res,
        200,
        mine.map(([t, x]) => ({
          id: x.id,
          token: t,
          createdAt: new Date(x.created).toISOString(),
          updatedAt: new Date(x.last ?? x.created).toISOString(),
          expiresAt: new Date(x.created + 12 * 3600_000).toISOString(),
          userAgent: x.kind === "realm" ? (x.userAgent ?? "academorix-custom-host") : "",
          signInMethod: "passkey",
          realmKind: x.kind === "realm" ? "authority" : null,
          realmId: x.kind === "realm" ? AUTHORITY_ID : null,
          lastActiveAt: x.last ? new Date(x.last).toISOString() : null,
        })),
      );
    }
    if (p === "/auth/revoke-session") {
      if (!live) return unauth();
      state.sessions.delete(String(body.token ?? ""));
      return json(res, 200, { status: true });
    }
    if (p === "/auth/sign-out") {
      if (!live) return unauth();
      state.sessions.delete(bearer(req));
      return json(res, 200, { success: true });
    }
    if (p === "/identity/me/step-up") {
      if (!live && !(s && s.kind === "realm" && !s.ended)) return unauth();
      if (!req.headers["idempotency-key"])
        return err(
          res,
          400,
          "invalid_argument",
          "missing_header",
          "missing required header: Idempotency-Key",
        );
      const misses = state.stepUpMisses.get(s.email) ?? 0;
      if (misses >= 5)
        return json(
          res,
          429,
          {
            code: "resource_exhausted",
            message: "too many attempts",
            details: { retryAfter: 900 },
          },
          { "retry-after": "900" },
        );
      if (body.code === "123456") {
        state.stepUpMisses.delete(s.email);
        s.factorDue = false;
        state.defaultFactorDue = false;
        return json(res, 200, { confirmedAt: new Date().toISOString() });
      }
      state.stepUpMisses.set(s.email, misses + 1);
      return err(
        res,
        403,
        "permission_denied",
        "identity_step_up_bad_code",
        "that code didn't work; try again",
      );
    }
    if (p === "/authority/security-events") {
      if (!live) return unauth();
      return json(res, 200, { events: [] });
    }
    // Everything else is an endpoint an authority session may not reach (the platform's own answer).
    if (live) return err(res, 404, "not_found", "principal_not_allowed", "not found");
    return unauth();
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ server, state })));
}
