import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { flagStoreUnreachableForTest } from "../../../../../config/src/modules/flags/services/store";
import { BRAND_IMPORT_FAILED, BRAND_IMPORT_FLAG } from "../actions/brand-import";
import { BrandProviderError, overrideBrandProvider } from "../services/brand-provider";
import { fakeBrandLookups } from "../../../__tests__/fake-brand";

/*
 * Brand import preview (plan 2026-11-11 item 12), Encore test. Flag off (the default): the
 * endpoint answers `not_found` exactly like a route that doesn't exist and the provider is never
 * asked. Flag on: owners / admins only, public domains only, a proposal from the fake provider
 * (never the network, never the secret), replays answer the same without a second lookup, and a
 * provider failure is `unavailable` with a plain message. The platform AI kill switch
 * (`ai.engine`) off, or a flag store that can't be read, is `not_found` with no lookup.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (value: boolean | null, key = BRAND_IMPORT_FLAG) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let owner: { authData: AuthData };
let coach: { authData: AuthData };

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "brand import group",
    slug: testSlug("brandimp"),
    name: "brand import academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  owner = { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
  coach = { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) };
});

afterEach(() => {
  overrideBrandProvider(null);
  fakeBrandLookups.length = 0;
});
afterAll(async () => {
  await flag(null);
});

const preview = (who: { authData: AuthData }, website: string, idempotencyKey = idem()) =>
  tenancy.brandImportPreview({ idempotencyKey, website }, who);

describe("brand import preview: flag off (the default)", () => {
  it("answers not_found for everyone and asks the provider nothing", async () => {
    await flag(null);
    expect(await code(preview(owner, "elite.ae"))).toBe("not_found");
    expect(await code(preview(coach, "elite.ae"))).toBe("not_found");
    expect(await code(preview(owner, "not a site"))).toBe("not_found");
    expect(fakeBrandLookups).toEqual([]);
  });
});

describe("brand import preview: flag on", () => {
  beforeAll(() => flag(true));

  it("gives an owner a proposal for the bare domain; nothing else is sent", async () => {
    const p = await preview(owner, "https://www.Elite.ae/about?ref=x");
    expect(p).toMatchObject({
      domain: "elite.ae",
      name: "Elite Academy",
      logoUrl: "https://media.example.test/elite/logo.png",
      colors: [
        { hex: "#1a7f37", role: "primary" },
        { hex: "#ffd400", role: "secondary" },
      ],
      fonts: [
        { family: "Poppins", role: "heading" },
        { family: "Inter", role: "body" },
      ],
    });
    expect(fakeBrandLookups).toEqual(["elite.ae"]);
  });

  it("refuses a coach (no settings.tenant.edit) before any lookup", async () => {
    expect(await code(preview(coach, "elite.ae"))).toBe("permission_denied");
    expect(fakeBrandLookups).toEqual([]);
  });

  it("refuses an address that is not a public website before any lookup", async () => {
    for (const bad of ["localhost", "http://10.0.0.1", "https://academy.com:8443", "x"])
      expect(await code(preview(owner, bad)), bad).toBe("invalid_argument");
    expect(fakeBrandLookups).toEqual([]);
  });

  it("replays the same Idempotency-Key without a second lookup", async () => {
    const key = idem();
    const a = await preview(owner, "replay.ae", key);
    const b = await preview(owner, "replay.ae", key);
    expect(b).toEqual(a);
    expect(fakeBrandLookups).toEqual(["replay.ae"]);
  });

  it("the platform AI kill switch off (ai.engine): not_found, the provider is never asked", async () => {
    await flag(false, "ai.engine");
    try {
      expect(await code(preview(owner, "elite.ae"))).toBe("not_found");
    } finally {
      await flag(null, "ai.engine");
    }
    expect(fakeBrandLookups).toEqual([]);
  });

  it("an unreadable flag store fails closed: not_found, the provider is never asked", async () => {
    flagStoreUnreachableForTest(true);
    try {
      expect(await code(preview(owner, "elite.ae"))).toBe("not_found");
    } finally {
      flagStoreUnreachableForTest(false);
    }
    expect(fakeBrandLookups).toEqual([]);
  });

  it("answers unavailable with a plain message when the provider fails", async () => {
    overrideBrandProvider({
      name: "broken",
      lookup: async () => {
        throw new BrandProviderError(503);
      },
    });
    const e = await preview(owner, "elite.ae").catch((x: unknown) => x);
    expect((e as { code?: string }).code).toBe("unavailable");
    expect((e as Error).message).toContain(BRAND_IMPORT_FAILED);
  });
});
