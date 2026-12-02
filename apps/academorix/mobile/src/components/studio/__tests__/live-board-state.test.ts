import type { DocSessionState } from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { boardSaveMode } from "../live-board-state";

const state = (status: DocSessionState["status"]) => ({ status }) as DocSessionState;

describe("boardSaveMode", () => {
  it("is off without a live session or when the stream is unavailable", () => {
    expect(boardSaveMode(null)).toBe("off");
    expect(boardSaveMode(state("unavailable"))).toBe("off");
  });

  it("is live once the session is live", () => {
    expect(boardSaveMode(state("live"))).toBe("live");
  });

  it("is offline while connecting or reconnecting", () => {
    expect(boardSaveMode(state("connecting"))).toBe("offline");
    expect(boardSaveMode(state("reconnecting"))).toBe("offline");
  });
});
