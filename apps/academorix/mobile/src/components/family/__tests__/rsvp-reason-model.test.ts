import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { sendReason } from "../rsvp-reason-model";

// Verdict F12: a failed save leaves the RSVP reason sheet usable: the same request can be sent again.

describe("RSVP reason send", () => {
  it("sends the trimmed reason and reports saved", async () => {
    const send = vi.fn(async () => true);
    expect(await sendReason("  has a cold  ", send)).toBe("saved");
    expect(send).toHaveBeenCalledWith("has a cold");
  });

  it("reports failed when the write is refused, and a retry sends the same request", async () => {
    const send = vi.fn<(n: string) => Promise<boolean>>().mockResolvedValueOnce(false);
    send.mockResolvedValueOnce(true);
    expect(await sendReason("away", send)).toBe("failed");
    expect(await sendReason("away", send)).toBe("saved");
    expect(send.mock.calls).toEqual([["away"], ["away"]]);
  });

  it("reports failed (and says why) when the write throws, never leaving the sheet stuck", async () => {
    const boom = new Error("queue full");
    const onError = vi.fn();
    expect(await sendReason("away", () => Promise.reject(boom), onError)).toBe("failed");
    expect(onError).toHaveBeenCalledWith(boom);
  });

  it("does not send an empty reason", async () => {
    const send = vi.fn(async () => true);
    expect(await sendReason("   ", send)).toBe("empty");
    expect(send).not.toHaveBeenCalled();
  });
});

describe("RSVP reason sheet source", () => {
  const src = readFileSync(
    join(__dirname, "..", "..", "..", "src", "app", "rsvp-reason.tsx"),
    "utf8",
  );

  it("goes through sendReason, re-enables the button and keeps the typed reason on failure", () => {
    expect(src).toMatch(/void sendReason\(/);
    expect(src).toMatch(/setSending\(false\);\s*if \(outcome === "saved"\) onSaved\(\)/);
    // The reason state is only ever set by typing: a failed save never clears it.
    expect(src.match(/setReason\(/g) ?? []).toHaveLength(0);
    expect(src).toMatch(/onChangeText=\{setReason\}/);
  });

  it("shows a failure toast for a thrown write", () => {
    expect(src).toMatch(/toastFailure\(toast, t\("mobile\.labels\.rsvp\.toast\.failed"\), e\)/);
  });
});
