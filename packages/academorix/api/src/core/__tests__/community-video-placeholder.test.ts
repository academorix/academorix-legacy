/*
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): the guard on the community video consent words.
 *
 * Until the owner signed them, the `community_video` consent words were a clearly marked placeholder
 * (`COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER`, @academorix/domain) and this test failed whenever the
 * placeholder could reach a family. The owner signed the words on 3 Dec 2026 (FIG-88; the community
 * DPIA's 3 Dec 2026 addition, section 4) and they replaced the placeholder in the domain label, the
 * console's `community` and the phone's `community.phone` locale namespaces (en + ar). The guard now
 * holds that state: the marker never returns, the wording version moved past the placeholder's, and
 * every English copy is the signed English text, word for word (the Arabic copies are the signed
 * Arabic text and must agree between the console and the phone). Changing the words means a new text
 * for the owner to sign and a new `COMMUNITY_VIDEO_CONSENT_TEXT_VERSION`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER,
  COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN,
  COMMUNITY_VIDEO_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_LABELS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../../../../", import.meta.url));
const MESSAGE =
  "ACA-3163: the community video consent words are the owner-signed text (3 Dec 2026); never re-word them";

const consoleFile = (l: string): string =>
  join(ROOT, `apps/academorix/console/assets/lang/${l}/community.json`);
const phoneFile = (l: string): string =>
  join(ROOT, `apps/academorix/mobile/assets/lang/${l}/community.phone.json`);

/** The shipped files that carry the community video consent words, per language. */
const shipped = ["en", "ar"].flatMap((l) => [consoleFile(l), phoneFile(l)]);

/** The placeholder version (2026-12-02.1): the signed words came with a newer one. */
const PLACEHOLDER_VERSION = "2026-12-02.1";

interface ConsoleWords {
  videoConsent: { kindLabel: string; kindDescription: string };
}
interface PhoneWords {
  videoConsent: { label: string; description: string; descriptionSelf: string; askTitle: string };
}
const readJson = <T>(f: string): T => JSON.parse(readFileSync(f, "utf8")) as T;

describe("ACA-3163 community video consent words (signed-text guard)", () => {
  it("reads every file that carries the words (en + ar, console + phone)", () => {
    for (const f of shipped) expect(existsSync(f), f).toBe(true);
  });

  it("the placeholder marker never returns", () => {
    const still = [
      ...shipped.filter((f) =>
        readFileSync(f, "utf8").includes(COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER),
      ),
      ...(JSON.stringify(CONSENT_CENTER_LABELS.community_video).includes(
        COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER,
      )
        ? ["@academorix/domain CONSENT_CENTER_LABELS.community_video"]
        : []),
    ];
    expect(still, MESSAGE).toEqual([]);
  });

  it("signed words have a new wording version: the placeholder's never outlives it", () => {
    expect(COMMUNITY_VIDEO_CONSENT_TEXT_VERSION, MESSAGE).not.toBe(PLACEHOLDER_VERSION);
    expect(COMMUNITY_VIDEO_CONSENT_TEXT_VERSION > PLACEHOLDER_VERSION, MESSAGE).toBe(true);
  });

  it("every English copy is the signed English text", () => {
    const { title, body } = COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN;
    expect(CONSENT_CENTER_LABELS.community_video, MESSAGE).toEqual({
      label: title,
      description: body,
    });
    const c = readJson<ConsoleWords>(consoleFile("en")).videoConsent;
    expect([c.kindLabel, c.kindDescription], MESSAGE).toEqual([title, body]);
    const p = readJson<PhoneWords>(phoneFile("en")).videoConsent;
    expect([p.label, p.askTitle, p.description, p.descriptionSelf], MESSAGE).toEqual([
      title,
      title,
      body,
      body,
    ]);
  });

  it("the Arabic copies agree between the console and the phone", () => {
    const c = readJson<ConsoleWords>(consoleFile("ar")).videoConsent;
    const p = readJson<PhoneWords>(phoneFile("ar")).videoConsent;
    expect(c.kindDescription.length, MESSAGE).toBeGreaterThan(0);
    expect([p.label, p.askTitle, p.description, p.descriptionSelf], MESSAGE).toEqual([
      c.kindLabel,
      c.kindLabel,
      c.kindDescription,
      c.kindDescription,
    ]);
  });
});
