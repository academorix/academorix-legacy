import { describe, expect, it } from "vitest";

import { OVERSIGHT_METHOD_DOMAINS } from "../contracts/api";
import { OVERSIGHT_ROUTES, matchRoute, pathFor, routeFor } from "../core/http/routes";

describe("route table helpers", () => {
  it("has a route for every call, in the call's own domain", () => {
    for (const [method, domain] of Object.entries(OVERSIGHT_METHOD_DOMAINS))
      expect(routeFor(method as keyof typeof OVERSIGHT_METHOD_DOMAINS).domain).toBe(domain);
    expect(Object.keys(OVERSIGHT_ROUTES).sort()).toEqual(
      Object.keys(OVERSIGHT_METHOD_DOMAINS).sort(),
    );
  });

  it("matches a path to its route, a static segment before a parameter", () => {
    expect(matchRoute("GET", "/oversight/academies/compare")?.method).toBe("getCompare");
    expect(matchRoute("get", "/oversight/academies/acd_1")).toMatchObject({
      method: "getAcademy",
      params: { academyId: "acd_1" },
    });
    expect(matchRoute("GET", "/oversight/cases/ladder")?.method).toBe("getEnforcementLadder");
    expect(matchRoute("POST", "/oversight/cases/cas_1/steps")?.params).toEqual({ caseId: "cas_1" });
  });

  it("ignores a query string, decodes parameters and answers null for a stranger", () => {
    expect(matchRoute("GET", "/oversight/academies?q=a")?.method).toBe("listAcademies");
    expect(matchRoute("GET", "/oversight/cases/cas%201")?.params).toEqual({
      caseId: "cas 1",
    });
    // ACA-2952 u5: the invitation lookup is a POST with the token in the body; no path holds it.
    expect(matchRoute("POST", "/public/authority/invitations/lookup")?.method).toBe(
      "getInvitation",
    );
    expect(matchRoute("GET", "/public/authority/invitations/a%20b")).toBeNull();
    expect(matchRoute("GET", "/oversight/nothing")).toBeNull();
    expect(matchRoute("DELETE", "/oversight/academies")).toBeNull();
  });

  it("builds a path with the parameters encoded", () => {
    expect(pathFor("getCase", { caseId: "a b/c" })).toBe("/oversight/cases/a%20b%2Fc");
    expect(() => pathFor("getCase", {})).toThrow(/caseId/);
  });
});
