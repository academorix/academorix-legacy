/*
 * The siteverify body for sign-up and the web sign-in link (ACA-2952 data minimisation): the secret and
 * the token only, never the visitor's IP address. Pure: no Encore runtime, no network, a throwaway secret.
 */
import { describe, expect, it } from "vitest";

import { siteverifyBody } from "../actions/turnstile-siteverify";

const SECRET = "sentinel-turnstile-secret-5d2e7b-never-printed";

describe("the identity siteverify body", () => {
  it("carries the secret and the token, and never remoteip", () => {
    const body = siteverifyBody({ secret: SECRET, token: "tok" });
    expect([...body.keys()]).toEqual(["secret", "response"]);
    expect(body.get("secret")).toBe(SECRET);
    expect(body.get("response")).toBe("tok");
    expect(body.has("remoteip")).toBe(false);
    expect(body.toString()).not.toMatch(/remoteip/i);
  });

  it("drops an address even when a caller passes one along", () => {
    const withIp = { secret: SECRET, token: "tok", remoteIp: "198.51.100.7" };
    const body = siteverifyBody(withIp);
    expect(body.has("remoteip")).toBe(false);
    expect(body.toString()).not.toContain("198.51.100.7");
  });
});
