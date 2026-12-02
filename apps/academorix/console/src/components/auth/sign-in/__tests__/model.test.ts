import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CODE_LENGTH,
  RESEND_AFTER_S,
  afterCodeSignIn,
  afterLookup,
  codeComplete,
  codeFailure,
  methodPlan,
  passkeyCancelled,
  resendLeft,
} from "../model.ts";

test("the emailed link leads, and the password stays a normal option", () => {
  const plan = methodPlan({ methods: ["password", "magic_link"], providers: [], quick: false });
  assert.equal(plan.code, true);
  assert.equal(plan.password, true);
  assert.equal(plan.primary, "code");
});

test("without the emailed link the password button is the accent one", () => {
  const plan = methodPlan({ methods: ["password"], providers: [], quick: false });
  assert.equal(plan.code, false);
  assert.equal(plan.password, true);
  assert.equal(plan.primary, "password");
});

test("a passkey shows on the method step only when offered and the quick methods are off", () => {
  assert.equal(methodPlan({ methods: ["passkey"], providers: [], quick: false }).passkey, true);
  assert.equal(methodPlan({ methods: ["passkey"], providers: [], quick: true }).passkey, false);
  assert.equal(methodPlan({ methods: ["password"], providers: [], quick: false }).passkey, false);
});

test("UAE PASS shows only where the server lists it; Google and Apple move up with the quick methods", () => {
  const all = ["google", "apple", "uaepass"] as const;
  assert.deepEqual(methodPlan({ methods: [], providers: all, quick: false }).providers, all);
  assert.deepEqual(methodPlan({ methods: [], providers: all, quick: true }).providers, ["uaepass"]);
  assert.deepEqual(methodPlan({ methods: [], providers: ["google"], quick: false }).providers, [
    "google",
  ]);
  assert.deepEqual(methodPlan({ methods: [], providers: [], quick: false }).providers, []);
});

test("every refusal of a typed code reads the same, except a rate limit and a lost connection", () => {
  assert.equal(codeFailure({ rateLimited: false, network: false }), "wrong");
  assert.equal(codeFailure({ rateLimited: true, network: false }), "rate_limited");
  assert.equal(codeFailure({ rateLimited: false, network: true }), "network");
});

test("the code is six Latin digits", () => {
  assert.equal(CODE_LENGTH, 6);
  assert.equal(codeComplete("123456"), true);
  assert.equal(codeComplete("12345"), false);
  assert.equal(codeComplete("1234567"), false);
  assert.equal(codeComplete("12a456"), false);
  assert.equal(codeComplete("١٢٣٤٥٦"), false);
});

test("a new link and code can be asked for after 30 seconds", () => {
  assert.equal(resendLeft(1_000, 1_000), RESEND_AFTER_S);
  assert.equal(resendLeft(1_000 + 10_500, 1_000), RESEND_AFTER_S - 10);
  assert.equal(resendLeft(1_000 + 30_000, 1_000), 0);
  assert.equal(resendLeft(1_000 + 90_000, 1_000), 0);
  // A clock a little behind the send time never shows more than the full wait.
  assert.equal(resendLeft(500, 1_000), RESEND_AFTER_S);
});

test("no account enumeration: a mobile-only or unknown address moves on exactly like a known one", () => {
  assert.equal(afterLookup({ next: "method" }), "method");
  assert.equal(afterLookup({ next: "app_only" }), "method");
  assert.equal(afterLookup({ next: "not_found" }), "method");
  assert.equal(afterLookup({ next: "workspace" }), "workspace");
});

test("a code accepted but no session kept is reported, never counted as a sign-in", () => {
  assert.equal(
    afterCodeSignIn({ meError: "unauthenticated", holdsConsole: false, pendingInvite: false }),
    "session_missing",
  );
  assert.equal(
    afterCodeSignIn({ meError: "unauthenticated", holdsConsole: false, pendingInvite: true }),
    "session_missing",
  );
});

test("a code sign-in of an account without a console role is signed out (no invite open)", () => {
  assert.equal(
    afterCodeSignIn({ meError: null, holdsConsole: false, pendingInvite: false }),
    "app_only",
  );
  // An invitee has no console role until they accept: the invite flow keeps the session.
  assert.equal(
    afterCodeSignIn({ meError: null, holdsConsole: false, pendingInvite: true }),
    "enter",
  );
  assert.equal(
    afterCodeSignIn({ meError: null, holdsConsole: true, pendingInvite: false }),
    "enter",
  );
});

test("a code sign-in with no academy yet finishes sign-up; other read failures go in", () => {
  assert.equal(
    afterCodeSignIn({ meError: "permission_denied", holdsConsole: false, pendingInvite: false }),
    "finish_sign_up",
  );
  assert.equal(
    afterCodeSignIn({ meError: "other", holdsConsole: false, pendingInvite: false }),
    "enter",
  );
});

test("ACA-3091: an invited official with no academy goes on to the invitation, not sign-up", () => {
  assert.equal(
    afterCodeSignIn({ meError: "permission_denied", holdsConsole: false, pendingInvite: true }),
    "enter",
  );
});

test("a closed passkey prompt goes back to the email field with one neutral line (ui.md 5g.8)", () => {
  assert.deepEqual(passkeyCancelled(), { step: "identify", notice: "auth.signIn.passkeyNotUsed" });
});

test("a realm without passwords (an organization's policy) gets no password field (ADR 0056)", () => {
  const plan = methodPlan({
    methods: ["passkey"],
    providers: [],
    quick: false,
    password: false,
  });
  assert.equal(plan.password, false);
  assert.equal(plan.primary, "none");
  assert.equal(plan.passkey, true);
  const linked = methodPlan({
    methods: ["magic_link"],
    providers: [],
    quick: false,
    password: false,
  });
  assert.equal(linked.primary, "code");
});
