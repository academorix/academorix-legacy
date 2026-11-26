import assert from "node:assert/strict";
import { test } from "node:test";

import {
  autoPasskeyFallback,
  currentSessionHandle,
  gatePlanFor,
  retirePrevious,
} from "./confirm.ts";
import { enrolStart, tileState } from "./enrol.ts";
import { isLinkPath, LINK_PATH, linkPlan, takeLinkFragment } from "./passwordless.ts";
import { passkeyFallback } from "./sign-in.ts";

/* ACA-2432: Ops sign-in, second-step set-up and the passkey prompt. */

test("an account with no password starts the authenticator at once; any other answer asks for it", () => {
  assert.equal(enrolStart(false), "direct");
  assert.equal(enrolStart(true), "password");
  assert.equal(enrolStart(undefined), "password");
  assert.equal(enrolStart(null), "password");
});

test("one busy choice tile: it shows the wait, the others are disabled", () => {
  type Tile = "totp" | "passkey";
  assert.deepEqual(tileState<Tile>(null, "totp"), { isPending: false, isDisabled: false });
  assert.deepEqual(tileState<Tile>("passkey", "passkey"), { isPending: true, isDisabled: false });
  assert.deepEqual(tileState<Tile>("passkey", "totp"), { isPending: false, isDisabled: true });
});

test("an enrolment under way keeps the gate on it, even once the account has the new passkey", () => {
  assert.deepEqual(gatePlanFor({ passkeys: 1, totp: false }, true), { kind: "enrol" });
  assert.deepEqual(gatePlanFor({ passkeys: 1, totp: false }, false), {
    kind: "confirm",
    passkey: true,
    totp: false,
  });
  assert.deepEqual(gatePlanFor({ passkeys: 0, totp: false }, false), { kind: "enrol" });
});

test("the passkey prompt that opened by itself fails quietly, except offline", () => {
  const notAllowed = Object.assign(new Error("needs a gesture"), { name: "NotAllowedError" });
  assert.equal(autoPasskeyFallback(notAllowed), "quiet");
  assert.equal(autoPasskeyFallback({ code: "cancelled" }), "quiet");
  assert.equal(autoPasskeyFallback({ code: "network" }), "network");
  assert.equal(autoPasskeyFallback(new TypeError("Failed to fetch")), "network");
  assert.equal(autoPasskeyFallback(null), "quiet");
});

test("a closed passkey prompt on the sign-in falls back to the emailed code", () => {
  assert.equal(passkeyFallback("op@figentra.com"), "send_code");
  assert.equal(passkeyFallback(""), "ask_email");
  assert.equal(passkeyFallback("op@"), "ask_email");
});

test("the emailed link: redeemed only with this tab's verifier, never without a token", () => {
  const token = "A".repeat(43);
  const verifier = "v".repeat(43);
  const now = Date.parse("2026-11-26T10:00:00Z");
  const pending = JSON.stringify({ verifier, email: "op@figentra.com", at: now - 60_000 });
  assert.deepEqual(linkPlan(`#t=${token}`, pending, now), { kind: "redeem", token, verifier });
  // Another browser (or a lapsed request): no verifier here, so the code is the way in.
  assert.deepEqual(linkPlan(`#t=${token}`, null, now), { kind: "other_browser" });
  const stale = JSON.stringify({ verifier, email: "op@figentra.com", at: now - 11 * 60_000 });
  assert.deepEqual(linkPlan(`#t=${token}`, stale, now), { kind: "other_browser" });
  assert.deepEqual(linkPlan("", pending, now), { kind: "none" });
  assert.deepEqual(linkPlan("#t=<script>", pending, now), { kind: "none" });
  assert.equal(LINK_PATH, "/sign-in/link");
});

test("the link's token leaves the address as the page loads, before the session is read", () => {
  const calls: string[] = [];
  const history = {
    state: { idx: 0 },
    replaceState: (_s: unknown, _u: string, url: string) => calls.push(url),
  };
  const token = "A".repeat(43);
  assert.equal(
    takeLinkFragment({ pathname: LINK_PATH, hash: `#t=${token}` }, history),
    `#t=${token}`,
  );
  // The path stays (the page still knows it came from the link); the fragment is gone.
  assert.deepEqual(calls, [LINK_PATH]);
  // Anywhere else, or with no fragment, the address is left alone.
  assert.equal(takeLinkFragment({ pathname: "/tenants", hash: `#t=${token}` }, history), "");
  assert.equal(takeLinkFragment({ pathname: LINK_PATH, hash: "" }, history), "");
  assert.deepEqual(calls, [LINK_PATH]);
  // A trailing slash is the same page; the address becomes the plain link path.
  assert.equal(
    takeLinkFragment({ pathname: `${LINK_PATH}/`, hash: `#t=${token}` }, history),
    `#t=${token}`,
  );
  assert.deepEqual(calls, [LINK_PATH, LINK_PATH]);
  assert.equal(isLinkPath(`${LINK_PATH}//`), true);
  assert.equal(isLinkPath("/sign-in/linked"), false);
});

test("after a passkey assertion the earlier session is ended, never anything else", async () => {
  const list = [
    { sessionId: "tok-other-device", current: false },
    { sessionId: "tok-this-page", current: true },
  ];
  assert.equal(currentSessionHandle(list), "tok-this-page");
  assert.equal(currentSessionHandle([]), null);
  const revoked: string[] = [];
  const revoke = async (h: string) => {
    revoked.push(h);
  };
  assert.equal(await retirePrevious("tok-this-page", null, revoke), true);
  assert.deepEqual(revoked, ["tok-this-page"]);
  // Nothing read before the prompt, or the same session: nothing ended.
  assert.equal(await retirePrevious(null, null, revoke), false);
  assert.equal(await retirePrevious("tok-new", "tok-new", revoke), false);
  assert.deepEqual(revoked, ["tok-this-page"]);
  // A refusal changes nothing for the person (the old session still expires on its own).
  assert.equal(
    await retirePrevious("tok-gone", null, async () => {
      throw new Error("not found");
    }),
    false,
  );
});
