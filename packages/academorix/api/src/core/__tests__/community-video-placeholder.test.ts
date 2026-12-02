/*
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): the guard on the community video consent's placeholder words.
 *
 * Until the privacy agent's draft is signed by the owner, the `community_video` consent words are a
 * clearly marked placeholder (`COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER`, @academorix/domain): the
 * domain label, the console's `community` and the phone's `community.phone` locale namespaces (en + ar).
 * This test fails only while the placeholder could reach a real family (pattern: media day's
 * `mediaday-placeholder.test.ts`): if any of those words still carries the marker, then community
 * video must be off in every environment and platform-only (`community.video.available`: families are
 * asked about `community_video` only where it is on, `consent-features.listener.ts`) and the
 * `community` module must stay off in production. Signing the words means: replace them (en + ar),
 * bump `COMMUNITY_VIDEO_CONSENT_TEXT_VERSION` (the existing re-ask then asks again any yes given to
 * the placeholder), and only then may an operator turn community video on.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER,
  COMMUNITY_VIDEO_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_LABELS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { CAPABILITY_FLAGS, moduleDefault } from "../flags";

const ROOT = fileURLToPath(new URL("../../../../../../", import.meta.url));
const MESSAGE =
  "ACA-3163: replace the community video consent placeholder with the owner-signed text";

/** The shipped files that carry the community video consent words, per language. */
const FILES = ["en", "ar"].flatMap((l) => [
  `apps/academorix/console/assets/lang/${l}/community.json`,
  `apps/academorix/mobile/assets/lang/${l}/community.phone.json`,
]);

/** The first placeholder version (2026-12-02.1): the signed words must come with a newer one. */
const PLACEHOLDER_VERSION = "2026-12-02.1";

const shipped = FILES.map((f) => join(ROOT, f));
const placeholderIn = [
  ...shipped.filter((f) =>
    readFileSync(f, "utf8").includes(COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER),
  ),
  ...(JSON.stringify(CONSENT_CENTER_LABELS.community_video).includes(
    COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER,
  )
    ? ["@academorix/domain CONSENT_CENTER_LABELS.community_video"]
    : []),
];
const placeholder = placeholderIn.length > 0;

describe("ACA-3163 community video consent words (placeholder guard)", () => {
  it("reads every file that carries the words (en + ar, console + phone)", () => {
    for (const f of shipped) expect(existsSync(f), f).toBe(true);
  });

  it("while a placeholder ships, it can't reach a family", () => {
    if (!placeholder) return;
    const flags = CAPABILITY_FLAGS as Record<
      string,
      { default: Record<string, unknown>; tenantOverridable: boolean }
    >;
    const video = flags["community.video.available"];
    expect(video?.default, `${MESSAGE} (still in: ${placeholderIn.join(", ")})`).toEqual({
      development: false,
      staging: false,
      production: false,
    });
    expect(video?.tenantOverridable, MESSAGE).toBe(false);
    expect(moduleDefault("community", "production"), MESSAGE).toBe(false);
  });

  it("signed words get a new wording version: the placeholder's never outlives it", () => {
    if (placeholder) return;
    expect(COMMUNITY_VIDEO_CONSENT_TEXT_VERSION, MESSAGE).not.toBe(PLACEHOLDER_VERSION);
  });
});
