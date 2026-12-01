import assert from "node:assert/strict";
import test from "node:test";

import {
  accountHasFactor,
  confirmThenRetry,
  isConfirmDeclined,
  offerFailure,
  refusalKey,
  refusalRoute,
} from "../confirm-then-retry-model.ts";

const refused = { code: "second_factor_required" };
const stale = { code: "unauthenticated" };
const codeOf = (e: unknown): unknown =>
  e !== null && typeof e === "object" ? Reflect.get(e, "code") : undefined;

test("a refusal routes to Confirm it's you whatever factor the account has (passkeys run in place)", () => {
  assert.equal(refusalRoute(refused), "confirm");
  assert.equal(refusalRoute({ code: "permission_denied" }, "step_up_required"), "confirm");
  assert.equal(
    refusalRoute({ code: "permission_denied" }, "step_up_authenticator_required"),
    "turn_on_factor",
  );
  assert.equal(refusalRoute(stale), "fresh_sign_in");
  assert.equal(refusalRoute({ code: "network" }), null);
  assert.equal(refusalRoute({ code: "permission_denied" }, "something_else"), null);
  assert.equal(refusalKey("turn_on_factor"), "error.code.step_up_authenticator_required");
  assert.equal(refusalKey("fresh_sign_in"), "auth.error.freshSignIn");
  assert.equal(refusalKey("confirm"), "auth.error.secondFactorRequired");
  assert.equal(refusalKey(null), null);
});

test("refused → Confirm it's you → the same action once more", async () => {
  const calls: string[] = [];
  let attempt = 0;
  const result = await confirmThenRetry(
    async () => {
      attempt += 1;
      calls.push(`action ${attempt}`);
      if (attempt === 1) throw refused;
      return "turned off";
    },
    {
      route: (e) => refusalRoute(e),
      confirm: async () => {
        calls.push("confirm");
        return true;
      },
    },
  );
  assert.equal(result, "turned off");
  assert.deepEqual(calls, ["action 1", "confirm", "action 2"]);
});

test("a closed dialog stops quietly; a second refusal is not retried again", async () => {
  let runs = 0;
  const action = async () => {
    runs += 1;
    throw refused;
  };
  const route = (e: unknown) => refusalRoute(e);
  await assert.rejects(confirmThenRetry(action, { route, confirm: async () => false }), (e) =>
    isConfirmDeclined(e),
  );
  assert.equal(runs, 1);
  runs = 0;
  await assert.rejects(
    confirmThenRetry(action, { route, confirm: async () => true }),
    (e) => codeOf(e) === "second_factor_required",
  );
  assert.equal(runs, 2);
});

test("an act the mailbox can't confirm and any other error never open the dialog", async () => {
  let asked = false;
  const confirm = async () => {
    asked = true;
    return true;
  };
  await assert.rejects(
    confirmThenRetry(
      async () => {
        throw { code: "permission_denied" };
      },
      { route: (e) => refusalRoute(e, "step_up_authenticator_required"), confirm },
    ),
  );
  await assert.rejects(
    confirmThenRetry(
      async () => {
        throw new TypeError("Failed to fetch");
      },
      { route: (e) => refusalRoute(e), confirm },
    ),
  );
  assert.equal(asked, false);
});

// ACA-2769 D2: identity refuses a first passkey or authenticator from a session that has not
// confirmed lately (D1), with the same code as any factor change (body SECOND_FACTOR_REQUIRED).
const firstFactorRefused = { code: "second_factor_required", detail: "SECOND_FACTOR_REQUIRED" };
const wrongPassword = { code: "invalid_credentials" };

test("the refusal line names the emailed code only for an account with no factor yet", () => {
  assert.equal(accountHasFactor({ passkeys: 0, totp: false }), false);
  assert.equal(accountHasFactor({ passkeys: 0, totp: null }), false);
  assert.equal(accountHasFactor({ passkeys: 1, totp: false }), true);
  assert.equal(accountHasFactor({ passkeys: 0, totp: true }), true);
  assert.equal(accountHasFactor(undefined), undefined);
  assert.equal(refusalKey("confirm", false), "auth.error.confirmWithEmailedCode");
  assert.equal(refusalKey("confirm", true), "auth.error.secondFactorRequired");
  // Not known yet: the general line, never a promise of an emailed code.
  assert.equal(refusalKey("confirm", undefined), "auth.error.secondFactorRequired");
  // The other refusals read the same whatever the account has.
  assert.equal(refusalKey("turn_on_factor", false), "error.code.step_up_authenticator_required");
  assert.equal(refusalKey("fresh_sign_in", false), "auth.error.freshSignIn");
  assert.equal(refusalKey(null, false), null);
});

test("a first set-up refused for want of a confirm opens it, then runs with the same input", async () => {
  const sent: string[] = [];
  const calls: string[] = [];
  let attempt = 0;
  // "Turn on" with a password: identity refuses before it reads the password.
  const enable = async (password: string) => {
    attempt += 1;
    sent.push(password);
    if (attempt === 1) throw firstFactorRefused;
    return { totpURI: "otpauth://totp/x?secret=ABC" };
  };
  const r = await confirmThenRetry(() => enable("pw"), {
    route: (e) => refusalRoute(e),
    confirm: async () => {
      calls.push("confirm");
      return true;
    },
  });
  assert.equal(r.totpURI, "otpauth://totp/x?secret=ABC");
  assert.deepEqual(sent, ["pw", "pw"]);
  assert.deepEqual(calls, ["confirm"]);
});

test("after confirming, a wrong password is the caller's to show, never a second dialog", async () => {
  let asked = 0;
  let attempt = 0;
  await assert.rejects(
    confirmThenRetry(
      async () => {
        attempt += 1;
        throw attempt === 1 ? firstFactorRefused : wrongPassword;
      },
      {
        route: (e) => refusalRoute(e),
        confirm: async () => {
          asked += 1;
          return true;
        },
      },
    ),
    (e) => codeOf(e) === "invalid_credentials",
  );
  assert.equal(asked, 1);
  assert.equal(attempt, 2);
});

test("the passkey offer: a closed dialog carries on; a refusal reads as one, not a passkey error", () => {
  assert.deepEqual(offerFailure("declined"), { kind: "carry_on" });
  assert.deepEqual(offerFailure(refusalKey(refusalRoute(firstFactorRefused), false)), {
    kind: "refusal",
    key: "auth.error.confirmWithEmailedCode",
  });
  assert.deepEqual(offerFailure(refusalKey(refusalRoute({ code: "unauthenticated" }))), {
    kind: "refusal",
    key: "auth.error.freshSignIn",
  });
  // Not a refusal (a real passkey failure): the passkey's own reason.
  assert.deepEqual(offerFailure(refusalKey(refusalRoute({ code: "unknown" }))), {
    kind: "passkey",
  });
});
