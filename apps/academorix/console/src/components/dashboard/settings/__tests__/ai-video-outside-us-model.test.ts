import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AiSettings } from "@academorix/api";
import { VIDEO_OUTSIDE_US_WORDING_VERSION } from "@academorix/domain";

import {
  canTurnOnVideoOutsideUs,
  videoOutsideUsAction,
  videoOutsideUsBody,
  videoOutsideUsState,
  videoWordsNeedReload,
} from "../ai-video-outside-us-model";

const base: AiSettings = {
  enabled: true,
  noticeOutdated: false,
  canManage: true,
  videoOutsideUs: {
    on: false,
    wordingVersion: VIDEO_OUTSIDE_US_WORDING_VERSION,
    wordingOutdated: false,
  },
  provider: "anthropic",
  providerChoice: "default",
  capabilityProviders: [],
  defaultProvider: "anthropic",
  canChooseProvider: false,
  choices: [],
  monthlyCap: 500,
  providers: [],
  usage: null,
};

const withVideo = (
  v: Partial<AiSettings["videoOutsideUs"]>,
  rest: Partial<AiSettings> = {},
): AiSettings => ({ ...base, ...rest, videoOutsideUs: { ...base.videoOutsideUs, ...v } });

describe("match video AI outside the US (ACA-2499)", () => {
  it("shows the server's effective answer: on, off, or paused for new words", () => {
    assert.equal(videoOutsideUsState(withVideo({ on: true }).videoOutsideUs), "on");
    assert.equal(videoOutsideUsState(withVideo({}).videoOutsideUs), "off");
    assert.equal(
      videoOutsideUsState(withVideo({ on: false, wordingOutdated: true }).videoOutsideUs),
      "outdated",
    );
    // `on` wins: the server never says both, but on is what runs.
    assert.equal(
      videoOutsideUsState(withVideo({ on: true, wordingOutdated: true }).videoOutsideUs),
      "on",
    );
  });

  it("lets only a manager whose page shows the server's current words turn it on", () => {
    assert.equal(canTurnOnVideoOutsideUs(base), true);
    assert.equal(canTurnOnVideoOutsideUs({ ...base, canManage: false }), false);
    assert.equal(canTurnOnVideoOutsideUs(withVideo({ wordingVersion: "" })), false);
    // The server's words changed after this build: what this page shows is not what is current.
    assert.equal(canTurnOnVideoOutsideUs(withVideo({ wordingVersion: "2099-01-01.1" })), false);
  });

  it("offers a reload instead of Accept when the server's words differ from this build's", () => {
    const newer = withVideo({ wordingVersion: "2099-01-01.1" });
    assert.equal(videoWordsNeedReload(newer), true);
    assert.equal(videoOutsideUsAction(newer, true), "none");
    // Paused for new words this build doesn't have yet: still a reload, never the old words.
    const paused = withVideo({ wordingVersion: "2099-01-01.1", wordingOutdated: true });
    assert.equal(videoWordsNeedReload(paused), true);
    assert.equal(videoOutsideUsAction(paused, true), "none");
    assert.equal(videoWordsNeedReload(base), false);
    assert.equal(videoWordsNeedReload(withVideo({ wordingVersion: "" })), false);
    assert.equal(videoWordsNeedReload({ ...newer, canManage: false }), false);
    // Already on: nothing to accept here, and turning off still works.
    const on = withVideo({ on: true, wordingVersion: "2099-01-01.1" });
    assert.equal(videoWordsNeedReload(on), false);
    assert.equal(videoOutsideUsAction(on, false), "save_off");
  });

  it("opens the words before turning on, and turns off at once", () => {
    assert.equal(videoOutsideUsAction(base, true), "open_words");
    assert.equal(videoOutsideUsAction(withVideo({ wordingOutdated: true }), true), "open_words");
    assert.equal(videoOutsideUsAction(withVideo({ on: true }), false), "save_off");
  });

  it("does nothing for a reader without canManage, or a press that changes nothing", () => {
    const reader = { ...base, canManage: false };
    assert.equal(videoOutsideUsAction(reader, true), "none");
    assert.equal(
      videoOutsideUsAction(
        { ...reader, videoOutsideUs: { ...base.videoOutsideUs, on: true } },
        false,
      ),
      "none",
    );
    assert.equal(videoOutsideUsAction(withVideo({ on: true }), true), "none");
    assert.equal(videoOutsideUsAction(base, false), "none");
    assert.equal(videoOutsideUsAction(withVideo({ wordingVersion: "" }), true), "none");
  });

  it("turning on sends the version of the words this build shows, never the server's", () => {
    // The server's version is never echoed: a stale page must not accept words it did not show.
    assert.deepEqual(videoOutsideUsBody(withVideo({ wordingVersion: "v9" }), true), {
      enabled: true,
      monthlyCap: 500,
      videoOutsideUs: true,
      acceptedVideoWording: VIDEO_OUTSIDE_US_WORDING_VERSION,
    });
  });

  it("turning off sends no words, and both keep AI's switch, the limit and the provider", () => {
    const body = videoOutsideUsBody(
      withVideo({ on: true }, { enabled: false, monthlyCap: null }),
      false,
    );
    assert.deepEqual(body, { enabled: false, monthlyCap: null, videoOutsideUs: false });
    assert.equal("provider" in body, false);
    assert.equal("acceptedNotice" in body, false);
  });
});
