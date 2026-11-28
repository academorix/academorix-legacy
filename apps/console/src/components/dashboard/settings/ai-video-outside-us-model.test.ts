import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AiSettings } from "@academorix/api";

import {
  canTurnOnVideoOutsideUs,
  videoOutsideUsAction,
  videoOutsideUsBody,
  videoOutsideUsState,
} from "./ai-video-outside-us-model";

const base: AiSettings = {
  enabled: true,
  noticeOutdated: false,
  canManage: true,
  videoOutsideUs: { on: false, wordingVersion: "2026-11-27.1", wordingOutdated: false },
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

  it("lets only a manager with a words version to accept turn it on", () => {
    assert.equal(canTurnOnVideoOutsideUs(base), true);
    assert.equal(canTurnOnVideoOutsideUs({ ...base, canManage: false }), false);
    assert.equal(canTurnOnVideoOutsideUs(withVideo({ wordingVersion: "" })), false);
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

  it("turning on sends back the words version the server named, never one of its own", () => {
    assert.deepEqual(videoOutsideUsBody(withVideo({ wordingVersion: "v9" }), true), {
      enabled: true,
      monthlyCap: 500,
      videoOutsideUs: true,
      acceptedVideoWording: "v9",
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
