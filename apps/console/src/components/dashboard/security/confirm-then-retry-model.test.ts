import assert from "node:assert/strict";
import test from "node:test";

import {
  confirmThenRetry,
  isConfirmDeclined,
  refusalKey,
  refusalRoute,
} from "./confirm-then-retry-model.ts";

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
