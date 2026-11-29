import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { ACADEMY_BRANDING_FIELDS } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { serveMember } from "../../config/actions/api";
import type { MemberSources } from "../services/compose";
import { toBranding } from "../services/hints";
import {
  DECLARED_SECRET_NAMES,
  SecretLeakError,
  assertNoSecret,
  findSecret,
} from "../services/sentinel";
import { servicesDir } from "../../../__tests__/test-world";
import { authAs } from "../../../../../../lib/testing";
import { newPublicId } from "@academorix/db";

/* Property 6: no secret-shaped value is ever served (Requirements 3.6, 7.1, 7.2, 7.3). */

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "encore.gen" || n.startsWith("../../config/__tests__"))
      continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith(".ts") && !n.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

describe("Property 6: secret sentinel", () => {
  it("knows every secret() declared in services/", () => {
    const names = new Set<string>();
    for (const f of walk(servicesDir()))
      for (const m of readFileSync(f, "utf8").matchAll(/secret\("([A-Za-z0-9]+)"\)/g))
        names.add(m[1]!);
    expect(names.size).toBeGreaterThan(0);
    expect([...names].filter((n) => !DECLARED_SECRET_NAMES.includes(n))).toEqual([]);
  });

  it("finds secret-shaped values and secret names anywhere, by path", () => {
    const cases: [unknown, string][] = [
      [{ payments: { publishableKey: "sk_live_abc" } }, "$.payments.publishableKey"],
      [{ a: [{ b: "rk_test_x" }] }, "$.a[0].b"],
      [{ hook: "whsec_123" }, "$.hook"],
      [{ flags: { values: { StripeSecretKey: true } } }, "$.flags.values.StripeSecretKey"],
      [{ note: "BetterAuthSecret" }, "$.note"],
    ];
    for (const [payload, path] of cases) {
      expect(findSecret(payload)).toBe(path);
      expect(() => assertNoSecret(payload)).toThrow(SecretLeakError);
    }
    expect(findSecret({ publishableKey: "pk_test_123", name: "Skyline sk" })).toBeNull();
  });

  it("academy branding holds only the public field set", () => {
    const b = toBranding({
      id: "ten_x",
      slug: "elite",
      name: "Elite",
      logoUrl: null,
      brandColor: "#000",
      // extra fields the owner returns must not pass through
      ...({ reportingCurrency: "AED", defaultLocale: "en", members: 120 } as object),
    } as never);
    expect(Object.keys(b).sort()).toEqual([...ACADEMY_BRANDING_FIELDS].sort());
  });

  it("refuses the whole member response (500, no body leak) when an owner returns a secret", async () => {
    const sources: MemberSources = {
      flags: async () => ({ source: "defaults", values: {} }),
      academyProfile: async () => null,
      academyPlan: async () => ({
        plan: "pro",
        status: "active",
        trialEndsAt: null,
        limits: null,
        usage: {},
      }),
      paymentConfig: async () => ({
        connect: "active",
        currencies: ["AED"],
        methods: ["card"],
        prices: null,
      }),
      appearance: async () => null,
      publishableKey: () => "sk_live_oops",
    };
    const r = await serveMember(authAs({ tenantID: newPublicId("tenant") }), undefined, sources);
    expect(r.status).toBe(500);
    expect(r.body).not.toContain("sk_live_oops");
  });
});
