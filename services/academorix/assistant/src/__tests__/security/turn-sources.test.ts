import { describe, expect, it } from "vitest";

import {
  channelAllowsWrites,
  chatTurnSources,
  isUntrustedSource,
  toolsForSources,
  writesAllowedWith,
  type TurnSource,
} from "../../modules/ai_consent/functions/security/turn-sources";

/*
 * Threat PI (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): untrusted content never shares a turn
 * with write tools. chat-agent.ts applies it to questions with attachments; every channel adapter
 * (ACA-2717) applies it to forwarded messages and inbound email bodies.
 */

const tools = [
  { kind: "read", name: "children" },
  { kind: "write", name: "book_session" },
  { kind: "ui", name: "open_record" },
  { kind: "write", name: "send_guardian_note" },
];

describe("untrusted content and write tools", () => {
  it("the person, their own records and our help corpus are trusted", () => {
    const trusted: TurnSource[] = ["person", "own_records", "help_corpus"];
    for (const s of trusted) expect(isUntrustedSource(s), s).toBe(false);
    expect(writesAllowedWith(trusted)).toBe(true);
    expect(toolsForSources(tools, trusted)).toEqual(tools);
  });

  it("any untrusted source removes every write and keeps the rest", () => {
    const untrusted: TurnSource[] = [
      "attachment",
      "web",
      "inbound_forwarded",
      "email_body",
      "third_party_text",
    ];
    for (const s of untrusted) {
      expect(isUntrustedSource(s), s).toBe(true);
      expect(writesAllowedWith(["person", s]), s).toBe(false);
      expect(toolsForSources(tools, ["person", "own_records", s]).map((t) => t.name)).toEqual([
        "children",
        "open_record",
      ]);
    }
  });

  it("a chat question with attachments is untrusted; without, it is not", () => {
    expect(writesAllowedWith(chatTurnSources({ attachments: ["fil_1"] }))).toBe(false);
    expect(writesAllowedWith(chatTurnSources({ attachments: [] }))).toBe(true);
    expect(writesAllowedWith(chatTurnSources({}))).toBe(true);
    expect(writesAllowedWith(chatTurnSources({ attachments: null }))).toBe(true);
  });

  it("ACA-2738: an email-channel turn is offered no write tool, whatever the adapter marked", () => {
    expect(channelAllowsWrites("email")).toBe(false);
    for (const c of [undefined, null, "in_app", "whatsapp", "telegram", "apple"])
      expect(channelAllowsWrites(c), String(c)).toBe(true);
    // The adapter marked nothing (a plain, DMARC-passing email from the linked address): still no write.
    const sources = chatTurnSources({ channel: "email" });
    expect(sources).toContain("email_body");
    expect(writesAllowedWith(sources)).toBe(false);
    expect(toolsForSources(tools, sources).map((t) => t.name)).toEqual(["children", "open_record"]);
    expect(writesAllowedWith(chatTurnSources({ channel: "email", untrusted: [] }))).toBe(false);
    // Marked twice (the adapter and the channel) is one mark.
    expect(chatTurnSources({ channel: "email", untrusted: ["email_body"] })).toEqual([
      "person",
      "own_records",
      "email_body",
    ]);
    // Other channels keep their rule: writes only with nothing untrusted.
    expect(writesAllowedWith(chatTurnSources({ channel: "telegram" }))).toBe(true);
  });

  it("never mutates the tool list it was given", () => {
    const copy = [...tools];
    toolsForSources(tools, ["web"]);
    expect(tools).toEqual(copy);
  });
});
