import { describe, expect, it } from "vitest";

import { memoryTokenStore } from "../core/client";
import { passkeyErrorName, passkeyFailureReport } from "../core/passkey-errors";
import { createBetterAuthIdentityClient } from "./client";

/*
 * ACA-2765: a failed passkey ceremony is reported value-free. The report the client sends holds the
 * ceremony, the error name and the app, and (signed out, for a sign-in) the challenge of the
 * ceremony the server issued; never a credential id, an email, a message or anything about the
 * person. A report never throws and never changes what the page shows.
 */

interface Call {
  url: string;
  body: string;
}

const CHALLENGE = "c2lnbi1pbi1jaGFsbGVuZ2UtMDAx";
const SECRET_BITS = /cred-|@|sam|detail|private|rawId|userHandle|signature/i;

function server(calls: Call[], recorded = true): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, body: typeof init?.body === "string" ? init.body : "" });
    if (url.includes("/passkeys/native/sign-in/options"))
      return Response.json({
        options: { challenge: CHALLENGE, rpId: "academorix.test" },
        challenge: "pk=z",
      });
    if (url.endsWith("/identity/passkey/client-failed")) return Response.json({ recorded });
    return Response.json({ code: "not_found" }, { status: 404 });
  };
}

const bodyOf = (c: Call | undefined): Record<string, unknown> => {
  const parsed: unknown = c ? JSON.parse(c.body) : null;
  return parsed !== null && typeof parsed === "object" ? { ...parsed } : {};
};

describe("the passkey failure report (ACA-2765)", () => {
  it("a failed native sign-in reports the three facts and the server's challenge, once", async () => {
    const calls: Call[] = [];
    const id = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      apiBaseURL: "https://api.test",
      bearer: memoryTokenStore(),
      fetch: server(calls),
      nativePasskeyGet: async () => {
        // The platform's sheet fails; its message names a person and a credential.
        throw Object.assign(new Error("sam@example.test cred-123 private detail"), {
          name: "NotAllowedError",
        });
      },
    });
    const failure = await id.signInPasskey().catch((e: unknown) => e);
    const facts = passkeyFailureReport(passkeyErrorName(failure), "sign_in", "mobile");
    expect(await id.reportPasskeyFailure(facts)).toBe(true);

    const report = calls.filter((c) => c.url.endsWith("/identity/passkey/client-failed"));
    expect(report).toHaveLength(1);
    expect(bodyOf(report[0])).toEqual({
      ceremony: "sign_in",
      name: "NotAllowedError",
      app: "mobile",
      challenge: CHALLENGE,
    });
    expect(report[0]?.body).not.toMatch(SECRET_BITS);

    // The challenge admits one report: a second carries none.
    await id.reportPasskeyFailure(facts);
    const again = calls.filter((c) => c.url.endsWith("/identity/passkey/client-failed"));
    expect(bodyOf(again[1])).toEqual({
      ceremony: "sign_in",
      name: "NotAllowedError",
      app: "mobile",
    });
  });

  it("a step-up or a new passkey reports no challenge (the session admits it)", async () => {
    const calls: Call[] = [];
    const id = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      apiBaseURL: "https://api.test",
      bearer: memoryTokenStore(),
      fetch: server(calls),
      nativePasskeyGet: async () => {
        throw Object.assign(new Error("x"), { name: "SecurityError" });
      },
    });
    await id.signInPasskey().catch(() => undefined);
    await id.reportPasskeyFailure(passkeyFailureReport("InvalidStateError", "register", "mobile"));
    const report = calls.filter((c) => c.url.endsWith("/identity/passkey/client-failed"));
    expect(bodyOf(report[0])).toEqual({
      ceremony: "register",
      name: "InvalidStateError",
      app: "mobile",
    });
  });

  it("a failed browser sign-in reports the challenge of the options Better Auth fetched", async () => {
    const calls: Call[] = [];
    const base = server(calls);
    const id = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      apiBaseURL: "https://api.test",
      fetch: async (input, init) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.includes("/passkey/generate-authenticate-options")) {
          calls.push({ url, body: "" });
          return Response.json({ challenge: CHALLENGE, rpId: "academorix.test", timeout: 120000 });
        }
        return base(input, init);
      },
    });
    // No WebAuthn here: the ceremony fails in the "browser" after the options arrived.
    await id.signInPasskey().catch(() => undefined);
    expect(calls.some((c) => c.url.includes("/passkey/generate-authenticate-options"))).toBe(true);
    await id.reportPasskeyFailure(passkeyFailureReport("NotSupportedError", "sign_in", "console"));
    const report = calls.filter((c) => c.url.endsWith("/identity/passkey/client-failed"));
    expect(bodyOf(report[0])).toEqual({
      ceremony: "sign_in",
      name: "NotSupportedError",
      app: "console",
      challenge: CHALLENGE,
    });
  });

  it("never throws: a lost connection or a refusal is just not recorded", async () => {
    const offline = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      apiBaseURL: "https://api.test",
      fetch: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    expect(
      await offline.reportPasskeyFailure(passkeyFailureReport("AbortError", "step_up", "ops")),
    ).toBe(false);
    const calls: Call[] = [];
    const dropped = createBetterAuthIdentityClient({
      baseURL: "https://api.test/auth",
      apiBaseURL: "https://api.test",
      fetch: server(calls, false),
    });
    expect(
      await dropped.reportPasskeyFailure(
        passkeyFailureReport("NotAllowedError", "sign_in", "console"),
      ),
    ).toBe(false);
    // Signed out with no ceremony started here: nothing but the three facts.
    expect(bodyOf(calls[0])).toEqual({
      ceremony: "sign_in",
      name: "NotAllowedError",
      app: "console",
    });
  });
});
