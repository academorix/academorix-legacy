/*
 * Product apps on a path of the academy host (ADR 0079, ui.md 5k): which addresses are a product's, the sign-in
 * `next` rule, where the console's old addresses went, and the stub's loop guard. Pure rules, no page.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isProductNext,
  isProductPath,
  mayReplace,
  movedAddress,
  PRODUCT_APPS,
  productAppOf,
  STUB_LOOP_MS,
  stubMark,
  stubTarget,
} from "../../src/functions/product-apps.function.ts";

test("a prefix owns itself and what is under it, never a longer word", () => {
  for (const p of [
    "/venue",
    "/venue/",
    "/venue/wall",
    "/venue/v_1/edit",
    "/venue?view=3d",
    "/venue#x",
  ])
    assert.equal(isProductPath(p), true, p);
  for (const p of [
    "/",
    "/venues",
    "/venue-bench",
    "/vision",
    "/settings/venue",
    "/academy/facilities",
    "",
  ])
    assert.equal(isProductPath(p), false, p);
  assert.equal(productAppOf("/venue/wall")?.id, "venue");
  assert.equal(productAppOf("/vision"), null);
});

test("every row is one lowercase segment and no row is a prefix of another", () => {
  for (const app of PRODUCT_APPS) assert.match(app.prefix, /^\/[a-z]+$/, app.id);
  for (const a of PRODUCT_APPS)
    for (const b of PRODUCT_APPS)
      if (a !== b)
        assert.equal(`${b.prefix}/`.startsWith(`${a.prefix}/`), false, `${a.id} ${b.id}`);
});

test("a sign-in next into a product keeps a path of slugs and the bounded query only", () => {
  for (const n of [
    "/venue",
    "/venue/wall",
    "/venue/ven_1/edit",
    "/venue?view=3d",
    "/venue/ven_1?tab=plan&view=3d",
    "/venue?page=2&section=a-b&tab=x",
  ])
    assert.equal(isProductNext(n), true, n);
  for (const n of [
    "/",
    "/venues",
    "//venue",
    "/venue//wall",
    "/venue/wall?next=/x",
    "/venue?view=",
    "/venue?view=a b",
    "/venue?view=3d&view=plan",
    "/venue?q=free",
    "/venue?view=3d?x=1",
    "/venue?view=%2e%2e",
    "/venue/..",
    "/venue/wall#x",
    "https://evil.example/venue",
  ])
    assert.equal(isProductNext(n), false, n);
});

test("the two old Venue addresses lead to Venue, keeping the query and fragment", () => {
  assert.equal(movedAddress("/academy/facilities/venue-bench"), "/venue/bench");
  assert.equal(movedAddress("/academy/facilities/venue-bench/"), "/venue/bench");
  assert.equal(
    movedAddress("/academy/facilities/venues/ven_1/edit", "?view=3d", "#a"),
    "/venue/ven_1/edit?view=3d#a",
  );
  for (const p of [
    "/academy/facilities",
    "/academy/facilities/venues/edit",
    "/academy/facilities/venues/a b/edit",
    "/academy/facilities/venues/a.b/edit",
    "/academy/facilities/venues/a/b/edit",
    "/venue/bench",
  ])
    assert.equal(movedAddress(p), null, p);
});

test("a stub sends the browser to a product address or an old address's home, nowhere else", () => {
  assert.equal(stubTarget("/venue", "?view=3d", ""), "/venue?view=3d");
  assert.equal(stubTarget("/venue/wall"), "/venue/wall");
  assert.equal(stubTarget("/academy/facilities/venue-bench"), "/venue/bench");
  assert.equal(stubTarget("/people/athletes"), null);
  assert.equal(stubTarget("/venues"), null);
});

test("the loop guard refuses the same target twice inside the window, and nothing else", () => {
  const now = 1_000_000;
  assert.equal(mayReplace(null, "/venue", now), true);
  assert.equal(mayReplace(stubMark("/venue", now - 100), "/venue", now), false);
  assert.equal(mayReplace(stubMark("/venue", now - STUB_LOOP_MS), "/venue", now), true);
  assert.equal(mayReplace(stubMark("/venue/wall", now - 100), "/venue", now), true);
  for (const bad of ["", "x", "|/venue", "abc|/venue", "NaN|/venue"])
    assert.equal(mayReplace(bad, "/venue", now), true, bad);
});
