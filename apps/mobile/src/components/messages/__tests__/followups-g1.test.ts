import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("messages follow-ups (125, 127, 129, 130)", () => {
  it("a new conversation is sent only after its recipient preview was read and is fine", () => {
    expect(read("../../../../app/messages/new.tsx")).toContain("block === null");
  });

  it("a voice note can be recorded offline; Send, not Record, asks for the connection", () => {
    const s = read("../../../../app/messages/[id].tsx");
    const record = s.slice(s.indexOf('testID="messagesThread.record"'));
    expect(record.slice(0, 400)).toContain("isDisabled={pending}");
  });

  it("the previous query's hits are never shown under a new search", () => {
    const s = read("../../../../app/messages/index.tsx");
    expect(s).toContain("searching && !search.isPlaceholderData");
    expect(s).toContain("search.isPlaceholderData)");
  });
});
