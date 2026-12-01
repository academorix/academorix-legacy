/*
 * The siteverify body for the academy website's forms (ACA-2952 data minimisation): the secret and the
 * token only, never the visitor's IP address. Pure: no Encore runtime, no network, a throwaway secret.
 */
import { describe, expect, it } from "vitest";

import { challengeSiteverifyBody } from "../actions/challenge-siteverify";

const SECRET = "sentinel-site-forms-secret-9c41a0-never-printed";

describe("the website forms siteverify body", () => {
  it("carries the secret and the token, and never remoteip", () => {
    const body = challengeSiteverifyBody({ secret: SECRET, token: "tok" });
    expect([...body.keys()]).toEqual(["secret", "response"]);
    expect(body.get("secret")).toBe(SECRET);
    expect(body.get("response")).toBe("tok");
    expect(body.has("remoteip")).toBe(false);
    expect(body.toString()).not.toMatch(/remoteip/i);
  });

  it("drops an address even when a caller passes one along", () => {
    const withIp = { secret: SECRET, token: "tok", ip: "203.0.113.9" };
    const body = challengeSiteverifyBody(withIp);
    expect(body.has("remoteip")).toBe(false);
    expect(body.toString()).not.toContain("203.0.113.9");
  });
});
