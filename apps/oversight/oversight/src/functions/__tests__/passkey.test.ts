import assert from "node:assert/strict";
import { test } from "node:test";

import { codeFaceOf, installCodeDeriver, type HeldSeed } from "../handshake.function.ts";
import {
  deviceProofUnavailable,
  hasDeviceProof,
  installDeviceProof,
  makeBinding,
  proofFailure,
  signChallenge,
} from "../passkey.function.ts";

/*
 * Lead fix O3: a production build holds no demo-grade proof. This file does NOT import `src/functions/demo/device-proofs.function.ts`,
 * so it sees a build with nothing installed (each test file runs in its own process): every proof refuses.
 */

const held = (): HeldSeed => ({
  handshakeId: "h1",
  phase: "start",
  seed: "seed-1",
  rotateSeconds: 30,
  expiresAtMs: Number.POSITIVE_INFINITY,
  publicToken: "t",
});

test("a build with no device proof cannot sign, bind or show a handshake code", () => {
  assert.equal(hasDeviceProof(), false);
  for (const run of [
    () => signChallenge({ challenge: "c", deviceId: "d" }),
    () => makeBinding("b1"),
  ])
    assert.throws(run, (error: unknown) => {
      const e = error as { code?: string; reason?: string };
      return e.code === "failed_precondition" && e.reason === "device_proof_unavailable";
    });
  assert.equal(codeFaceOf(held(), 1_000), null);
});

test("the refusal is the contract's own shape, so the outbox reads it as final", () => {
  const e = deviceProofUnavailable() as Error & { code?: string; reason?: string };
  assert.equal(e.code, "failed_precondition");
  assert.equal(e.reason, "device_proof_unavailable");
});

test("an installed proof is what signs and binds, and removing it takes it away again", () => {
  installDeviceProof({
    makeBinding: (id) => ({ publicKeyId: `k_${id}`, attestation: "unavailable" }),
    sign: ({ challenge, deviceId }) => `${deviceId}/${challenge}`,
  });
  installCodeDeriver(() => "123456");
  assert.equal(hasDeviceProof(), true);
  assert.equal(signChallenge({ challenge: "c", deviceId: "d" }), "d/c");
  assert.equal(makeBinding("b1").publicKeyId, "k_b1");
  assert.equal(codeFaceOf(held(), 1_000)?.code, "123456");
  installDeviceProof(null);
  installCodeDeriver(null);
  assert.equal(hasDeviceProof(), false);
  assert.throws(() => signChallenge({ challenge: "c", deviceId: "d" }));
});

test("a failed proof reads through the one shared passkey map and reports value-free (ACA-2765)", () => {
  const dom = (name: string) => Object.assign(new Error("a detail the page never sends"), { name });
  const cancel = proofFailure(dom("NotAllowedError"), true);
  assert.equal(cancel.failure.cancelled, true);
  assert.equal(cancel.failure.role, "status");
  assert.equal(cancel.failure.copyKey, "passkey.failure.notUsedOther");
  assert.equal(
    proofFailure(dom("NotAllowedError"), false).failure.copyKey,
    "passkey.failure.notUsed",
  );
  const other = proofFailure(dom("SecurityError"), false);
  assert.equal(other.failure.copyKey, "passkey.failure.otherAddress");
  assert.equal(other.failure.role, "alert");
  assert.deepEqual(other.report, { ceremony: "step_up", name: "SecurityError", app: "oversight" });
  // A build with no proof is a browser that can't use one, never "use another way" without one.
  assert.equal(
    proofFailure(deviceProofUnavailable(), false).failure.copyKey,
    "passkey.failure.notSupported",
  );
  assert.equal(
    proofFailure(deviceProofUnavailable(), true).failure.copyKey,
    "passkey.failure.notSupportedOther",
  );
  // The report carries the three facts only.
  assert.deepEqual(Object.keys(other.report).sort(), ["app", "ceremony", "name"]);
});
