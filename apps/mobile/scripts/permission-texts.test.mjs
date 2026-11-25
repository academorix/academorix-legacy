import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Store text: every permission string in app.json (the config plugins' options and the iOS
 * Info.plist keys) names what the permission is for in plain words and never mentions a feature
 * that is off for the pilot (Academorix AI, voice messages, dictation). The store review reads
 * these strings against the features the build ships.
 */

const expo = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8")).expo;

/** Every string that the OS shows as a permission reason. */
function permissionTexts() {
  const out = [];
  for (const plugin of expo.plugins ?? []) {
    if (!Array.isArray(plugin)) continue;
    const [name, options = {}] = plugin;
    for (const [key, value] of Object.entries(options))
      if (typeof value === "string" && /permission$/i.test(key))
        out.push({ at: `${name}.${key}`, value });
  }
  for (const [key, value] of Object.entries(expo.ios?.infoPlist ?? {}))
    if (typeof value === "string" && key.endsWith("UsageDescription")) out.push({ at: key, value });
  return out;
}

const OFF_FOR_PILOT = /\b(AI|voice|dictat\w*|assistant|Sidekick)\b/i;

describe("app.json permission texts", () => {
  it("finds the permission strings it is meant to check", () => {
    const where = permissionTexts().map((t) => t.at);
    expect(where).toEqual(
      expect.arrayContaining([
        "expo-audio.microphonePermission",
        "expo-speech-recognition.microphonePermission",
        "expo-speech-recognition.speechRecognitionPermission",
        "expo-camera.cameraPermission",
        "expo-calendar.calendarPermission",
        "expo-local-authentication.faceIDPermission",
      ]),
    );
  });

  it("names no feature that is off for the pilot", () => {
    for (const { at, value } of permissionTexts()) {
      expect(value, at).not.toMatch(OFF_FOR_PILOT);
      expect(value.trim().length, at).toBeGreaterThan(10);
    }
  });

  it("asks for the microphone in neutral words", () => {
    const mic = permissionTexts().filter((t) => /microphone/i.test(t.at));
    expect(mic.length).toBeGreaterThan(0);
    for (const { at, value } of mic)
      expect(value, at).toBe("Used when you choose to record audio.");
  });
});
