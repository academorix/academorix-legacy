/** Native-playback rule for the community's video (no HLS library in the console). */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canPlayNatively,
  playbackType,
} from "../../src/components/dashboard/community/playback.ts";

const safari = (t) => (t === "application/vnd.apple.mpegurl" || t === "video/mp4" ? "maybe" : "");
const chrome = (t) => (t === "video/mp4" || t === "video/webm" ? "probably" : "");

test("the media type comes from the path, not the query", () => {
  assert.equal(
    playbackType("https://cdn.example/x/manifest/video.m3u8?token=a.mp4"),
    "application/vnd.apple.mpegurl",
  );
  assert.equal(playbackType("https://cdn.example/clip.MP4"), "video/mp4");
  assert.equal(playbackType("https://cdn.example/stream"), null);
});

test("HLS plays natively only where the browser says so", () => {
  const hls = "https://cdn.example/abc/manifest/video.m3u8";
  assert.equal(canPlayNatively(hls, safari), true);
  assert.equal(canPlayNatively(hls, chrome), false);
});

test("a file format the browser decodes plays; no URL or an unknown format does not", () => {
  assert.equal(canPlayNatively("https://cdn.example/clip.mp4", chrome), true);
  assert.equal(canPlayNatively(null, chrome), false);
  assert.equal(canPlayNatively("https://cdn.example/stream", safari), false);
});
