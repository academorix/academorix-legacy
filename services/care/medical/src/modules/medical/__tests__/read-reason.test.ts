import { describe, expect, it } from "vitest";
import {
  READ_NOTE_MAX,
  cleanReadNote,
  readReason,
  readReasonOutcome,
} from "../functions/read-reason.function";

describe("readReason (F-11)", () => {
  it("is the server's basis alone when the client sends nothing", () => {
    expect(readReason("Medical staff", undefined)).toBe("Medical staff");
    expect(readReason("Medical staff", "   ")).toBe("Medical staff");
  });

  it("never lets the client's text stand as the reason", () => {
    const r = readReason("On duty for this session", "Court order");
    expect(r.startsWith("On duty for this session")).toBe(true);
    expect(r).toBe('On duty for this session · note from the reader: "Court order"');
  });

  it("caps the note and strips control characters, line breaks and quotes", () => {
    const long = "x".repeat(500);
    expect([...(cleanReadNote(long) ?? "")]).toHaveLength(READ_NOTE_MAX);
    expect(cleanReadNote('a\n\u0000b‮c "d"')).toBe("a b c 'd'");
  });
});

describe("readReasonOutcome (ACA-3500)", () => {
  const on = async () => true;
  const off = async () => false;
  const never = async (): Promise<boolean> => {
    throw new Error("the flag is read only when a needed reason is missing");
  };

  it("refuses a code that is not listed, for everyone", async () => {
    expect(await readReasonOutcome("court_order", true, never)).toEqual({
      ok: false,
      refusal: "unknown",
    });
    expect(await readReasonOutcome("Pre-session check", false, never)).toEqual({
      ok: false,
      refusal: "unknown",
    });
  });

  it("keeps a listed code on a staff read without reading the flag", async () => {
    expect(await readReasonOutcome("pre_session_check", true, never)).toEqual({
      ok: true,
      picked: "pre_session_check",
    });
  });

  it("refuses a staff read without a reason only while the flag is on", async () => {
    expect(await readReasonOutcome(undefined, true, on)).toEqual({
      ok: false,
      refusal: "required",
    });
    expect(await readReasonOutcome("", true, on)).toEqual({ ok: false, refusal: "required" });
    expect(await readReasonOutcome(undefined, true, off)).toEqual({ ok: true, picked: null });
  });

  it("drops a code on a read that needs none (guardian, on-duty coach)", async () => {
    expect(await readReasonOutcome("emergency", false, never)).toEqual({ ok: true, picked: null });
    expect(await readReasonOutcome(undefined, false, never)).toEqual({ ok: true, picked: null });
  });
});
