import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { newRecoveryVerifier, recoveryChallengeOf, recoveryFailure } from "../member-recovery";

/* ACA-2768: the browser's half of member recovery (the verifier, its challenge, the failure word). */

describe("member recovery in the browser", () => {
  it("makes a fresh 43-character base64url verifier each time", () => {
    const a = newRecoveryVerifier();
    const b = newRecoveryVerifier();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.match(b, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, b);
  });

  it("the challenge is the SHA-256 of the verifier, as the server hashes it", async () => {
    const verifier = newRecoveryVerifier();
    const server = createHash("sha256").update(verifier).digest("base64url");
    assert.equal(await recoveryChallengeOf(verifier), server);
  });

  it("names a lost connection, a rate limit and a refused account; anything else is one word", () => {
    assert.equal(recoveryFailure({ network: true, rateLimited: true, code: null }), "network");
    assert.equal(
      recoveryFailure({ network: false, rateLimited: true, code: null }),
      "rate_limited",
    );
    assert.equal(
      recoveryFailure({
        network: false,
        rateLimited: false,
        code: "identity_member_recovery_not_available",
      }),
      "not_available",
    );
    assert.equal(
      recoveryFailure({
        network: false,
        rateLimited: false,
        code: "identity_member_recovery_code_invalid",
      }),
      "wrong",
    );
    assert.equal(recoveryFailure({ network: false, rateLimited: false, code: null }), "wrong");
  });
});
