import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { httpStatusOf, routeTemplate } from "../api-key-log";

/* ACA-949: an API key's served request is reduced to its route template and HTTP status. */
describe("routeTemplate", () => {
  it("puts every path parameter back to its name and drops the query", () => {
    expect(
      routeTemplate("/people/athletes/ath_0123456789abcdefghjkmnpqrs", {
        id: "ath_0123456789abcdefghjkmnpqrs",
      }),
    ).toBe("/people/athletes/:id");
    expect(
      routeTemplate("/scheduling/events/evt_1/attendance/ath_2?day=2026-11-25", {
        eventId: "evt_1",
        athleteId: "ath_2",
      }),
    ).toBe("/scheduling/events/:eventId/attendance/:athleteId");
    expect(routeTemplate("/people/athletes", {})).toBe("/people/athletes");
    expect(routeTemplate("/people/athletes?search=Hana", undefined)).toBe("/people/athletes");
  });

  it("matches encoded values and wildcard paths", () => {
    expect(routeTemplate("/sites/pages/hana%40club.test", { slug: "hana@club.test" })).toBe(
      "/sites/pages/:slug",
    );
    expect(routeTemplate("/files/raw/a/b/c.pdf", { path: "a/b/c.pdf" })).toBe("/files/raw/*path");
    expect(routeTemplate("/x/7/y", { n: 7 })).toBe("/x/:n/y");
  });
});

describe("httpStatusOf", () => {
  it("is the status Encore answers for the error", () => {
    expect(httpStatusOf(APIError.notFound("x"))).toBe(404);
    expect(httpStatusOf(APIError.permissionDenied("x"))).toBe(403);
    expect(httpStatusOf(APIError.invalidArgument("x"))).toBe(400);
    expect(httpStatusOf(APIError.resourceExhausted("x"))).toBe(429);
    expect(httpStatusOf(APIError.unauthenticated("x"))).toBe(401);
    expect(httpStatusOf(new Error("boom"))).toBe(500);
  });
});
