import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { ENGINE_FLAG_KEYS } from "../functions/flag-reads";

/*
 * ACA-2368: the engine reads its flags with one flag-store read per request. The list must hold
 * every key the engine reads (else that key costs its own call again), and the batch must answer
 * exactly what the one-key calls answer, for the caller's own academy, `source` included.
 */

const READ = /flags\.capability(?:Flag|Text|Number)\(\{ key: "([a-zA-Z0-9_.]+)"/g;

describe("ENGINE_FLAG_KEYS", () => {
  it("lists every flag the engine reads, and nothing it doesn't", () => {
    const read = new Set<string>();
    for (const f of readdirSync(__dirname))
      if (f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "../functions/flag-reads.ts")
        for (const m of readFileSync(join(__dirname, f), "utf8").matchAll(READ)) read.add(m[1]!);
    expect([...read].sort()).toEqual([...ENGINE_FLAG_KEYS].sort());
    // The config batch takes at most 40 keys.
    expect(ENGINE_FLAG_KEYS.length).toBeLessThanOrEqual(40);
  });
});

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

describe("config.capabilityValues and the per-request reads", () => {
  it("answers what the one-key reads answer for the caller's academy, with the store as source", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "flag reads group",
      slug: testSlug("aiflagr"),
      name: "flag reads academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const me = authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant("owner", t.rootPath)],
    });
    // An academy-level override the engine reads (token pricing is set per academy).
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: t.tenantId,
        key: "ai.credits.tokenPriced",
        value: true,
        reason: "test",
      },
      { authData: operator },
    );

    const batch = await config.capabilityValues({ keys: [...ENGINE_FLAG_KEYS] }, { authData: me });
    expect(batch.source).toBe("store");
    expect(batch.on["ai.credits.tokenPriced"]).toBe(true);
    // The same answers, key by key, from the one-key reads.
    const one: typeof batch = { source: "store", on: {}, text: {}, number: {} };
    for (const key of ENGINE_FLAG_KEYS)
      if (key in batch.on)
        one.on[key] = (await config.capabilityFlag({ key }, { authData: me })).on;
      else if (key in batch.text)
        one.text[key] = (await config.capabilityText({ key }, { authData: me })).value;
      else one.number[key] = (await config.capabilityNumber({ key }, { authData: me })).value;
    expect(batch).toEqual(one);
    expect(Object.keys({ ...batch.on, ...batch.text, ...batch.number }).sort()).toEqual(
      [...ENGINE_FLAG_KEYS].sort(),
    );

    // A key that is not a capability flag is refused, like the one-key reads.
    await expect(
      config.capabilityValues({ keys: ["not.a.flag"] }, { authData: me }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      config.capabilityValues(
        { keys: Array.from({ length: 41 }, () => "ai.engine") },
        { authData: me },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
