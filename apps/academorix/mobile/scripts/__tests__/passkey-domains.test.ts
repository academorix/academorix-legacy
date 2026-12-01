import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PASSKEY_RP_BY_API, passkeyAssociatedDomains } from "../../app.config";

/*
 * ACA-2766: a build's `webcredentials:` entitlement names only the passkey relying party of the
 * API it talks to (EXPO_PUBLIC_API_URL, per EAS environment), so a production build never claims a
 * staging relying party and the reverse. services/platform/service-kit/__tests__/passkey-rp-id.test.ts pins the table against
 * each environment's `passkeyRpId`.
 */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** app.json's `expo.ios.associatedDomains`, checked rather than assumed. */
function associatedDomainsOf(json: unknown): string[] {
  const list =
    isRecord(json) && isRecord(json.expo) && isRecord(json.expo.ios)
      ? json.expo.ios.associatedDomains
      : undefined;
  if (!Array.isArray(list) || !list.every((d): d is string => typeof d === "string"))
    throw new Error("app.json: expo.ios.associatedDomains is not a list of strings");
  return list;
}

const appJson: unknown = JSON.parse(
  readFileSync(new URL("../../app.json", import.meta.url), "utf8"),
);
const BASE = associatedDomainsOf(appJson);
/** The app links app.json lists: the site, and the sign-in host's OAuth / chat-link pages (ACA-2714). */
const APP_LINKS = ["applinks:academorix.com", "applinks:auth.academorix.com"];

describe("passkeyAssociatedDomains", () => {
  it("app.json lists production's relying party and the app links", () => {
    expect(BASE).toEqual([
      "applinks:academorix.com",
      "webcredentials:academorix.com",
      "applinks:auth.academorix.com",
    ]);
  });

  it("a production build: production's relying party only", () => {
    expect(passkeyAssociatedDomains(BASE, "https://api.academorix.com")).toEqual([
      ...APP_LINKS,
      "webcredentials:academorix.com",
    ]);
  });

  it("a staging-aws build: academorix.online only, never production's relying party", () => {
    const out = passkeyAssociatedDomains(BASE, "https://api.academorix.online/");
    expect(out).toEqual([...APP_LINKS, "webcredentials:academorix.online"]);
    expect(out).not.toContain("webcredentials:academorix.com");
  });

  it("the Encore Cloud staging build: staging's rp id (still academorix.com until the host move)", () => {
    expect(passkeyAssociatedDomains(BASE, "https://staging.api.academorix.com")).toEqual([
      ...APP_LINKS,
      `webcredentials:${PASSKEY_RP_BY_API["https://staging.api.academorix.com"]}`,
    ]);
  });

  it("a build whose API is not ours (local Encore, unset) keeps app.json's list", () => {
    expect(passkeyAssociatedDomains(BASE, "http://10.0.2.2:4000")).toEqual(BASE);
    expect(passkeyAssociatedDomains(BASE, undefined)).toEqual(BASE);
    expect(passkeyAssociatedDomains(undefined, "https://api.academorix.com")).toBeUndefined();
  });

  it("only a webcredentials entry is replaced: other entries stay, one relying party is listed", () => {
    const out = passkeyAssociatedDomains(
      ["applinks:academorix.com", "webcredentials:academorix.com", "webcredentials:old.example"],
      "https://api.academorix.online",
    );
    expect(out).toEqual(["applinks:academorix.com", "webcredentials:academorix.online"]);
  });
});
