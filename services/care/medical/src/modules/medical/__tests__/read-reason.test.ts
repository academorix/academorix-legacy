import { describe, expect, it } from "vitest";
import { READ_NOTE_MAX, cleanReadNote, readReason } from "../functions/read-reason.function";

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
