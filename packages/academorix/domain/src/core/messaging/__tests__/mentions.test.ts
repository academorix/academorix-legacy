import { describe, expect, it } from "vitest";

import { activeMention, applyMention, collectMentions, type MentionMember } from "../mentions";

const m = (userId: string, name: string): MentionMember => ({ userId, name });

describe("activeMention", () => {
  it("is null without an @ in the word", () => {
    expect(activeMention("hello world", 5)).toBeNull();
    expect(activeMention("", 0)).toBeNull();
  });

  it("returns the whole token, its lower-cased query and its range", () => {
    expect(activeMention("hello @John how", 11)).toEqual({
      token: "John",
      query: "john",
      start: 6,
      end: 11,
    });
  });

  it("covers the part of the token after the cursor", () => {
    expect(activeMention("hi @Jonathan", 7)).toEqual({
      token: "Jonathan",
      query: "jonathan",
      start: 3,
      end: 12,
    });
  });

  it("opens at the start of the text and after any whitespace", () => {
    expect(activeMention("@ana", 4)?.start).toBe(0);
    expect(activeMention("hi\n@ana", 7)?.start).toBe(3);
    expect(activeMention("hi\t@ana", 7)?.start).toBe(3);
  });

  it("is null for an address, in any script", () => {
    expect(activeMention("test@example.com", 10)).toBeNull();
    expect(activeMention("مرحبا@example", 10)).toBeNull();
    expect(activeMention("a.b@c", 5)).toBeNull();
  });

  it("is null when the @ follows punctuation or another @", () => {
    expect(activeMention("(@ana", 5)).toBeNull();
    expect(activeMention("@@ana", 5)).toBeNull();
  });

  it("is null for a bare @ or an @ followed by a space", () => {
    expect(activeMention("hello @", 7)).toBeNull();
    expect(activeMention("hello @ world", 7)).toBeNull();
  });

  it("is null once whitespace sits between the @ and the cursor", () => {
    expect(activeMention("@ana smith", 10)).toBeNull();
  });

  it("is null when the cursor is before the @ or outside the text", () => {
    expect(activeMention("hi @ana", 3)).toBeNull();
    expect(activeMention("hi @ana", -1)).toBeNull();
    expect(activeMention("hi @ana", 99)).toBeNull();
    expect(activeMention("hi @ana", 2.5)).toBeNull();
  });

  it("reads Arabic tokens", () => {
    const text = "مرحبا @فاطمة";
    expect(activeMention(text, text.length)).toEqual({
      token: "فاطمة",
      query: "فاطمة",
      start: 6,
      end: text.length,
    });
  });
});

describe("applyMention", () => {
  it("replaces the token with @Name and a trailing space", () => {
    expect(applyMention("hello @jo", 9, m("u1", "John Smith"))).toEqual({
      text: "hello @John Smith ",
      cursor: 18,
    });
  });

  it("replaces the whole token when the cursor is inside it and keeps what follows", () => {
    const result = applyMention("hi @jo rest", 6, m("u1", "John"));
    expect(result).toEqual({ text: "hi @John  rest", cursor: 9 });
  });

  it("changes nothing without an active mention", () => {
    expect(applyMention("hello world", 5, m("u1", "John"))).toEqual({
      text: "hello world",
      cursor: 5,
    });
    expect(applyMention("a@b.c", 3, m("u1", "John"))).toEqual({ text: "a@b.c", cursor: 3 });
    expect(applyMention("hello @", 7, m("u1", "John"))).toEqual({ text: "hello @", cursor: 7 });
  });

  it("inserts an Arabic name", () => {
    expect(applyMention("@فا", 3, m("u1", "فاطمة علي"))).toEqual({
      text: "@فاطمة علي ",
      cursor: 11,
    });
  });
});

describe("collectMentions", () => {
  const john = m("john", "John");
  const johnSmith = m("john-smith", "John Smith");
  const jane = m("jane", "Jane Doe");

  it("returns the user ids of the members named", () => {
    expect(collectMentions("Hello @John Smith and @Jane Doe!", [johnSmith, jane])).toEqual([
      "john-smith",
      "jane",
    ]);
  });

  it("is empty with no mention and ignores unknown names", () => {
    expect(collectMentions("hello world", [john])).toEqual([]);
    expect(collectMentions("hello @Unknown", [john])).toEqual([]);
    expect(collectMentions("", [john])).toEqual([]);
  });

  it("is case-sensitive", () => {
    expect(collectMentions("@john", [john])).toEqual([]);
    expect(collectMentions("@JOHN", [john])).toEqual([]);
  });

  it("de-duplicates repeated mentions, in order of first appearance", () => {
    expect(collectMentions("@Jane Doe @John @Jane Doe @John", [john, jane])).toEqual([
      "jane",
      "john",
    ]);
  });

  it("never returns the sender", () => {
    expect(collectMentions("@John @Jane Doe", [john, jane], "john")).toEqual(["jane"]);
    expect(collectMentions("@John", [john], "other")).toEqual(["john"]);
  });

  it("does not read an address as a mention", () => {
    expect(collectMentions("mail test@John.com", [john])).toEqual([]);
    expect(collectMentions("Email: test@example.com @John", [john])).toEqual(["john"]);
    expect(collectMentions("x@John", [john])).toEqual([]);
  });

  it("needs the @ at the start or after whitespace", () => {
    expect(collectMentions("(@John)", [john])).toEqual([]);
    expect(collectMentions("@John", [john])).toEqual(["john"]);
    expect(collectMentions("hi\n@John", [john])).toEqual(["john"]);
  });

  it("does not match a longer name that merely starts with a member's name", () => {
    expect(collectMentions("@Johnny", [john])).toEqual([]);
    expect(collectMentions("@John2", [john])).toEqual([]);
    expect(collectMentions("@John_", [john])).toEqual([]);
  });

  it("accepts punctuation or whitespace after the name", () => {
    expect(collectMentions("@John, @John. @John! (@John", [john])).toEqual(["john"]);
    expect(collectMentions("see @John!", [john])).toEqual(["john"]);
  });

  it("takes the longest name at each @", () => {
    expect(collectMentions("@John Smith", [john, johnSmith])).toEqual(["john-smith"]);
    expect(collectMentions("@John Smith and @John", [john, johnSmith])).toEqual([
      "john-smith",
      "john",
    ]);
    expect(collectMentions("@John and @John Smith", [johnSmith, john])).toEqual([
      "john",
      "john-smith",
    ]);
  });

  it("names every member who shares the exact name", () => {
    expect(collectMentions("@Sam", [m("a", "Sam"), m("b", "Sam")])).toEqual(["a", "b"]);
  });

  it("matches Arabic names, with a boundary after them", () => {
    const fatima = m("fatima", "فاطمة");
    expect(collectMentions("مرحبا @فاطمة كيف حالك", [fatima])).toEqual(["fatima"]);
    expect(collectMentions("@فاطمة، شكرا", [fatima])).toEqual(["fatima"]);
    expect(collectMentions("@فاطمةالزهراء", [fatima])).toEqual([]);
    expect(collectMentions("مرحبا@فاطمة", [fatima])).toEqual([]);
  });

  it("treats composed and decomposed forms of a name as the same", () => {
    const rene = m("rene", "René");
    expect(collectMentions("@René hi", [rene])).toEqual(["rene"]);
    expect(collectMentions("@René hi", [m("r2", "René")])).toEqual(["r2"]);
  });

  it("does not let a base letter match when a combining mark follows", () => {
    expect(collectMentions("@René", [m("r", "Rene")])).toEqual([]);
  });

  it("ignores members with an empty name", () => {
    expect(collectMentions("@ hello", [m("x", ""), m("y", "  ")])).toEqual([]);
  });

  it("matches a name containing regular-expression characters literally", () => {
    expect(collectMentions("@A.B (x)", [m("ab", "A.B (x)")])).toEqual(["ab"]);
    expect(collectMentions("@AxB", [m("ab", "A.B")])).toEqual([]);
  });
});

describe("collectMentions, the sender's own name (lead F67)", () => {
  const sam = m("sam", "Sam");
  const samLee = m("sam-lee", "Sam Lee");

  it("a sender whose name starts with another member's name never notifies that member", () => {
    // Sam Lee writes "@Sam Lee": the sender's own name is the longest match, then dropped.
    expect(collectMentions("Hi @Sam Lee", [sam, samLee], "sam-lee")).toEqual([]);
  });

  it("the shorter member is still named when the text really says only that name", () => {
    expect(collectMentions("Hi @Sam", [sam, samLee], "sam-lee")).toEqual(["sam"]);
    expect(collectMentions("Hi @Sam and @Sam Lee", [sam, samLee], "sam-lee")).toEqual(["sam"]);
  });

  it("without a sender id nothing is dropped", () => {
    expect(collectMentions("Hi @Sam Lee", [sam, samLee])).toEqual(["sam-lee"]);
  });
});
