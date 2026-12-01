import { describe, expect, it } from "vitest";

import {
  CREDENTIAL_REDIRECT_HEADERS,
  fragmentLink,
  fragmentParams,
  hasQueryCredential,
  legacyCredentialLocation,
  takeFragmentCredentials,
  toFragmentLink,
} from "../link-credentials";

describe("link credentials (ACA-2952)", () => {
  it("builds a link with the credential in the fragment only", () => {
    const link = fragmentLink("https://console.example.com", "/reset-password", { token: "T1" });
    expect(link).toBe("https://console.example.com/reset-password#token=T1");
    const url = new URL(link);
    expect(url.search).toBe("");
    expect(url.pathname).not.toContain("T1");
  });

  it("moves a credential that a path's own query carries", () => {
    expect(fragmentLink("https://x.test", "/a?lang=ar&code=K7", {})).toBe(
      "https://x.test/a?lang=ar#code=K7",
    );
  });

  it("moves query credentials into the fragment and keeps other keys", () => {
    expect(
      toFragmentLink("https://api.test/auth/verify-email?token=abc&callbackURL=https%3A%2F%2Fc"),
    ).toBe("https://api.test/auth/verify-email?callbackURL=https%3A%2F%2Fc#token=abc");
    expect(toFragmentLink("/ai/approve?c=ap.1&s=sig")).toBe("/ai/approve?c=ap.1#s=sig");
    expect(toFragmentLink("https://x.test/plain?lang=en")).toBe("https://x.test/plain?lang=en");
  });

  it("tells whether a link still has a credential in its query", () => {
    expect(hasQueryCredential("/reset-password?token=x")).toBe(true);
    expect(hasQueryCredential("/reset-password#token=x")).toBe(false);
  });

  it("redirects an old path link to the fragment form", () => {
    const rules = { paths: [{ prefix: "/i/", to: "/invite/accept", key: "code" as const }] };
    expect(legacyCredentialLocation("/i/K7QM-4XPA", "", rules)).toBe(
      "/invite/accept#code=K7QM-4XPA",
    );
    expect(legacyCredentialLocation("/i/K7QM-4XPA/", "?lang=ar", rules)).toBe(
      "/invite/accept?lang=ar#code=K7QM-4XPA",
    );
    expect(legacyCredentialLocation("/i/a/b", "", rules)).toBeNull();
    expect(legacyCredentialLocation("/invite", "", rules)).toBeNull();
  });

  it("redirects an old query link to the fragment form, other keys kept", () => {
    const rules = { queries: [{ path: "/reset-password", keys: ["token" as const] }] };
    expect(legacyCredentialLocation("/reset-password", "?token=abc&lang=ar", rules)).toBe(
      "/reset-password?lang=ar#token=abc",
    );
    expect(legacyCredentialLocation("/reset-password", "?lang=ar", rules)).toBeNull();
    expect(legacyCredentialLocation("/sign-in", "?token=abc", rules)).toBeNull();
  });

  it("a prefix rule covers every page under it", () => {
    const rules = { queries: [{ path: "/connect/", keys: ["code" as const] }] };
    expect(legacyCredentialLocation("/connect/wordpress", "?code=c1", rules)).toBe(
      "/connect/wordpress#code=c1",
    );
  });

  it("the redirect is never cached and sends no referrer", () => {
    expect(CREDENTIAL_REDIRECT_HEADERS["Cache-Control"]).toBe("no-store");
    expect(CREDENTIAL_REDIRECT_HEADERS["Referrer-Policy"]).toBe("no-referrer");
  });

  it("takes the credential out of the address at once", () => {
    const calls: string[] = [];
    const w = {
      location: { pathname: "/reset-password", search: "?lang=ar", hash: "#token=abc&x=1" },
      history: {
        replaceState: (_d: unknown, _u: string, url?: string | URL | null) =>
          void calls.push(String(url)),
      },
    };
    expect(takeFragmentCredentials(w)).toEqual({ token: "abc" });
    expect(calls).toEqual(["/reset-password?lang=ar#x=1"]);
  });

  it("also takes an old query credential that reached the page", () => {
    const calls: string[] = [];
    const w = {
      location: { pathname: "/reset-password", search: "?token=old", hash: "" },
      history: {
        replaceState: (_d: unknown, _u: string, url?: string | URL | null) =>
          void calls.push(String(url)),
      },
    };
    expect(takeFragmentCredentials(w, ["token"])).toEqual({ token: "old" });
    expect(calls).toEqual(["/reset-password"]);
  });

  it("leaves an address without a credential alone", () => {
    const calls: string[] = [];
    const w = {
      location: { pathname: "/home", search: "", hash: "#section" },
      history: { replaceState: () => void calls.push("x") },
    };
    expect(takeFragmentCredentials(w)).toEqual({});
    expect(calls).toEqual([]);
    expect(fragmentParams("#a=1").get("a")).toBe("1");
  });
});
