import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER,
  CONSENT_CENTER_LABELS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): the guard on the community video consent's placeholder.
 *
 * Until the privacy agent's draft is signed by the owner, the community video consent's words are a
 * clearly marked placeholder (`COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER`, @academorix/domain).
 * This test FAILS while the marker is in the domain's label or in any shipped catalogue: the flat
 * catalogues and every unit's locale namespace files (the console's `community` and the phone's
 * `community.phone` namespaces carry the en + ar placeholder). It is deliberately not skipped, so a
 * tree that would ask families with the placeholder is never green: replace the placeholder with
 * the owner-signed text (en + ar), bump `COMMUNITY_VIDEO_CONSENT_TEXT_VERSION`, and it passes.
 */

const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));

/** The shipped catalogue roots: the flat catalogues and each unit's locale namespaces. */
const CATALOGUE_ROOTS = [
  "packages/figentra/i18n/assets/lang",
  "packages/academorix/domain/assets/lang",
  "apps/academorix/console/assets/lang",
  "apps/academorix/mobile/assets/lang",
  "apps/academorix/ops/assets/lang",
];

function jsonFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) jsonFiles(p, out);
    else if (name.endsWith(".json")) out.push(p);
  }
  return out;
}

const MESSAGE =
  "ACA-3163: replace the community video consent placeholder with the owner-signed text";

describe("ACA-3163 community video consent placeholder guard", () => {
  it("reads the shipped catalogues it guards", () => {
    expect(jsonFiles(join(ROOT, CATALOGUE_ROOTS[0]!)).length).toBeGreaterThan(0);
  });

  it("has no placeholder left in the domain's community video label", () => {
    const words = JSON.stringify(CONSENT_CENTER_LABELS.community_video);
    expect(words.includes(COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER), MESSAGE).toBe(false);
  });

  it("has no placeholder left in any shipped catalogue", () => {
    const found = CATALOGUE_ROOTS.flatMap((r) => jsonFiles(join(ROOT, r)))
      .filter((f) => readFileSync(f, "utf8").includes(COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER))
      .map((f) => relative(ROOT, f));
    expect(found, `${MESSAGE} (still in: ${found.join(", ")})`).toEqual([]);
  });
});
