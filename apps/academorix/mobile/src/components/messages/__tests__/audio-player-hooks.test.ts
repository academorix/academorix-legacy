import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AudioModule } from "@/src/functions/voice.function";

const fakeAudio = (tag: string) =>
  ({
    useAudioPlayer: vi.fn((url: string) => ({ tag, url })),
    useAudioPlayerStatus: vi.fn((player: unknown) => ({ player, tag })),
  }) as unknown as AudioModule;

// The module keeps its remembered audio at module level: load a fresh copy per test.
async function fresh() {
  vi.resetModules();
  return import("../audio-player-hooks");
}

describe("remembered audio hooks", () => {
  beforeEach(() => vi.resetModules());

  it("throw a clear error if no module was remembered", async () => {
    const m = await fresh();
    expect(() => m.useRememberedAudioPlayer("u")).toThrow(/not remembered/);
    expect(() => m.useRememberedAudioPlayerStatus({} as never)).toThrow(/not remembered/);
  });

  it("delegate to the module once it is remembered, and remembering twice is harmless", async () => {
    const m = await fresh();
    const audio = fakeAudio("a");
    m.rememberAudio(audio);
    m.rememberAudio(audio);
    expect(m.useRememberedAudioPlayer("https://x/y.m4a")).toEqual({
      tag: "a",
      url: "https://x/y.m4a",
    });
    const player = { id: 1 };
    expect(m.useRememberedAudioPlayerStatus(player as never)).toEqual({ player, tag: "a" });
    expect(audio.useAudioPlayer).toHaveBeenCalledTimes(1);
  });
});

describe("VoicePlayback remembers the module before its first hook", () => {
  const src = readFileSync(
    join(fileURLToPath(new URL(".", import.meta.url)), "..", "voice.tsx"),
    "utf8",
  );
  const body = src.slice(src.indexOf("function VoicePlayback("));

  it("calls rememberAudio(audio) before useRememberedAudioPlayer, with no dependency on the Play press", () => {
    const remember = body.indexOf("rememberAudio(audio)");
    const hook = body.indexOf("useRememberedAudioPlayer(url)");
    expect(remember).toBeGreaterThan(-1);
    expect(remember).toBeLessThan(hook);
    // A Play pressed before the lazy import resolved used to leave nothing remembered.
    const before = src.slice(0, src.indexOf("function VoicePlayback("));
    expect(before).not.toMatch(/onPress=\{[^}]*rememberAudio/);
  });
});
