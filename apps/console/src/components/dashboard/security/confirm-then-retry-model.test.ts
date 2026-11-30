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

test("a refusal routes by the account's factors", () => {
  assert.equal(refusalRoute(refused, { totp: true, passkeys: 0 }), "confirm");
  assert.equal(refusalRoute(refused, { totp: true, passkeys: 2 }), "confirm");
  // Passkey only (ACA-2901): the dialog confirms with the passkey, or another way; never a dead end.
  assert.equal(refusalRoute(refused, { totp: false, passkeys: 1 }), "confirm");
  assert.equal(refusalRoute(refused, { totp: false, passkeys: 0 }), "confirm");
  assert.equal(refusalRoute(stale, { totp: true, passkeys: 0 }), "fresh_sign_in");
  assert.equal(refusalRoute({ code: "network" }, { totp: true, passkeys: 0 }), null);
  assert.equal(refusalKey("passkey_sign_in"), "auth.error.secondFactorPasskey");
  assert.equal(refusalKey("fresh_sign_in"), "auth.error.freshSignIn");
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
      route: (e) => refusalRoute(e, { totp: true, passkeys: 0 }),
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
  const route = (e: unknown) => refusalRoute(e, { totp: true, passkeys: 0 });
  await assert.rejects(confirmThenRetry(action, { route, confirm: async () => false }), (e) =>
    isConfirmDeclined(e),
  );
  assert.equal(runs, 1);
  runs = 0;
  await assert.rejects(
    confirmThenRetry(action, { route, confirm: async () => true }),
    (e) => (e as { code?: string }).code === "second_factor_required",
  );
  assert.equal(runs, 2);
});

test("a passkey-only refusal opens the dialog; any other error never does", async () => {
  let asked = false;
  const confirm = async () => {
    asked = true;
    return true;
  };
  let runs = 0;
  await confirmThenRetry(
    async () => {
      runs += 1;
      if (runs === 1) throw refused;
      return "ok";
    },
    { route: (e) => refusalRoute(e, { totp: false, passkeys: 1 }), confirm },
  );
  assert.equal(asked, true);
  asked = false;
  await assert.rejects(
    confirmThenRetry(
      async () => {
        throw new TypeError("Failed to fetch");
      },
      { route: (e) => refusalRoute(e, { totp: true, passkeys: 0 }), confirm },
    ),
  );
  assert.equal(asked, false);
});
