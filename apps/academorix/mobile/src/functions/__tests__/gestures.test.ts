import { describe, expect, it, vi } from "vitest";

const calls: string[] = [];
vi.mock("react-native-gesture-handler", () => ({
  Gesture: {
    Tap: () => (calls.push("Tap"), { kind: "tap" }),
    Pan: () => (calls.push("Pan"), { kind: "pan" }),
    LongPress: () => (calls.push("LongPress"), { kind: "longPress" }),
    Exclusive: (...g: unknown[]) => (calls.push("Exclusive"), { kind: "exclusive", g }),
    Race: (...g: unknown[]) => (calls.push("Race"), { kind: "race", g }),
  },
}));

import {
  exclusiveGestures,
  longPressGesture,
  panGesture,
  raceGestures,
  tapGesture,
} from "../gestures.function";

describe("gesture builders", () => {
  it("each builder is the library call and nothing else", () => {
    expect(tapGesture()).toEqual({ kind: "tap" });
    expect(panGesture()).toEqual({ kind: "pan" });
    expect(longPressGesture()).toEqual({ kind: "longPress" });
    expect(calls).toEqual(["Tap", "Pan", "LongPress"]);
  });

  it("the composers pass their gestures through in order", () => {
    const a = tapGesture();
    const b = panGesture();
    expect(exclusiveGestures(a as never, b as never)).toEqual({ kind: "exclusive", g: [a, b] });
    expect(raceGestures(b as never, a as never)).toEqual({ kind: "race", g: [b, a] });
  });
});
