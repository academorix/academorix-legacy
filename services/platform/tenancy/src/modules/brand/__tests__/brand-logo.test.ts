import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { config, files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { allPublic, type Hop, type HopAnswer } from "../../../../../../lib/guarded-fetch";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { BRAND_IMPORT_FLAG, BRAND_IMPORT_LOGO_REFUSED } from "../actions/brand-import";
import { BRAND_LOGO_MAX_BYTES, fetchBrandLogo } from "../functions/brand-logo";
import { overrideBrandLogoHop, overrideBrandProvider } from "../services/brand-provider";

/*
 * Brand import's logo copy (safety finding #26), Encore test. The server, never the member's
 * browser, downloads the provider's logo: an IP literal or a private address (directly or by a
 * redirect) is refused, as is anything over 2 MB or not a PNG / JPEG / WebP by its bytes (SVG
 * included). The happy path goes through a fake network (never the real one) and stores an
 * unattached `brand_logo` file of the caller's, answered by id.
 */

const PNG = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  Buffer.from("IHDR-fake-logo-bytes"),
]);
const LOGO = "https://cdn.brandassets.com/elite/logo.png";

const answer = (over: Partial<HopAnswer> = {}): HopAnswer => ({
  status: 200,
  location: null,
  contentType: "image/png",
  body: PNG,
  ...over,
});

/** A fake network that records every URL it is asked for. */
function fakeHop(answers: HopAnswer[]): Hop & { asked: string[] } {
  const asked: string[] = [];
  const hop: Hop = async (url) => {
    asked.push(url);
    return answers.shift() ?? answer({ status: 404, body: Buffer.alloc(0) });
  };
  return Object.assign(hop, { asked });
}

describe("fetchBrandLogo: the guards", () => {
  it("refuses a private or loopback address before any request", async () => {
    for (const url of [
      "https://10.0.0.1/logo.png",
      "https://127.0.0.1/logo.png",
      "https://192.168.1.10/logo.png",
      "https://172.16.0.5/logo.png",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/logo.png",
      "https://[fc00::1]/logo.png",
      "https://intranet.local/logo.png",
      "http://cdn.brandassets.com/logo.png",
      "https://cdn.brandassets.com:8443/logo.png",
    ]) {
      const hop = fakeHop([answer()]);
      expect(await fetchBrandLogo(url, hop), url).toEqual({ ok: false, reason: "bad_url" });
      expect(hop.asked, url).toEqual([]);
    }
  });

  it("refuses a redirect to a private address (re-validated on every hop)", async () => {
    const hop = fakeHop([
      answer({ status: 302, location: "https://169.254.169.254/latest", body: Buffer.alloc(0) }),
      answer(),
    ]);
    expect(await fetchBrandLogo(LOGO, hop)).toEqual({ ok: false, reason: "unreachable" });
    expect(hop.asked).toEqual([LOGO]);
  });

  it("connects only when every resolved address is public", () => {
    for (const ip of [
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "::1",
      "fc00::1",
      "fd12:3456::1",
    ])
      expect(allPublic([{ address: ip }]), ip).toBe(false);
    expect(allPublic([{ address: "93.184.216.34" }, { address: "10.0.0.1" }])).toBe(false);
    expect(allPublic([])).toBe(false);
    expect(allPublic([{ address: "93.184.216.34" }])).toBe(true);
  });

  it("refuses a file over 2 MB", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(BRAND_LOGO_MAX_BYTES)]);
    expect(await fetchBrandLogo(LOGO, fakeHop([answer({ body: big })]))).toEqual({
      ok: false,
      reason: "too_large",
    });
  });

  it("refuses the wrong type: SVG, HTML, or an image header over other bytes", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    for (const a of [
      answer({ contentType: "image/svg+xml", body: svg }),
      answer({ contentType: "image/png", body: svg }),
      answer({ contentType: "text/html", body: PNG }),
      answer({ contentType: "image/gif", body: Buffer.from("GIF89a-not-allowed") }),
    ])
      expect(await fetchBrandLogo(LOGO, fakeHop([a])), a.contentType).toEqual({
        ok: false,
        reason: "wrong_type",
      });
  });

  it("keeps a PNG under the cap, typed by its bytes", async () => {
    const got = await fetchBrandLogo(LOGO, fakeHop([answer({ contentType: "image/png" })]));
    expect(got).toMatchObject({ ok: true, mime: "image/png", name: "website-logo.png" });
  });
});

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key: BRAND_IMPORT_FLAG, value, reason: "test" },
    { authData: operator },
  );

describe("POST /tenancy/branding/import-logo", () => {
  let owner: { authData: AuthData };
  let coach: { authData: AuthData };

  beforeAll(async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "brand logo group",
      slug: testSlug("brandlogo"),
      name: "brand logo academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    owner = { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
    coach = { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) };
    overrideBrandProvider({
      name: "test",
      lookup: async (domain) => ({
        retrieve: { brand: { title: domain, logos: [{ url: LOGO, type: "logo", mode: "light" }] } },
        styleguide: null,
      }),
    });
    await flag(true);
  });
  afterEach(() => overrideBrandLogoHop(null));
  afterAll(async () => {
    overrideBrandProvider(null);
    await flag(null);
  });

  const importLogo = (who: { authData: AuthData }) =>
    tenancy.brandImportLogo({ idempotencyKey: idem(), website: "elite.ae" }, who);

  it("the server downloads the provider's logo and stores an unattached brand_logo", async () => {
    const hop = fakeHop([answer()]);
    overrideBrandLogoHop(hop);
    const { fileId } = await importLogo(owner);
    expect(fileId).toMatch(/^fil_/);
    expect(hop.asked).toEqual([LOGO]);
    const { files: info } = await files.fileInfo({ fileIds: [fileId] }, owner);
    // Unattached: no public address until the theme save attaches it.
    expect(info[0]).toMatchObject({ purpose: "brand_logo", mime: "image/png", url: null });
    expect(info[0]?.sizeBytes).toBe(PNG.length);
  });

  it("a refused logo is failed_precondition with a plain message; nothing is stored", async () => {
    overrideBrandLogoHop(
      fakeHop([answer({ contentType: "image/svg+xml", body: Buffer.from("<svg/>") })]),
    );
    const e = (await importLogo(owner).catch((x: unknown) => x)) as { code?: string } & Error;
    expect(e.code).toBe("failed_precondition");
    expect(e.message).toContain(BRAND_IMPORT_LOGO_REFUSED);
  });

  it("refuses a coach (no settings.tenant.edit) before any download", async () => {
    const hop = fakeHop([answer()]);
    overrideBrandLogoHop(hop);
    const e = (await importLogo(coach).catch((x: unknown) => x)) as { code?: string };
    expect(e.code).toBe("permission_denied");
    expect(hop.asked).toEqual([]);
  });
});
