import { describe, expect, it } from "vitest";

import { activeMention, applyMention, collectMentions } from "../mentions.function";
import type { ThreadMemberView } from "@academorix/api";

const member = (name: string): ThreadMemberView => ({
  userId: name.toLowerCase().replace(/\s+/g, "-"),
  name,
  kind: "guardian",
  copied: false,
  detail: "",
});

describe("activeMention", () => {
  it("returns null when there is no @", () => {
    expect(activeMention("hello world", 5)).toBeNull();
  });

  it("returns null when @ is preceded by a word char (email)", () => {
    expect(activeMention("test@example.com", 10)).toBeNull();
  });

  it("returns the token after @ at the cursor", () => {
    const result = activeMention("hello @john how are you", 11);
    expect(result).toEqual({ token: "john", query: "john", start: 6, end: 11 });
  });

  it("returns null when @ is at the end with no token", () => {
    expect(activeMention("hello @", 7)).toBeNull();
  });

  it("returns null when @ is followed by whitespace", () => {
    expect(activeMention("hello @ world", 7)).toBeNull();
  });
});

describe("applyMention", () => {
  it("replaces @token with @displayName and trailing space", () => {
    const result = applyMention("hello @jo", 9, member("John Smith"));
    expect(result.text).toContain("@John Smith");
    expect(result.cursor).toBeGreaterThan(9);
  });

  it("does nothing when there is no active mention", () => {
    const result = applyMention("hello world", 5, member("John"));
    expect(result).toEqual({ text: "hello world", cursor: 5 });
  });
});

// collectMentions returns user ids (the wire contract), not names: names were silently dropped server-side.
describe("collectMentions", () => {
  it("collects @mentions from body", () => {
    const members: ThreadMemberView[] = [member("John Smith"), member("Jane Doe")];
    const body = "Hello @John Smith and @Jane Doe!";
    expect(collectMentions(body, members)).toEqual(["john-smith", "jane-doe"]);
  });

  it("ignores @tokens that are not member names", () => {
    const members: ThreadMemberView[] = [member("John Smith")];
    const body = "Hello @John Smith and @Unknown!";
    expect(collectMentions(body, members)).toEqual(["john-smith"]);
  });

  it("ignores @ in emails", () => {
    const members: ThreadMemberView[] = [member("John")];
    const body = "Email: test@example.com @John";
    expect(collectMentions(body, members)).toEqual(["john"]);
  });

  it("returns empty array when no mentions", () => {
    const members: ThreadMemberView[] = [member("John Smith")];
    expect(collectMentions("hello world", members)).toEqual([]);
  });

  it("returns unique mentions", () => {
    const members: ThreadMemberView[] = [member("John")];
    const body = "@John @John @John";
    expect(collectMentions(body, members)).toEqual(["john"]);
  });
});
