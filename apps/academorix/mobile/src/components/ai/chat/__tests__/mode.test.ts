import { describe, expect, it } from "vitest";

import { chatMode } from "../mode";

describe("chatMode", () => {
  it("runs the agent only with the flag on and a realtime connection", () => {
    expect(chatMode({ agent: true, threads: true }, true)).toEqual({ agent: true, saved: true });
    expect(chatMode({ agent: true, threads: false }, true)).toEqual({ agent: true, saved: false });
  });

  it("keeps the sheet as before with ai.agent off or no connection (threads never alone)", () => {
    expect(chatMode({ agent: false, threads: true }, true)).toEqual({ agent: false, saved: false });
    expect(chatMode({ agent: true, threads: true }, false)).toEqual({ agent: false, saved: false });
  });
});
