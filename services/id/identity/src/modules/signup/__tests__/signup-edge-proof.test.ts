import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { clientIpFrom, hit, type RateLimitRule } from "#lib/rate-limit";
import { signupAttempts } from "../../../infra/cache";
import { limitSignup, SIGNUP_LIMITS } from "../actions/signup.action";

/*
 * With a valid (32+ character) edge proof, sign-up counts per VISITOR address, not on the shared
 * Worker egress bucket: one visitor spending the allowance does not touch anyone else.
 *
 * Every call counts at one pinned `now` (ACA-2136): read from the wall clock, the burst could
 * straddle an hour boundary on a slow runner. Addresses are random IPv6 documentation addresses,
 * so no other test in the run can have spent this visitor's allowance already.
 */
const EGRESS = "2a06:98c0:3600::103";
const PROOF = "sentinel-edge-proof-signup-0a1b2c3d4e5f-never-printed";
const rand = () => randomBytes(4).toString("hex");
const visitorIp = () =>
  `2001:db8:${rand().slice(0, 4)}:${rand().slice(0, 4)}::${rand().slice(0, 4)}`;

describe("signup behind our Worker with a valid proof", () => {
  it("is counted per visitor IP, not on the egress bucket", async () => {
    const now = Date.now();
    const visitor = visitorIp();
    const headers = {
      "cf-connecting-ip": EGRESS,
      "x-forwarded-for": visitor,
      "x-academorix-edge-proof": PROOF,
    };
    const ip = clientIpFrom(headers, PROOF);
    expect(ip).toBe(visitor);
    for (let i = 0; i < SIGNUP_LIMITS.ip.max; i++)
      await limitSignup(ip, `v${i}.${rand()}@example.com`, now);
    await expect(limitSignup(ip, `v-over.${rand()}@example.com`, now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    // The egress bucket was never counted: it still has its own (unspent) allowance.
    await expect(limitSignup(EGRESS, `egress.${rand()}@example.com`, now)).resolves.toBeUndefined();
    // And another visitor behind the same Worker is unaffected.
    const otherVisitor = visitorIp();
    const other = clientIpFrom({ ...headers, "x-forwarded-for": otherVisitor }, PROOF);
    expect(other).toBe(otherVisitor);
    await expect(limitSignup(other, `o.${rand()}@example.com`, now)).resolves.toBeUndefined();
  });

  it("a sliding rule on the real keyspace refuses a burst across the hour boundary", async () => {
    // The two-window check (platform/service-kit/rate-window.ts) against the sign-up keyspace itself: its 2 h
    // expiry keeps the previous window readable, and a refused hit is taken back off. Fixed
    // windows would admit max just before the boundary and max again just after it.
    const rule = { ...SIGNUP_LIMITS.ip, sliding: true } satisfies RateLimitRule;
    const { windowMs, max } = rule;
    const boundary = (Math.floor(Date.now() / windowMs) + 1) * windowMs;
    const ip = visitorIp();
    for (let i = 0; i < max; i++) await hit(signupAttempts, rule, ip, boundary - 1_000);
    // The carried-over part, max × (1 − e / windowMs), leaves room for one call from
    // e = windowMs / max (180 s for 20 an hour): that long after the boundary, less the 1 s gone.
    const retryAfter = Math.ceil((windowMs / max - 1_000) / 1000);
    await expect(hit(signupAttempts, rule, ip, boundary + 1_000)).rejects.toMatchObject({
      code: "resource_exhausted",
      details: { retryAfter },
    });
    // At that moment the visitor is admitted again (the refused call was not kept on the counter).
    await expect(
      hit(signupAttempts, rule, ip, boundary + 1_000 + retryAfter * 1000),
    ).resolves.toBeUndefined();
  });
});
