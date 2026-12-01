import { describe, expect, it } from "vitest";

import {
  appendDictation,
  createDictation,
  dictationOptions,
  dictationShown,
  type DictationEngine,
  type DictationStartOptions,
  type DictationState,
} from "../dictation";

/*
 * Dictation (plan ai-full-scope §4): on-device recognition only, no audio kept, and the composer
 * receives text only. A fake engine stands in for the phone's recogniser.
 */

function fakeEngine(over: Partial<{ supported: boolean; permitted: boolean }> = {}) {
  const calls: DictationStartOptions[] = [];
  let on: Parameters<DictationEngine["start"]>[1] | null = null;
  let stopped = 0;
  const engine: DictationEngine = {
    supported: async () => over.supported ?? true,
    permit: async () => over.permitted ?? true,
    start: (options, handlers) => {
      calls.push(options);
      on = handlers;
    },
    stop: () => {
      stopped++;
    },
  };
  return {
    engine,
    calls,
    say: (text: unknown, final = false) => on?.text(text as string, final),
    end: () => on?.end(),
    get stopped() {
      return stopped;
    },
  };
}

const session = (e: DictationEngine) => {
  const texts: unknown[] = [];
  const states: DictationState[] = [];
  const d = createDictation(e, {
    onText: (x) => texts.push(x),
    onState: (s) => states.push(s),
  });
  return { d, texts, states };
};

describe("dictation", () => {
  it("flag-off: no mic while ai.dictation is off, the person turned it off, or the device can't", () => {
    expect(dictationShown({ flag: false, person: true, device: true })).toBe(false);
    expect(dictationShown({ flag: true, person: false, device: true })).toBe(false);
    expect(dictationShown({ flag: true, person: true, device: false })).toBe(false);
    expect(dictationShown({ flag: true, person: null, device: true })).toBe(true);
  });

  it("asks the engine for on-device recognition only and keeps no audio", () => {
    expect(dictationOptions("ar")).toMatchObject({
      lang: "ar-AE",
      requiresOnDeviceRecognition: true,
      recordingOptions: { persist: false },
    });
    expect(dictationOptions("ru").lang).toBe("ru-RU");
    expect(dictationOptions("en").lang).toBe("en-US");
  });

  it("puts text only into the composer, after what was typed", async () => {
    const f = fakeEngine();
    const { d, texts, states } = session(f.engine);
    await d.start("Book", "en");
    expect(f.calls[0]?.requiresOnDeviceRecognition).toBe(true);
    f.say("Tariq on");
    f.say("Tariq on Saturday", true);
    f.say("please");
    f.say({ audio: new Uint8Array([1, 2, 3]) });
    f.end();
    expect(texts).toEqual([
      "Book Tariq on",
      "Book Tariq on Saturday",
      "Book Tariq on Saturday please",
    ]);
    expect(texts.every((x) => typeof x === "string")).toBe(true);
    expect(states).toEqual(["listening", "idle"]);
  });

  it("does nothing on a device without on-device recognition, or without permission", async () => {
    const unsupported = fakeEngine({ supported: false });
    const a = session(unsupported.engine);
    await a.d.start("", "en");
    expect(unsupported.calls).toEqual([]);
    expect(a.states).toEqual(["failed"]);

    const refused = fakeEngine({ permitted: false });
    const b = session(refused.engine);
    await b.d.start("", "en");
    expect(refused.calls).toEqual([]);
    expect(b.states).toEqual(["denied"]);
  });

  it("stop ends the session once", async () => {
    const f = fakeEngine();
    const { d, states } = session(f.engine);
    await d.start("", "en");
    d.stop();
    d.stop();
    expect(f.stopped).toBe(1);
    expect(states).toEqual(["listening", "idle"]);
    expect(appendDictation("Hi  ", "  there ")).toBe("Hi there");
    expect(appendDictation("", "there")).toBe("there");
  });
});
