import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { authAs, idem } from "#lib/testing";

import { CloudflareStreamProvider } from "../../live/functions/cloudflare.function";
import {
  chooseVideoProvider,
  fakeVideo,
  videoAvailable,
} from "../../live/services/registry.service";

/*
 * The video provider choice (ADR 0034) with the platform flag `community.video.available`
 * (owner decision 2026-11-15): a valid `CloudflareStream` secret alone never turns Cloudflare
 * Stream on, because it stores video outside the UAE. Under `encore test` the fake is the only
 * provider that may run without the secret.
 */

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = Buffer.from(privateKey.export({ type: "pkcs1", format: "pem" }).toString()).toString(
  "base64",
);
// A syntactically complete configuration: account id | customer code | token | key id | key.
const RAW = `8c6048c0174bc3ae148c88792e7db5a9|abc123|sentinel-cloudflare-0a1b2c-never-printed|kid1|${pem}`;

describe("chooseVideoProvider", () => {
  it("a valid secret with the flag on is Cloudflare Stream", () => {
    expect(chooseVideoProvider(RAW, true)).toBeInstanceOf(CloudflareStreamProvider);
  });

  it("a valid secret with the flag off is not Cloudflare Stream (test env: the fake)", () => {
    const p = chooseVideoProvider(RAW, false);
    expect(p).not.toBeInstanceOf(CloudflareStreamProvider);
    expect(p).toBe(fakeVideo);
  });

  it("no secret, or the literal off, never reaches Cloudflare whatever the flag says", () => {
    expect(chooseVideoProvider(undefined, true)).toBe(fakeVideo);
    expect(chooseVideoProvider("off", true)).toBe(fakeVideo);
  });
});

describe("videoAvailable", () => {
  const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
  const flag = (value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "community.video.available",
        value,
        reason: "video registry test",
      },
      { authData: operator },
    );

  it("reads the platform flag with no caller, so a job or subscription sees it", async () => {
    expect(await videoAvailable()).toBe(false);
    await flag(true);
    try {
      expect(await videoAvailable()).toBe(true);
    } finally {
      await flag(null);
    }
    expect(await videoAvailable()).toBe(false);
  });
});
