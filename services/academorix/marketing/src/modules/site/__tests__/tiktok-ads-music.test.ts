/**
 * @file The TikTok advert music rule (ACA-2923): only tracks from TikTok's Commercial Music
 * Library, refused otherwise, and `tiktok-ads-music.ts` is the only writer of TikTok's `music_id`.
 * Pure: no Encore runtime, no network.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, sep } from "node:path";

import { describe, expect, it } from "vitest";

import {
  checkTikTokMusic,
  TIKTOK_MUSIC_LIBRARY,
  tiktokCarouselMusic,
  TikTokMusicRefused,
} from "../actions/tiktok-ads-music";

/** A track the server found in the Commercial Music Library. */
const cml = (musicId = "7301234567890123456") => ({ musicId, library: TIKTOK_MUSIC_LIBRARY });

describe("checkTikTokMusic", () => {
  it("accepts a Commercial Music Library track", () => {
    expect(checkTikTokMusic(cml())).toEqual({ ok: true, musicId: "7301234567890123456" });
  });

  it.each([null, undefined, "7301234567890123456", 7301])("refuses no track (%s)", (choice) => {
    expect(checkTikTokMusic(choice)).toEqual({ ok: false, refusal: "music_missing" });
  });

  it.each(["trending_sound", "custom_upload", "academy_upload", "COMMERCIAL_MUSIC_LIBRARY", ""])(
    "refuses a track from any other library (%s)",
    (library) => {
      expect(checkTikTokMusic({ musicId: "7301234567890123456", library })).toEqual({
        ok: false,
        refusal: "music_not_commercial_library",
      });
    },
  );

  it("refuses a track with no library", () => {
    expect(checkTikTokMusic({ musicId: "7301234567890123456" })).toEqual({
      ok: false,
      refusal: "music_not_commercial_library",
    });
  });

  it.each(["", "abc", "https://example.com/song.mp3", "123 456", "1".repeat(33), "../7301"])(
    "refuses a malformed track id (%s)",
    (musicId) => {
      expect(checkTikTokMusic(cml(musicId))).toEqual({ ok: false, refusal: "music_id_malformed" });
    },
  );

  it("refuses a non-string track id", () => {
    expect(checkTikTokMusic({ musicId: 7301, library: TIKTOK_MUSIC_LIBRARY })).toEqual({
      ok: false,
      refusal: "music_id_malformed",
    });
  });

  it.each(["url", "audioUrl", "file", "uploadId", "music_id"])(
    "refuses a library track that carries another source beside it (%s)",
    (key) => {
      expect(checkTikTokMusic({ ...cml(), [key]: "x" })).toEqual({
        ok: false,
        refusal: "music_extra_source",
      });
    },
  );
});

describe("tiktokCarouselMusic", () => {
  it("writes only the library track's id into the creative", () => {
    expect(tiktokCarouselMusic(cml("42"))).toEqual({ music_id: "42" });
  });

  it("throws the refusal for anything else, and never builds the creative", () => {
    let thrown: unknown;
    try {
      tiktokCarouselMusic({ musicId: "42", library: "trending_sound" });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TikTokMusicRefused);
    expect((thrown as TikTokMusicRefused).refusal).toBe("music_not_commercial_library");
  });
});

/** The service folder (encore.service.ts and src/), four levels above this __tests__ folder. */
const SERVICE_ROOT = join(__dirname, "../../../..");

/** This service's code (tests aside), every folder of it, by file name. */
function sources(): { file: string; text: string }[] {
  return readdirSync(SERVICE_ROOT, { recursive: true, encoding: "utf8" })
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.endsWith(".test.ts") &&
        !f.split(sep).some((d) => d === "__tests__" || d === "node_modules"),
    )
    .map((f) => ({ file: basename(f), text: readFileSync(join(SERVICE_ROOT, f), "utf8") }));
}

describe("one writer of TikTok music", () => {
  it("only tiktok-ads-music.ts names TikTok's music_id", () => {
    const writers = sources()
      .filter(({ text }) => /\bmusic_id\b/.test(text))
      .map(({ file }) => file);
    expect(writers).toEqual(["tiktok-ads-music.ts"]);
  });
});
