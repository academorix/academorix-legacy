import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

/*
 * The import API's guide (design canvas, board PortalApi), in the style of contract.test.ts:
 * public documentation, written against `OversightApi`, run for both sample authorities.
 */
describe.each(AUTHORITIES)("the import API's guide (%s)", (authorityId) => {
  const make = () => createFixtureOversightApi({ latencyMs: 0, authorityId });

  it("is a read of the portal domain and needs nobody signed in", async () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getPortalApiGuide).toBe("portal");
    expect(OVERSIGHT_WRITES).not.toContain("getPortalApiGuide");
    const api = make();
    await expect(api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
    const guide = await api.getPortalApiGuide();
    expect(guide.authority.shortName.length).toBeGreaterThan(0);
  });

  it("names the schema after the authority and counts the three doors", async () => {
    const guide = await make().getPortalApiGuide();
    expect(guide.schema).toBe(`${guide.authority.shortName.toLowerCase()}.submission/1`);
    expect(guide.doors).toEqual({ api: 22, portal: 151, academorix: 41, total: 214 });
    expect(guide.vendors.reduce((n, v) => n + v.academies, 0)).toBe(
      guide.doors.api + guide.doors.academorix,
    );
  });

  it("takes the floor and the rate base from the authority's profile", async () => {
    const api = make();
    const guide = await api.getPortalApiGuide();
    // The profile is behind the session (the public sign-in context carries none of it).
    const official = (await api.demo!.listDemoOfficials())[0]!;
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: "portal-guide-profile" });
    const context = await api.getSession();
    expect(guide.floor).toBe(context.profile.minCount);
    expect(guide.rateBase).toBe(context.profile.rateBase);
  });

  it("gives every error of the board once, with its status", async () => {
    const { errors } = await make().getPortalApiGuide();
    expect(errors.map((e) => [e.code, e.http])).toEqual([
      ["names_not_accepted", 422],
      ["unknown_field", 422],
      ["totals_mismatch", 422],
      ["wrong_academy", 403],
      ["key_revoked", 401],
      ["key_expired", 401],
      ["already_reviewed", 409],
      ["late", 202],
      ["duplicate", 200],
    ]);
    const mismatch = errors.find((e) => e.code === "totals_mismatch")!;
    expect(mismatch.params).toEqual({ rows: 240, total: 242 });
  });

  it("holds counts and statuses only: no name, no child, no key", async () => {
    const guide = await make().getPortalApiGuide();
    const json = JSON.stringify(guide);
    expect(json).not.toMatch(/ATH-/);
    // A key is shown by its ending only.
    expect(guide.hardCase.keyId).toHaveLength(4);
    expect(guide.late.daysLate).toBeGreaterThan(0);
    expect(guide.hardCase.licenceNumber.length).toBeGreaterThan(0);
  });
});
