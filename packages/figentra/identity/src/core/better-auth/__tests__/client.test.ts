import { describe, expect, it, vi } from "vitest";

import { memoryTokenStore } from "../../client";
import { isIdentityError } from "../../errors";
import {
  createBetterAuthIdentityClient,
  fromBetterAuthClient,
  type BetterAuthClientLike,
} from "../client";

/** A fake Better Auth client: only what each test needs, the rest rejects loudly. */
function fake(over: Partial<{ [K in keyof BetterAuthClientLike]: unknown }>): BetterAuthClientLike {
  const session = {
    data: {
      session: {
        id: "s1",
        activeTenantId: "ten_elite",
        expiresAt: new Date("2026-10-01T00:00:00Z"),
        createdAt: new Date("2026-09-30T08:00:00Z"),
        signInMethod: "password",
      },
      user: { id: "u1", personId: "per_1" },
    },
    error: null,
  };
  return { getSession: async () => session, ...over } as unknown as BetterAuthClientLike;
}

/** The address a fake `fetch` was asked for, whatever form it came in. */
const urlOf = (input: Parameters<typeof fetch>[0]): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

/** A typed fake `fetch`: answers from the address and init alone, so no cast at the call site. */
function fakeFetch(
  answer: (url: string, init?: RequestInit) => Response | Promise<Response> = () =>
    new Response("{}"),
) {
  return vi.fn<typeof fetch>(async (input, init) => answer(urlOf(input), init));
}

describe("Better Auth adapter", () => {
  it("maps a password sign-in to a session and keeps the bearer token", async () => {
    const bearer = memoryTokenStore();
    const id = fromBetterAuthClient(
      fake({ signIn: { email: async () => ({ data: { token: "tok" }, error: null }) } }),
      { apiBaseURL: "https://api.test", bearer },
    );
    const o = await id.signInPassword({ email: "A@B.C", password: "pw" });
    expect(o).toEqual({
      status: "signed_in",
      session: {
        sessionId: "s1",
        userId: "u1",
        personId: "per_1",
        method: "bearer",
        activeTenantId: "ten_elite",
        expiresAt: "2026-10-01T00:00:00.000Z",
        token: "tok",
        twoFactorEnabled: false,
        // How and when the session was made, as the server recorded them (sign-in by realm).
        signInMethod: "password",
        signedInAt: "2026-09-30T08:00:00.000Z",
      },
    });
  });

  it("a refusal for an organization that signs in only through its single sign-on names it", async () => {
    const refused = {
      status: 403,
      code: "ORGANIZATION_SSO_REQUIRED",
      message: "Elite Sports Group signs in with Microsoft Entra ID only.",
      organization: "Elite Sports Group",
      sso: "Microsoft Entra ID",
    };
    const id = fromBetterAuthClient(
      fake({
        signIn: {
          email: async () => ({ data: null, error: refused }),
          passkey: async () => ({ data: null, error: { ...refused, sso: " " } }),
        },
      }),
      { apiBaseURL: "https://api.test" },
    );
    await expect(id.signInPassword({ email: "a@b.c", password: "pw" })).rejects.toSatisfy(
      (e) =>
        isIdentityError(e, "sso_required") &&
        e.realm?.name === "Elite Sports Group" &&
        e.realm.sso === "Microsoft Entra ID",
    );
    // No usable label: the organization is still named, the label is left out.
    await expect(id.signInPasskey()).rejects.toSatisfy(
      (e) => isIdentityError(e, "sso_required") && e.realm?.sso === null,
    );
  });

  it("a guest holding an owner or admin role in such an organization is refused, naming it", async () => {
    const refused = {
      status: 403,
      code: "ORGANIZATION_GUEST_ROLE_REFUSED",
      message: "Elite Sports Group doesn't let a guest hold an owner or admin role.",
      organization: "Elite Sports Group",
    };
    const id = fromBetterAuthClient(
      fake({ signIn: { passkey: async () => ({ data: null, error: refused }) } }),
      { apiBaseURL: "https://api.test" },
    );
    await expect(id.signInPasskey()).rejects.toSatisfy(
      (e) =>
        isIdentityError(e, "guest_role_refused") &&
        e.realm?.name === "Elite Sports Group" &&
        e.realm.sso === null,
    );
  });

  it("social sign-in with disableRedirect becomes a redirect outcome", async () => {
    const id = fromBetterAuthClient(
      fake({
        signIn: {
          social: async () => ({
            data: { url: "https://accounts.test/o", redirect: false },
            error: null,
          }),
        },
      }),
      { apiBaseURL: "https://api.test" },
    );
    expect(await id.signInSocial({ provider: "google", callbackURL: "https://x/sign-in" })).toEqual(
      {
        status: "redirect",
        url: "https://accounts.test/o",
      },
    );
  });

  it("2FA redirect becomes a challenge; errors map to codes", async () => {
    const id = fromBetterAuthClient(
      fake({
        signIn: {
          email: async ({ password }: { password: string }) =>
            password === "ok"
              ? { data: { twoFactorRedirect: true }, error: null }
              : { data: null, error: { status: 401, code: "INVALID_EMAIL_OR_PASSWORD" } },
        },
      }),
      { apiBaseURL: "https://api.test" },
    );
    expect((await id.signInPassword({ email: "a@b.c", password: "ok" })).status).toBe(
      "two_factor_required",
    );
    await expect(id.signInPassword({ email: "a@b.c", password: "bad" })).rejects.toSatisfy((e) =>
      isIdentityError(e, "invalid_credentials"),
    );
  });

  // ACA-2770: "Don't ask again on this device".
  describe("trusted device", () => {
    const challenged = {
      signIn: { email: async () => ({ data: { twoFactorRedirect: true }, error: null }) },
    };

    it("a trusted device skips the second step; the app keeps its next token", async () => {
      const bearer = memoryTokenStore();
      const trustedDevice = memoryTokenStore("old-device-token");
      const shown: unknown[] = [];
      const id = fromBetterAuthClient(
        fake({
          ...challenged,
          trustedDevice: {
            signIn: async (input: unknown) => {
              shown.push(input);
              return {
                data: { signedIn: true, token: "tok", deviceToken: "next-device-token" },
                error: null,
              };
            },
          },
        }),
        { apiBaseURL: "https://api.test", bearer, trustedDevice },
      );
      const o = await id.signInPassword({ email: "a@b.c", password: "pw" });
      expect(o.status).toBe("signed_in");
      expect(shown).toEqual([{ deviceToken: "old-device-token" }]);
      expect(await bearer.get()).toBe("tok");
      expect(await trustedDevice.get()).toBe("next-device-token");
      expect(await id.trustedDeviceToken()).toBe("next-device-token");
      await id.forgetTrustedDeviceToken();
      expect(await id.trustedDeviceToken()).toBeNull();
    });

    it("a browser sends no token (its cookie travels by itself); a refusal offers the box's days", async () => {
      const shown: unknown[] = [];
      const id = fromBetterAuthClient(
        fake({
          ...challenged,
          trustedDevice: {
            signIn: async (input: unknown) => {
              shown.push(input);
              return { data: { signedIn: false, offerDays: 14 }, error: null };
            },
          },
        }),
        { apiBaseURL: "https://api.test" },
      );
      expect(await id.signInPassword({ email: "a@b.c", password: "pw" })).toEqual({
        status: "two_factor_required",
        factors: ["totp", "otp", "backup_code"],
        rememberDays: 14,
      });
      expect(shown).toEqual([{}]);
      expect(await id.trustedDeviceToken()).toBeNull();
    });

    it("any failure of the step is the challenge with no box, never a lost sign-in", async () => {
      for (const signIn of [
        async () => ({ data: null, error: { status: 404, code: "NOT_FOUND" } }),
        async () => {
          throw new Error("offline");
        },
        async () => ({ data: { signedIn: false, offerDays: -3 }, error: null }),
        async () => ({ data: { signedIn: false, offerDays: "30" }, error: null }),
      ]) {
        const id = fromBetterAuthClient(fake({ ...challenged, trustedDevice: { signIn } }), {
          apiBaseURL: "https://api.test",
        });
        expect(await id.signInPassword({ email: "a@b.c", password: "pw" })).toEqual({
          status: "two_factor_required",
          factors: ["totp", "otp", "backup_code"],
          rememberDays: 0,
        });
      }
    });

    it("verify2FA never asks Better Auth to trust; identity trusts after an app code only", async () => {
      const sent: unknown[] = [];
      const trustedDevice = memoryTokenStore();
      const fetchMock = fakeFetch(async (url, init) => {
        expect(url).toBe("https://api.test/identity/me/trusted-devices");
        expect(new Headers(init?.headers).get("idempotency-key")).toBeTruthy();
        return new Response(
          JSON.stringify({ expiresAt: "2026-12-30T00:00:00Z", days: 30, deviceToken: "dev-1" }),
        );
      });
      const verify = async (input: unknown) => {
        sent.push(input);
        return { data: { token: "tok" }, error: null };
      };
      const id = fromBetterAuthClient(
        fake({ twoFactor: { verifyTotp: verify, verifyBackupCode: verify } }),
        {
          apiBaseURL: "https://api.test",
          bearer: memoryTokenStore(),
          trustedDevice,
          fetch: fetchMock,
        },
      );
      await id.verify2FA({ factor: "totp", code: " 123456 ", trustDevice: true });
      expect(sent).toEqual([{ code: "123456" }]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await trustedDevice.get()).toBe("dev-1");
      // A backup code never trusts a device; nor does a code without the box ticked.
      await id.verify2FA({ factor: "backup_code", code: "abcd-efgh", trustDevice: true });
      await id.verify2FA({ factor: "totp", code: "123456" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("a refused trust never fails the sign-in", async () => {
      const fetchMock = fakeFetch(
        async () => new Response(JSON.stringify({ code: "failed_precondition" }), { status: 400 }),
      );
      const id = fromBetterAuthClient(
        fake({ twoFactor: { verifyTotp: async () => ({ data: { token: "tok" }, error: null }) } }),
        { apiBaseURL: "https://api.test", bearer: memoryTokenStore(), fetch: fetchMock },
      );
      expect(
        (await id.verify2FA({ factor: "totp", code: "123456", trustDevice: true })).status,
      ).toBe("signed_in");
    });
  });

  it("a factor change refused for want of a proved factor, or of a fresh sign-in, has its own code (ACA-2432)", async () => {
    const id = fromBetterAuthClient(
      fake({
        twoFactor: {
          enable: async () => ({
            data: null,
            error: { status: 403, code: "SECOND_FACTOR_REQUIRED", message: "confirm it's you" },
          }),
          disable: async () => ({
            data: null,
            error: { status: 403, code: "SESSION_NOT_FRESH", message: "sign in again" },
          }),
        },
      }),
      { apiBaseURL: "https://api.test" },
    );
    await expect(id.enrollTwoFactor({})).rejects.toSatisfy(
      (e) => isIdentityError(e, "second_factor_required") && e.detail === "SECOND_FACTOR_REQUIRED",
    );
    await expect(id.disableTwoFactor({ password: "pw" })).rejects.toSatisfy((e) =>
      isIdentityError(e, "unauthenticated"),
    );
  });

  it("lookup and switch-tenant go to our identity service", async () => {
    const fetchMock = fakeFetch(async (url, init) => {
      if (url.endsWith("/identity/lookup"))
        return new Response(
          JSON.stringify({
            methods: ["password"],
            socialProviders: [],
            workspaces: [],
            audience: "unknown",
            firstName: null,
          }),
        );
      expect(new Headers(init?.headers).get("idempotency-key")).toBeTruthy();
      return JSON.parse(String(init?.body)).tenantId === "ten_elite"
        ? new Response("{}")
        : new Response(JSON.stringify({ code: "not_found" }), { status: 404 });
    });
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test/",
      fetch: fetchMock,
    });
    expect((await id.lookup(" X@Y.Z ")).email).toBe("x@y.z");
    expect(fetchMock.mock.calls[0]![0]).toBe("https://api.test/identity/lookup");
    expect((await id.switchTenant("ten_elite")).activeTenantId).toBe("ten_elite");
    await expect(id.switchTenant("ten_other")).rejects.toSatisfy((e) =>
      isIdentityError(e, "not_a_member"),
    );
  });

  it("mints a console handoff with the bearer and redeems it on the auth mount", async () => {
    const calls: { url: string; body: unknown; auth: string | null }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      calls.push({
        url,
        body: JSON.parse(String(init?.body)),
        auth: new Headers(init?.headers).get("authorization"),
      });
      return url.endsWith("/redeem")
        ? new Response(JSON.stringify({ code: "HANDOFF_EXPIRED" }), { status: 403 })
        : new Response(JSON.stringify({ token: "t1", expiresAt: "2026-10-18T00:01:00Z" }));
    });
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer: memoryTokenStore("tok"),
      fetch: fetchMock,
    });
    expect((await id.consoleHandoff()).token).toBe("t1");
    expect(calls[0]).toEqual({
      url: "https://api.test/identity/console-handoff",
      body: {},
      auth: "Bearer tok",
    });
    await expect(id.redeemConsoleHandoff("t1")).rejects.toBeTruthy();
    expect(calls[1]!.url).toBe("https://api.test/auth/console-handoff/redeem");
    expect(calls[1]!.body).toEqual({ token: "t1" });
  });

  it("asks identity for a custom-host code and rejects a host it won't open", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      const body = JSON.parse(String(init?.body)) as { host: string };
      calls.push({ url, body });
      return body.host === "portal.example.com"
        ? new Response(JSON.stringify({ code: "c1", expiresAt: "2026-10-23T00:01:00Z" }))
        : new Response(JSON.stringify({ code: "not_found", message: "address not found" }), {
            status: 404,
          });
    });
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer: memoryTokenStore("tok"),
      fetch: fetchMock,
    });
    const challenge = "a".repeat(43);
    expect(
      (await id.authorizeCustomHost({ host: "portal.example.com", codeChallenge: challenge })).code,
    ).toBe("c1");
    expect(calls[0]).toEqual({
      url: "https://api.test/identity/custom-host/authorize",
      body: { host: "portal.example.com", codeChallenge: challenge },
    });
    await expect(
      id.authorizeCustomHost({ host: "other.example.com", codeChallenge: challenge }),
    ).rejects.toBeTruthy();
  });

  it("looks an Oversight invitation up and accepts it with the token in the body, never a path", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return url.endsWith("/lookup")
        ? new Response(
            JSON.stringify({
              state: "open",
              authority: { shortName: "UAEFA", name: "UAE Football Association" },
              role: "reviewer",
              emailDomain: "example.org",
              expiresAt: "2026-12-20T00:00:00Z",
            }),
          )
        : new Response(
            JSON.stringify({ authority: { shortName: "UAEFA", name: "UAE Football Association" } }),
          );
    });
    const id = fromBetterAuthClient(fake({}), { apiBaseURL: "https://api.test", fetch: fetchMock });
    const token = "t".repeat(43);
    expect((await id.authorityInvitation(token)).state).toBe("open");
    expect((await id.acceptAuthorityInvitation(token)).authority.shortName).toBe("UAEFA");
    expect(calls[0]).toEqual({
      url: "https://api.test/public/authority/invitations/lookup",
      body: { token },
    });
    expect(calls[1]).toEqual({
      url: "https://api.test/authority/invitations/accept",
      body: { token },
    });
    for (const c of calls) expect(c.url).not.toContain(token);
  });

  it("builds the single sign-on start address without a request, host and connection encoded", () => {
    const fetchMock = fakeFetch();
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test/",
      fetch: fetchMock,
    });
    const url = new URL(id.ssoStartUrl({ connection: "sso_1&x=y", host: "elite.academorix.com" }));
    expect(url.origin + url.pathname).toBe("https://api.test/public/sso/start");
    expect(url.searchParams.get("connection")).toBe("sso_1&x=y");
    expect(url.searchParams.get("return")).toBe("elite.academorix.com");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("redeems a single sign-on hand-off and says why a refused one failed", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      const body = JSON.parse(String(init?.body)) as { code: string };
      calls.push({ url, body });
      if (body.code === "ok")
        return new Response(JSON.stringify({ ok: true, returnHost: "elite.academorix.com" }));
      if (body.code === "none") return new Response(JSON.stringify({ ok: true, returnHost: null }));
      if (body.code === "other")
        return new Response(
          JSON.stringify({ code: "SIGNED_IN_AS_OTHER", message: "signed in as someone else" }),
          { status: 409 },
        );
      return new Response(JSON.stringify({ code: "SSO_EXPIRED", message: "sign-in expired" }), {
        status: 403,
      });
    });
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      fetch: fetchMock,
    });
    expect(await id.redeemSso("ok")).toEqual({ returnHost: "elite.academorix.com" });
    expect(calls[0]).toEqual({ url: "https://api.test/auth/sso/redeem", body: { code: "ok" } });
    expect(await id.redeemSso("none")).toEqual({ returnHost: null });
    await expect(id.redeemSso("old")).rejects.toSatisfy((e) => isIdentityError(e, "link_expired"));
    await expect(id.redeemSso("other")).rejects.toSatisfy(
      (e) => isIdentityError(e) && e.detail === "SIGNED_IN_AS_OTHER",
    );
  });

  it("registers a passkey through identity's native endpoints when given the platform ceremony", async () => {
    const bearer = memoryTokenStore("tok");
    const calls: { url: string; body: Record<string, unknown>; headers: Headers }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url, body, headers: new Headers(init?.headers) });
      if (url.endsWith("/native/options"))
        return new Response(JSON.stringify({ options: { challenge: "c1" }, challenge: "pk=x" }));
      if (url.endsWith("/native/verify") && body["challenge"] === "pk=x")
        return new Response(
          JSON.stringify({ id: "pk1", name: "iPhone", createdAt: "2026-10-11T00:00:00.000Z" }),
        );
      return new Response(JSON.stringify({ code: "failed_precondition" }), { status: 400 });
    });
    const ceremony = vi.fn(async (o: Record<string, unknown>) => ({
      id: "r1",
      seen: o["challenge"],
    }));
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer,
      fetch: fetchMock,
      nativePasskey: ceremony,
    });
    const pk = await id.registerPasskey({ name: "iPhone" });
    expect(pk).toMatchObject({ id: "pk1", name: "iPhone" });
    expect(ceremony).toHaveBeenCalledWith({ challenge: "c1" });
    expect(calls[1]!.body).toEqual({
      challenge: "pk=x",
      response: { id: "r1", seen: "c1" },
      name: "iPhone",
    });
    expect(calls[1]!.headers.get("authorization")).toBe("Bearer tok");
    expect(calls[1]!.headers.get("idempotency-key")).toBeTruthy();

    // Not configured for this platform on the server: a stable code the app can explain.
    fetchMock.mockImplementation(async (input) =>
      urlOf(input).endsWith("/native/options")
        ? new Response(JSON.stringify({ options: {}, challenge: "pk=y" }))
        : new Response(JSON.stringify({ code: "failed_precondition" }), { status: 400 }),
    );
    await expect(id.registerPasskey()).rejects.toSatisfy((e) =>
      isIdentityError(e, "method_unavailable"),
    );
  });

  it("signs in with a native passkey through identity's sign-in endpoints and keeps the token", async () => {
    const bearer = memoryTokenStore();
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url, body });
      if (url.endsWith("/sign-in/options"))
        return new Response(JSON.stringify({ options: { challenge: "c2" }, challenge: "pk=z" }));
      if (url.endsWith("/sign-in/verify") && body["challenge"] === "pk=z")
        return new Response(JSON.stringify({ token: "session-tok" }));
      return new Response(JSON.stringify({ code: "unauthenticated" }), { status: 401 });
    });
    const get = vi.fn(async (o: Record<string, unknown>) => ({
      id: "cred1",
      seen: o["challenge"],
    }));
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer,
      fetch: fetchMock,
      nativePasskeyGet: get,
    });
    const o = await id.signInPasskey();
    expect(o.status).toBe("signed_in");
    expect(await bearer.get()).toBe("session-tok");
    expect(get).toHaveBeenCalledWith({ challenge: "c2" });
    expect(calls[0]!.body).toEqual({}); // no email: nothing reveals whether an account exists
    expect(calls[1]!.body).toEqual({ challenge: "pk=z", response: { id: "cred1", seen: "c2" } });

    fetchMock.mockImplementation(async (input) =>
      urlOf(input).endsWith("/sign-in/options")
        ? new Response(JSON.stringify({ options: {}, challenge: "pk=q" }))
        : new Response(JSON.stringify({ code: "unauthenticated" }), { status: 401 }),
    );
    await expect(id.signInPasskey()).rejects.toSatisfy((e) =>
      isIdentityError(e, "unauthenticated"),
    );
  });

  it("native social sign-in sends the ID token and maps a missing account to invalid_credentials", async () => {
    const bearer = memoryTokenStore();
    const social = vi.fn(async (input: Record<string, unknown>) =>
      (input["idToken"] as { token: string }).token === "good"
        ? { data: { token: "tok", redirect: false }, error: null }
        : { data: null, error: { status: 400, code: "OAUTH_SIGNUP_DISABLED" } },
    );
    const id = fromBetterAuthClient(fake({ signIn: { social } }), {
      apiBaseURL: "https://api.test",
      bearer,
    });
    const o = await id.signInSocial({
      provider: "apple",
      callbackURL: "academorix://",
      idToken: { token: "good", nonce: "n" },
    });
    expect(o.status).toBe("signed_in");
    expect(social.mock.calls[0]![0]).toMatchObject({ provider: "apple", idToken: { nonce: "n" } });
    await expect(
      id.signInSocial({
        provider: "google",
        callbackURL: "academorix://",
        idToken: { token: "x" },
      }),
    ).rejects.toSatisfy((e) => isIdentityError(e, "invalid_credentials"));
  });

  it("lists, links and unlinks sign-in methods (UAE PASS)", async () => {
    const linkSocial = vi.fn(async () => ({
      data: { url: "https://stg-id.uaepass.ae/idshub/authorize?x", redirect: false },
      error: null,
    }));
    const unlinkAccount = vi.fn(async () => ({ data: { status: true }, error: null }));
    const id = fromBetterAuthClient(
      fake({
        listAccounts: async () => ({
          data: [
            { id: "a1", providerId: "credential", createdAt: new Date("2026-10-01T00:00:00Z") },
            { id: "a2", providerId: "uaepass", createdAt: "2026-10-02T00:00:00.000Z" },
          ],
          error: null,
        }),
        linkSocial,
        unlinkAccount,
      }),
      { apiBaseURL: "https://api.test" },
    );
    expect(await id.listLinkedAccounts()).toEqual([
      { id: "a1", provider: "credential", createdAt: "2026-10-01T00:00:00.000Z" },
      { id: "a2", provider: "uaepass", createdAt: "2026-10-02T00:00:00.000Z" },
    ]);
    expect(await id.linkSocial({ provider: "uaepass", callbackURL: "https://c/me" })).toEqual({
      url: "https://stg-id.uaepass.ae/idshub/authorize?x",
    });
    expect(linkSocial).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "uaepass", disableRedirect: true }),
    );
    await id.unlinkAccount("a2");
    expect(unlinkAccount).toHaveBeenCalledWith({ accountId: "a2" });
  });

  it("attaches a phone to the signed-in account and maps a taken number", async () => {
    const verify = vi
      .fn()
      .mockResolvedValueOnce({ data: { status: true }, error: null })
      .mockResolvedValueOnce({
        data: null,
        error: { status: 400, code: "PHONE_NUMBER_EXIST", message: "Phone number exists" },
      });
    const id = fromBetterAuthClient(fake({ phoneNumber: { verify } }), {
      apiBaseURL: "https://api.test",
    });
    await id.attachPhone({ phoneNumber: " +971501234567 ", code: " 123456 " });
    expect(verify).toHaveBeenCalledWith({
      phoneNumber: "+971501234567",
      code: "123456",
      updatePhoneNumber: true,
    });
    await expect(id.attachPhone({ phoneNumber: "+971501234567", code: "1" })).rejects.toSatisfy(
      (e) => isIdentityError(e) && e.detail === "PHONE_NUMBER_EXIST",
    );
  });
  it("the browser mints a desktop code; an old sign-in and a missing factor are told apart", async () => {
    const answers = [
      new Response(JSON.stringify({ code: "c1", expiresAt: "2026-11-11T00:01:00Z" })),
      new Response(JSON.stringify({ code: "unauthenticated" }), { status: 401 }),
      new Response(
        JSON.stringify({
          code: "permission_denied",
          details: { fields: [{ field: "code", message: "step_up_required" }] },
        }),
        { status: 403 },
      ),
    ];
    const calls: { url: string; body: unknown; credentials: unknown }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init?.body)), credentials: init?.credentials });
      return answers.shift()!;
    });
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      fetch: fetchMock,
    });
    const input = { state: "s".repeat(22), codeChallenge: "c".repeat(43) };
    expect((await id.authorizeDesktop(input)).code).toBe("c1");
    expect(calls[0]).toEqual({
      url: "https://api.test/identity/desktop/authorize",
      body: input,
      credentials: "include",
    });
    await expect(id.authorizeDesktop(input)).rejects.toSatisfy((e) =>
      isIdentityError(e, "unauthenticated"),
    );
    await expect(id.authorizeDesktop(input)).rejects.toSatisfy((e) =>
      isIdentityError(e, "second_factor_required"),
    );
  });

  it("a desktop window's sign-in refusal reads as 'use the browser', never a wrong password (ACA-2854)", async () => {
    // identity desktop-window-guard.ts: the app's own window posted the form.
    const windowAnswer = {
      status: 403,
      code: "SIGN_IN_WITH_BROWSER",
      message: "Sign in with your browser: the desktop app opens it for you.",
    };
    const answers: Record<string, { status: number; code: string; message: string }> = {
      window: windowAnswer,
      // Better Auth's own origin refusal (an origin it doesn't trust): not a password problem either.
      origin: { status: 403, code: "INVALID_ORIGIN", message: "Invalid origin" },
      missing: { status: 403, code: "MISSING_OR_NULL_ORIGIN", message: "Missing or null Origin" },
    };
    const id = fromBetterAuthClient(
      fake({
        signIn: {
          email: async ({ password }: { password: string }) => ({
            data: null,
            error: answers[password] ?? windowAnswer,
          }),
        },
      }),
      { apiBaseURL: "https://api.test" },
    );
    await expect(id.signInPassword({ email: "a@b.c", password: "window" })).rejects.toSatisfy((e) =>
      isIdentityError(e, "use_browser"),
    );
    for (const password of ["window", "origin", "missing"])
      await expect(id.signInPassword({ email: "a@b.c", password })).rejects.toSatisfy(
        (e) => isIdentityError(e) && !isIdentityError(e, "invalid_credentials"),
      );
  });

  it("the page binds the desktop code to its callback, and the app names it at the exchange (ACA-2854)", async () => {
    const calls: { url: string; body: unknown; type: string | null }[] = [];
    // The server takes a JSON body only on both routes (identity desktop-sign-in-rule.ts).
    const fetchMock: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push({
        url,
        body: JSON.parse(String(init?.body)),
        type: new Headers(init?.headers).get("content-type"),
      });
      return url.endsWith("/exchange")
        ? new Response(JSON.stringify({ token: "desk", expiresAt: "2026-12-11T00:00:00Z" }))
        : new Response(
            JSON.stringify({
              code: "c".repeat(43),
              expiresAt: "2026-11-11T00:01:00Z",
              redirectUri: "academorix-staging://auth/callback",
            }),
          );
    };
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer: memoryTokenStore(),
      fetch: fetchMock,
    });
    const authorize: Parameters<typeof id.authorizeDesktop>[0] = {
      state: "s".repeat(22),
      codeChallenge: "c".repeat(43),
      codeChallengeMethod: "S256",
      redirectUri: "academorix-staging://auth/callback",
    };
    await id.authorizeDesktop(authorize);
    const exchange = {
      code: "k".repeat(43),
      codeVerifier: "v".repeat(43),
      state: "s".repeat(22),
      redirectUri: "academorix-staging://auth/callback",
    };
    await id.exchangeDesktopCode(exchange);
    expect(calls).toEqual([
      {
        url: "https://api.test/identity/desktop/authorize",
        body: authorize,
        type: "application/json",
      },
      {
        url: "https://api.test/identity/desktop/exchange",
        body: exchange,
        type: "application/json",
      },
    ]);
  });

  it("the desktop app exchanges its code for a token in its store, and ends it on sign-out", async () => {
    const calls: { url: string; body: unknown; auth: string | null; credentials: unknown }[] = [];
    const fetchMock = fakeFetch(async (url, init) => {
      calls.push({
        url,
        body: JSON.parse(String(init?.body)),
        auth: new Headers(init?.headers).get("authorization"),
        credentials: init?.credentials,
      });
      return url.endsWith("/exchange")
        ? new Response(JSON.stringify({ token: "desk", expiresAt: "2026-12-11T00:00:00Z" }))
        : new Response(JSON.stringify({ ok: true }));
    });
    const bearer = memoryTokenStore();
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer,
      fetch: fetchMock,
    });
    const input = { code: "k".repeat(43), codeVerifier: "v".repeat(43), state: "s".repeat(22) };
    expect((await id.exchangeDesktopCode(input)).status).toBe("signed_in");
    expect(await bearer.get()).toBe("desk");
    expect(calls[0]).toEqual({
      url: "https://api.test/identity/desktop/exchange",
      body: input,
      auth: null,
      credentials: "omit",
    });
    await id.signOutDesktop();
    expect(calls[1]).toMatchObject({
      url: "https://api.test/identity/desktop/sign-out",
      auth: "Bearer desk",
    });
    expect(await bearer.get()).toBeNull();
  });

  it("a refused exchange stores nothing, and a cookie client never exchanges", async () => {
    const fetchMock = fakeFetch(
      async () => new Response(JSON.stringify({ code: "permission_denied" }), { status: 403 }),
    );
    const bearer = memoryTokenStore();
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer,
      fetch: fetchMock,
    });
    const input = { code: "k".repeat(43), codeVerifier: "v".repeat(43), state: "s".repeat(22) };
    await expect(id.exchangeDesktopCode(input)).rejects.toBeTruthy();
    expect(await bearer.get()).toBeNull();
    const web = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      fetch: fetchMock,
    });
    await expect(web.exchangeDesktopCode(input)).rejects.toSatisfy((e) =>
      isIdentityError(e, "method_unavailable"),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("the app's token is kept while the server can't be reached, and forgotten once it answers", async () => {
    const bearer = memoryTokenStore("desk");
    let answer: () => Promise<Response> = async () => {
      throw new Error("offline");
    };
    const id = fromBetterAuthClient(fake({}), {
      apiBaseURL: "https://api.test",
      bearer,
      fetch: fakeFetch(() => answer()),
    });
    await expect(id.signOutDesktop()).rejects.toSatisfy((e) => isIdentityError(e, "network"));
    expect(await bearer.get()).toBe("desk");
    answer = async () => new Response(JSON.stringify({ code: "internal" }), { status: 500 });
    await expect(id.signOutDesktop()).rejects.toBeTruthy();
    expect(await bearer.get()).toBe("desk");
    // The session is already gone on the server: nothing left to end.
    answer = async () => new Response(JSON.stringify({ code: "unauthenticated" }), { status: 401 });
    await id.signOutDesktop();
    expect(await bearer.get()).toBeNull();
  });
});

describe("the magic link is confirmed by a POST, never a GET (ACA-2199)", () => {
  it("verifyMagicLink posts the token to /links/confirm as JSON, keeps the bearer token, and sends no GET of the link", async () => {
    const seen: { url: string; method: string; body: string | null }[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init);
      seen.push({
        url: req.url,
        method: req.method,
        body: req.method === "GET" ? null : await req.text(),
      });
      if (req.url.endsWith("/get-session"))
        return Response.json({ session: { id: "s1", activeTenantId: null }, user: { id: "u1" } });
      return new Response(
        JSON.stringify({ token: "tok-new", user: { id: "u1", emailVerified: true } }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });
    const bearer = memoryTokenStore();
    const id = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      fetch: fetchMock,
      bearer,
    });
    await id.verifyMagicLink({ token: "magic-123" });
    // The only request that carries the token is the one POST (the session read after it carries none).
    const confirm = seen.filter((r) => r.url.includes("/links/confirm"));
    expect(confirm).toHaveLength(1);
    expect(seen.filter((r) => r.url.includes("magic-123"))).toHaveLength(0);
    expect(confirm[0]!.method).toBe("POST");
    expect(confirm[0]!.url).toBe("https://api.test/auth/links/confirm");
    expect(JSON.parse(confirm[0]!.body!)).toEqual({ kind: "magic-link", token: "magic-123" });
    expect(
      seen.filter((r) => r.method === "GET").every((r) => r.url.endsWith("/get-session")),
    ).toBe(true);
    expect(seen.some((r) => r.url.includes("/magic-link/verify"))).toBe(false);
    // The adapter keeps the response's token as the bearer, exactly as it did for the GET.
    expect(await bearer.get()).toBe("tok-new");
  });

  /** A client whose confirm POST answers `status`; records every request. */
  function withConfirmStatus(status: number) {
    const seen: { url: string; method: string }[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init);
      seen.push({ url: req.url, method: req.method });
      if (req.url.endsWith("/get-session"))
        return Response.json({ session: { id: "s1", activeTenantId: null }, user: { id: "u1" } });
      if (req.url.includes("/links/confirm") && status !== 200)
        return Response.json({ code: "x", message: "x" }, { status });
      return Response.json({ token: "tok-new", user: { id: "u1", emailVerified: true } });
    });
    const id = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      fetch: fetchMock,
      bearer: memoryTokenStore(),
    });
    return { id, seen };
  }
  const oldGets = (seen: { url: string; method: string }[]) =>
    seen.filter((r) => r.method === "GET" && r.url.includes("/magic-link/verify"));

  it.each([200, 400, 401, 403, 404, 405, 500])(
    "a confirm answering %i never falls back to a GET (ACA-2234: the client only POSTs)",
    async (status) => {
      const { id, seen } = withConfirmStatus(status);
      await id.verifyMagicLink({ token: "magic-x" }).catch(() => undefined);
      expect(seen.filter((r) => r.url.includes("/links/confirm"))).toHaveLength(1);
      expect(oldGets(seen)).toHaveLength(0);
    },
  );

  it("a network error on the confirm never falls back to a GET", async () => {
    const seen: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init);
      seen.push(`${req.method} ${req.url}`);
      throw new TypeError("network down");
    });
    const id = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      fetch: fetchMock,
      bearer: memoryTokenStore(),
    });
    await id.verifyMagicLink({ token: "magic-net" }).catch(() => undefined);
    expect(seen.filter((r) => r.includes("/magic-link/verify"))).toHaveLength(0);
  });
});
