import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextFor, openPath, ownsPath, routePathOf, signInUrl } from "../product-path.function.ts";

describe("Venue's path (ADR 0079)", () => {
  it("owns /venue and what is under it, never a neighbour", () => {
    for (const p of ["/venue", "/venue/", "/venue/wall", "/venue/v1/edit?view=3d"])
      assert.equal(ownsPath(p), true);
    for (const p of ["/venues", "/venue-bench", "/settings/venue", "/", "", "/website/venue"])
      assert.equal(ownsPath(p), false);
  });

  it("turns its real addresses into route paths and leaves others alone", () => {
    assert.equal(routePathOf("/venue"), "/");
    assert.equal(routePathOf("/venue/"), "/");
    assert.equal(routePathOf("/venue/wall"), "/wall");
    assert.equal(routePathOf("/venue?view=3d"), "/?view=3d");
    assert.equal(routePathOf("/schedule/calendar"), "/schedule/calendar");
  });

  it("sends a signed-out visitor to the console's sign-in and back", () => {
    assert.equal(signInUrl("/venue/v1", ""), "/sign-in?next=%2Fvenue%2Fv1");
    assert.equal(signInUrl("/venue", "?view=3d"), "/sign-in?next=%2Fvenue%3Fview%3D3d");
  });

  it("carries only the bounded query keys back", () => {
    assert.equal(nextFor("/venue/v1", "?view=3d&q=a%20b&tab=plan"), "/venue/v1?tab=plan&view=3d");
    assert.equal(nextFor("/venue/v1", "?view=" + "x".repeat(65)), "/venue/v1");
    assert.equal(nextFor("/venue/v1", "?page=a%2Fb"), "/venue/v1");
  });

  it("lands on the root of the prefix for any path that is not Venue's or looks off", () => {
    assert.equal(nextFor("/schedule", ""), "/venue");
    assert.equal(nextFor("//evil.example/venue", ""), "/venue");
    assert.equal(nextFor("/venue/a b", ""), "/venue");
    assert.equal(nextFor("/venue/a\\b", ""), "/venue");
  });
});

describe("following a link", () => {
  it("navigates inside the app for Venue's own addresses and loads the document for the console's", () => {
    const seen: string[] = [];
    const go = (p: string) => seen.push("go " + p);
    const assign = (h: string) => seen.push("load " + h);
    openPath("/venue/wall", go, assign);
    openPath("/venue", go, assign);
    openPath("/schedule/calendar", go, assign);
    openPath("/venues", go, assign);
    assert.deepEqual(seen, ["go /wall", "go /", "load /schedule/calendar", "load /venues"]);
  });
});
