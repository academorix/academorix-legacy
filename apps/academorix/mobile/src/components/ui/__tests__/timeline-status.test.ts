import { describe, expect, it } from "vitest";

import { stepStatus } from "../timeline-status";

describe("stepStatus", () => {
  it("maps each tracker state to a Timeline tone", () => {
    expect(stepStatus("done")).toBe("success");
    expect(stepStatus("current")).toBe("current");
    expect(stepStatus("skipped")).toBe("muted");
    expect(stepStatus("upcoming")).toBe("default");
  });

  it("tones the current off-path step by kind", () => {
    expect(stepStatus("current", "cancelled")).toBe("danger");
    expect(stepStatus("current", "refund")).toBe("warning");
  });

  it("ignores off-path for steps that are not current", () => {
    expect(stepStatus("done", "refund")).toBe("success");
    expect(stepStatus("upcoming", "cancelled")).toBe("default");
  });
});
