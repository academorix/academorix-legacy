import { describe, expect, it } from "vitest";

import { clientIpFrom } from "../../lib/rate-limit";
import { limitSignup, SIGNUP_LIMITS } from "./signup";

/*
 * With a valid (32+ character) edge proof, sign-up counts per VISITOR address, not on the shared
 * Worker egress bucket: one visitor spending the allowance does not touch anyone else.
 */
const EGRESS = "2a06:98c0:3600::103";
const PROOF = "sentinel-edge-proof-signup-0a1b2c3d4e5f-never-printed";
const rand = () => Math.random().toString(16).slice(2, 10);

describe("signup behind our Worker with a valid proof", () => {
  it("is counted per visitor IP, not on the egress bucket", async () => {
    const visitor = `203.0.113.${1 + Math.floor(Math.random() * 250)}`;
    const headers = {
      "cf-connecting-ip": EGRESS,
      "x-forwarded-for": visitor,
      "x-academorix-edge-proof": PROOF,
    };
    const ip = clientIpFrom(headers, PROOF);
    expect(ip).toBe(visitor);
    for (let i = 0; i < SIGNUP_LIMITS.ip.max; i++)
      await limitSignup(ip, `v${i}.${rand()}@example.com`);
    await expect(limitSignup(ip, `v-over.${rand()}@example.com`)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    // The egress bucket was never counted: it still has its own (unspent) allowance.
    await expect(limitSignup(EGRESS, `egress.${rand()}@example.com`)).resolves.toBeUndefined();
    // And another visitor behind the same Worker is unaffected.
    const other = clientIpFrom({ ...headers, "x-forwarded-for": "198.51.100.77" }, PROOF);
    expect(other).toBe("198.51.100.77");
    await expect(limitSignup(other, `o.${rand()}@example.com`)).resolves.toBeUndefined();
  });
});
