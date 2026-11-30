import { describe, expect, it } from "vitest";

import { HTTP_ROUTES } from "../routes";

/*
 * A method in `HTTP_ROUTES` counts as served over http (coverage, the `areas` switch). A placeholder
 * impl that only throws would report a method as done while every call fails — so no impl may
 * say "not yet implemented" or throw a bare `Error`. Failures over http are `ApiError`s from the
 * client (or a typed `ApiError` thrown by the route); a method without an endpoint stays OFF this
 * table and falls back to the fixture until its endpoint exists.
 */

const PLACEHOLDER = [/not yet implemented/i, /throw\s+new\s+Error\s*\(/];

describe("HTTP_ROUTES", () => {
  it("has no placeholder impls", () => {
    const offenders = Object.entries(HTTP_ROUTES)
      .filter(([, route]) => route && PLACEHOLDER.some((re) => re.test(String(route.impl))))
      .map(([method]) => method)
      .sort();
    expect(offenders).toEqual([]);
  });
});
