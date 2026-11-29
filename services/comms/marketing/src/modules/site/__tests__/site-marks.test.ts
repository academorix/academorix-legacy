import { siteMarksProblems } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import {
  NO_MARKS_SOURCE,
  resetSiteMarksSource,
  useSiteMarksSource,
  type SiteMarksSource,
} from "../../../../../../lib/site-marks-source";
import { testSlug } from "../../../../../../lib/testing";
import {
  academyMarkOf,
  coachVerified,
  marksSourceInUse,
  siteMarksOf,
} from "../services/site-marks";
import { demoMarksSource } from "../services/site-marks-demo";

/*
 * The verification marks in the live data (board VerifiedMarksPublic): one reader, the default
 * source says nothing, a source may say more than it should and none of it travels, an unreadable
 * source is no mark, a coach leaves by the public key (never the staff ref), and the demo stand-in
 * is per academy.
 */

const STF_A = "stf_AAAAAAAAAAAA";
const STF_B = "stf_BBBBBBBBBBBB";
const STF_C = "stf_CCCCCCCCCCCC";
const coaches = [
  { ref: STF_A, key: "keyAAAAAAAAA" },
  { ref: STF_B, key: "keyBBBBBBBBB" },
];

const source = (reading: unknown): SiteMarksSource => ({
  read: async () => reading as never,
});

describe("siteMarksOf", () => {
  it("the default source returns no marks", async () => {
    expect(await siteMarksOf("ten_x", coaches, NO_MARKS_SOURCE)).toBeNull();
  });

  it("maps verified coaches to the site's public keys and keeps the academy's date", async () => {
    const out = await siteMarksOf(
      "ten_x",
      coaches,
      source({
        academy: { verified: true, checkedOn: "2026-11-10" },
        coaches: { [STF_A]: { verified: true }, [STF_B]: { verified: false } },
      }),
    );
    expect(out).toEqual({
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: { keyAAAAAAAAA: { verified: true } },
    });
    expect(siteMarksProblems(out)).toEqual([]);
  });

  it("nothing beyond the mark and its date leaves, and no staff ref does", async () => {
    const out = await siteMarksOf(
      "ten_x",
      coaches,
      source({
        academy: {
          verified: true,
          checkedOn: "2026-11-10",
          licence: "TL-445566",
          identityChecked: true,
          checkResult: "clear",
        },
        coaches: {
          [STF_A]: { verified: true, reference: "BG-1", guardianVerified: true },
          [STF_C]: { verified: true },
        },
        documents: ["licence.pdf"],
      }),
    );
    const wire = JSON.stringify(out);
    expect(wire).not.toMatch(/licence|identity|guardian|reference|clear|documents|BG-1|TL-/i);
    expect(wire).not.toContain("stf_");
    // A verified coach the site does not show (STF_C) is never asked about, so never marked.
    expect(Object.keys(out!.coaches)).toEqual(["keyAAAAAAAAA"]);
  });

  it("an unverified academy carries no date; nothing verified is no marks at all", async () => {
    expect(
      await siteMarksOf(
        "ten_x",
        coaches,
        source({ academy: { verified: false, checkedOn: "2026-11-10" }, coaches: {} }),
      ),
    ).toBeNull();
    expect(
      await siteMarksOf(
        "ten_x",
        coaches,
        source({
          academy: { verified: false, checkedOn: "2026-11-10" },
          coaches: { [STF_A]: { verified: true } },
        }),
      ),
    ).toEqual({
      academy: { verified: false, checkedOn: null },
      coaches: { keyAAAAAAAAA: { verified: true } },
    });
  });

  it("a source that throws or answers nonsense is no mark", async () => {
    expect(
      await siteMarksOf("ten_x", coaches, {
        read: async () => {
          throw new Error("down");
        },
      }),
    ).toBeNull();
    expect(await siteMarksOf("ten_x", coaches, source("verified"))).toBeNull();
    expect(await siteMarksOf("ten_x", coaches, source(null))).toBeNull();
  });

  it("a registered platform source wins over the demo stand-in", () => {
    const platform = source(null);
    useSiteMarksSource(platform);
    try {
      expect(marksSourceInUse()).toBe(platform);
    } finally {
      resetSiteMarksSource();
    }
    // Under test (not production) the stand-in answers while no platform source is registered.
    expect(marksSourceInUse()).toBe(demoMarksSource);
  });
});

describe("academyMarkOf and coachVerified", () => {
  it("the academy's mark is the verified flag and its day, nothing else; none when not verified", async () => {
    const verified = source({
      academy: { verified: true, checkedOn: "2026-11-10", licence: "TL-1" },
      coaches: {},
    });
    expect(await academyMarkOf("ten_x", verified)).toEqual({
      verified: true,
      checkedOn: "2026-11-10",
    });
    expect(
      await academyMarkOf(
        "ten_x",
        source({ academy: { verified: false, checkedOn: "2026-11-10" }, coaches: {} }),
      ),
    ).toBeNull();
    expect(await academyMarkOf("ten_x", NO_MARKS_SOURCE)).toBeNull();
    expect(
      await academyMarkOf("ten_x", {
        read: async () => {
          throw new Error("down");
        },
      }),
    ).toBeNull();
  });

  it("a coach is verified only when the source says so for that coach", async () => {
    const s = source({
      academy: { verified: false, checkedOn: null },
      coaches: { [STF_A]: { verified: true }, [STF_B]: { verified: false } },
    });
    expect(await coachVerified("ten_x", STF_A, "keyAAAAAAAAA", s)).toBe(true);
    expect(await coachVerified("ten_x", STF_B, "keyBBBBBBBBB", s)).toBe(false);
    expect(await coachVerified("ten_x", STF_C, "keyCCCCCCCCC", s)).toBe(false);
    expect(await coachVerified("ten_x", STF_A, "keyAAAAAAAAA", NO_MARKS_SOURCE)).toBe(false);
  });
});

describe("the demo stand-in", () => {
  async function academy(tag: string) {
    return tenancy.provisionTenant({
      accountId: null,
      accountName: `${tag} group`,
      slug: testSlug(tag),
      name: `${tag} academy`,
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: { demoWorld: true },
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
  }

  it("records the academy's mark, its day and its verified coaches; replaced as a whole; per academy", async () => {
    const a = await academy("mka");
    const b = await academy("mkb");
    expect(await siteMarksOf(a.tenantId, coaches)).toBeNull();

    const r = await marketing.setSiteDemoMarks({
      tenantId: a.tenantId,
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: [STF_A],
    });
    expect(r).toEqual({ academy: true, coaches: 1 });
    expect(await siteMarksOf(a.tenantId, coaches)).toEqual({
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: { keyAAAAAAAAA: { verified: true } },
    });
    // Another academy sees nothing of it.
    expect(await siteMarksOf(b.tenantId, coaches)).toBeNull();

    // A new set replaces the old one (what is not listed is removed).
    await marketing.setSiteDemoMarks({
      tenantId: a.tenantId,
      academy: { verified: true, checkedOn: "2026-10-28" },
      coaches: [],
    });
    expect(await siteMarksOf(a.tenantId, coaches)).toEqual({
      academy: { verified: true, checkedOn: "2026-10-28" },
      coaches: {},
    });
    // Unverified: no date, no mark.
    await marketing.setSiteDemoMarks({
      tenantId: a.tenantId,
      academy: { verified: false, checkedOn: "2026-10-28" },
      coaches: [],
    });
    expect(await siteMarksOf(a.tenantId, coaches)).toBeNull();
  });

  it("refuses an academy the demo seed did not make: the environment's name is not enough (SI30)", async () => {
    const real = await tenancy.provisionTenant({
      accountId: null,
      accountName: "real group",
      slug: testSlug("mkreal"),
      name: "real academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    await expect(
      marketing.setSiteDemoMarks({
        tenantId: real.tenantId,
        academy: { verified: true, checkedOn: "2026-11-10" },
        coaches: [],
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await siteMarksOf(real.tenantId, coaches)).toBeNull();
  });

  it("refuses a day that is not a day and refs that are not staff refs", async () => {
    const a = await academy("mkc");
    await expect(
      marketing.setSiteDemoMarks({
        tenantId: a.tenantId,
        academy: { verified: true, checkedOn: "10 Nov" },
        coaches: [],
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      marketing.setSiteDemoMarks({
        tenantId: a.tenantId,
        academy: { verified: true, checkedOn: "2026-11-10" },
        coaches: ["ath_AAAAAAAAAAAA"],
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
