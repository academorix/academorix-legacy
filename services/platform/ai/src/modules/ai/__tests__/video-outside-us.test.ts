import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { AI_VIDEO_WORDING_REQUIRED } from "../actions/api";
import {
  resolveAiConfig,
  VIDEO_OUTSIDE_US_WORDING_VERSION,
  videoOutsideUsOn,
  videoWordingOutdated,
} from "../actions/settings-read";

/*
 * Match video AI outside the US (CTO decision 26 Nov 2026 on ACA-1422): `ai.video.ask.outsideUs`
 * is an academy setting, off by default, that an owner or admin turns on in Settings → AI only with
 * the current words accepted. PUT /ai/settings alone writes it (the generic settings write refuses
 * it); a switch saved on some other way, or with older words, reads as off. The assistant reads
 * the answer through the internal `videoOutsideUs` endpoint.
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  return { ...t, owner: as("owner"), coach: as("coach") };
}

const save = (
  who: AuthData,
  videoOutsideUs: boolean | null,
  acceptedVideoWording: string | null = null,
) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
      videoOutsideUs,
      acceptedVideoWording,
    },
    { authData: who },
  );
const saveDirect = (tenantId: string, values: Record<string, unknown>) =>
  settings.importLegacyOverrides({
    actor: "system:test",
    rows: Object.entries(values).map(([key, value]) => ({
      layer: "tenant" as const,
      tenantId,
      key,
      value,
    })),
  });
const on = async (who: AuthData) => (await ai.videoOutsideUs({ authData: who })).on;

describe("videoOutsideUsOn (pure)", () => {
  const cfg = (entries: Record<string, unknown>) =>
    resolveAiConfig(
      Object.entries(entries).map(([key, value]) => ({ key, value, rowVersion: 1 })),
      null,
    );
  it("on only with the switch on and the current words accepted", () => {
    expect(videoOutsideUsOn(cfg({}))).toBe(false);
    expect(videoOutsideUsOn(cfg({ "ai.video.ask.outsideUs": true }))).toBe(false);
    expect(
      videoOutsideUsOn(
        cfg({
          "ai.video.ask.outsideUs": true,
          "ai.video.ask.outsideUs.wordingAccepted": VIDEO_OUTSIDE_US_WORDING_VERSION,
        }),
      ),
    ).toBe(true);
    const old = cfg({
      "ai.video.ask.outsideUs": true,
      "ai.video.ask.outsideUs.wordingAccepted": "2026-01-01.1",
    });
    expect(videoOutsideUsOn(old)).toBe(false);
    expect(videoWordingOutdated(old)).toBe(true);
    expect(
      videoWordingOutdated(
        cfg({
          "ai.video.ask.outsideUs": false,
          "ai.video.ask.outsideUs.wordingAccepted": "2026-01-01.1",
        }),
      ),
    ).toBe(false);
  });
});

describe("ai.video.ask.outsideUs: an academy setting behind the words (ACA-1422)", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    A = await academy("aivid");
    B = await academy("aividb");
  });

  it("off by default; Settings → AI names the words to accept", async () => {
    expect(await on(A.coach)).toBe(false);
    expect((await ai.aiSettings({ authData: A.owner })).videoOutsideUs).toEqual({
      on: false,
      wordingVersion: VIDEO_OUTSIDE_US_WORDING_VERSION,
      wordingOutdated: false,
    });
  });

  it("turning it on needs the current words; a coach cannot change it", async () => {
    for (const words of [null, "2026-01-01.1"])
      await expect(save(A.owner, true, words)).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_VIDEO_WORDING_REQUIRED,
      });
    expect(await on(A.coach)).toBe(false);
    await expect(save(A.coach, true, VIDEO_OUTSIDE_US_WORDING_VERSION)).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect((await save(A.owner, true, VIDEO_OUTSIDE_US_WORDING_VERSION)).videoOutsideUs.on).toBe(
      true,
    );
    expect(await on(A.coach)).toBe(true);
    // Another academy is untouched.
    expect(await on(B.coach)).toBe(false);
    // A save that does not send the switch keeps it.
    expect((await save(A.owner, null)).videoOutsideUs.on).toBe(true);
    // Off, then on again: the words are asked again.
    expect((await save(A.owner, false)).videoOutsideUs.on).toBe(false);
    expect(await on(A.coach)).toBe(false);
    await expect(save(A.owner, true)).rejects.toMatchObject({ message: AI_VIDEO_WORDING_REQUIRED });
  });

  it("the generic settings write refuses both keys", async () => {
    for (const [key, value] of [
      ["ai.video.ask.outsideUs", true],
      ["ai.video.ask.outsideUs.wordingAccepted", VIDEO_OUTSIDE_US_WORDING_VERSION],
    ] as const)
      await expect(
        settings.putValue(
          { idempotencyKey: idem(), scope: "tenant", key, value },
          { authData: B.owner },
        ),
      ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await on(B.coach)).toBe(false);
  });

  it("a switch saved on some other way, or with older words, reads as off", async () => {
    await saveDirect(B.tenantId, { "ai.video.ask.outsideUs": true });
    expect(await on(B.coach)).toBe(false);
    await saveDirect(B.tenantId, { "ai.video.ask.outsideUs.wordingAccepted": "2026-01-01.1" });
    expect(await on(B.coach)).toBe(false);
    expect((await ai.aiSettings({ authData: B.owner })).videoOutsideUs).toMatchObject({
      on: false,
      wordingOutdated: true,
    });
    expect((await save(B.owner, true, VIDEO_OUTSIDE_US_WORDING_VERSION)).videoOutsideUs).toEqual({
      on: true,
      wordingVersion: VIDEO_OUTSIDE_US_WORDING_VERSION,
      wordingOutdated: false,
    });
    expect(await on(B.coach)).toBe(true);
  });
});
