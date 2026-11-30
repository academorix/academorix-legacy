import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { ConfigContext, ExpoConfig } from "expo/config";

import appConfig from "../../app.config";

/*
 * ACA-2868: Google Play blocked the Android 1.1.0 production release because the bundles declared
 * FOREGROUND_SERVICE_MEDIA_PLAYBACK. expo-audio's plugin adds it (and FOREGROUND_SERVICE plus a
 * mediaPlayback service) unless `enableBackgroundPlayback` is false, and expo-video's does the same
 * for `supportsBackgroundPlayback`. Nothing in the app plays or records in the background, so the
 * permissions are blocked in the manifest and both plugins are switched off.
 */

const expo: ExpoConfig = JSON.parse(
  readFileSync(new URL("../../app.json", import.meta.url), "utf8"),
).expo;

/** The app config exactly as EAS and prebuild resolve it (app.json through app.config.ts). */
const context: ConfigContext = {
  projectRoot: fileURLToPath(new URL("../..", import.meta.url)),
  staticConfigPath: null,
  packageJsonPath: null,
  config: expo,
};
const resolved = appConfig(context);

type PluginEntry = NonNullable<ExpoConfig["plugins"]>[number];

function pluginOptions(plugins: ExpoConfig["plugins"], name: string): Record<string, unknown> {
  const found = (plugins ?? []).find((p: PluginEntry) => (Array.isArray(p) ? p[0] : p) === name);
  if (!found) throw new Error(`plugin ${name} is not configured`);
  const options = Array.isArray(found) ? found[1] : undefined;
  return options && typeof options === "object" ? { ...options } : {};
}

describe("android blockedPermissions (ACA-2868)", () => {
  for (const source of [
    { label: "app.json", config: expo },
    { label: "app.config.ts (resolved)", config: resolved },
  ]) {
    it(`${source.label} blocks the foreground-service permissions and AD_ID`, () => {
      expect(source.config.android?.blockedPermissions).toEqual(
        expect.arrayContaining([
          "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
          "android.permission.FOREGROUND_SERVICE",
          "com.google.android.gms.permission.AD_ID",
        ]),
      );
    });

    it(`${source.label} never asks for a blocked permission`, () => {
      const blocked = new Set(source.config.android?.blockedPermissions ?? []);
      for (const permission of source.config.android?.permissions ?? [])
        expect(blocked.has(permission), permission).toBe(false);
    });

    it(`${source.label} lists no foreground-service permission`, () => {
      for (const permission of source.config.android?.permissions ?? [])
        expect(permission).not.toMatch(/FOREGROUND_SERVICE/);
    });
  }
});

describe("media plugins keep background playback off (ACA-2868)", () => {
  it("expo-video does not support background playback", () => {
    expect(pluginOptions(expo.plugins, "expo-video").supportsBackgroundPlayback).toBe(false);
  });

  it("expo-audio switches its default-on background playback off, and records only in the foreground", () => {
    const audio = pluginOptions(expo.plugins, "expo-audio");
    // The plugin's default is true, so only an explicit false is safe.
    expect(audio.enableBackgroundPlayback).toBe(false);
    expect(audio.enableBackgroundRecording).toBe(false);
  });

  it("no plugin enables background playback, background recording or a foreground service", () => {
    const enabled: string[] = [];
    for (const plugin of resolved.plugins ?? []) {
      if (!Array.isArray(plugin)) continue;
      const [name, options] = plugin;
      for (const [key, value] of Object.entries(options ?? {}))
        if (/background|foreground/i.test(key) && value === true)
          enabled.push(`${String(name)}.${key}`);
    }
    expect(enabled).toEqual([]);
  });

  it("does not configure expo-av, which would add its own foreground playback service", () => {
    const names = (resolved.plugins ?? []).map((p) => (Array.isArray(p) ? p[0] : p));
    expect(names).not.toContain("expo-av");
  });
});
