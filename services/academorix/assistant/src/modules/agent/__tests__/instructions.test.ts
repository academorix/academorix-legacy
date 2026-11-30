import { describe, expect, it } from "vitest";

import {
  agentInstructions,
  DRAFT_LINE,
  draftSignOffLine,
} from "../../chat/functions/instructions.function";
import { NO_PROFILE } from "../../chat/functions/profile.function";

/*
 * Answer preferences in the system text (plan ai-full-scope §4, `ai.preferences`): absent
 * preferences give exactly today's text; each choice changes it deterministically (stable for
 * the provider's cache); the reply language goes in through `locale`. Pure.
 */

const profile = { ...NO_PROFILE, staff: true };
const base = { locale: "en", profile, writes: false };
const TODAY =
  "Refer to children by first name only. Be kind, specific and brief: under 150 words unless asked for more.";

describe("agent instructions with preferences", () => {
  it("absent preferences keep today's closing line word for word", () => {
    const text = agentInstructions(base);
    expect(text).toContain(TODAY);
    expect(agentInstructions({ ...base, preferences: undefined } as typeof base)).toBe(text);
  });

  it("each preference changes the text, the same way every time", () => {
    const formal = agentInstructions({ ...base, preferences: { tone: "formal", length: "short" } });
    const friendly = agentInstructions({
      ...base,
      preferences: { tone: "friendly", length: "short" },
    });
    const detailed = agentInstructions({
      ...base,
      preferences: { tone: "friendly", length: "detailed" },
    });
    expect(new Set([formal, friendly, detailed, agentInstructions(base)]).size).toBe(4);
    expect(formal).toContain("formal");
    expect(formal).not.toContain(TODAY);
    expect(detailed).toContain("under 300 words");
    expect(friendly).toContain("under 100 words");
    expect(agentInstructions({ ...base, preferences: { tone: "formal", length: "short" } })).toBe(
      formal,
    );
    // The safety rules are never dropped by a preference.
    for (const t of [formal, friendly, detailed]) {
      expect(t).toContain("Refer to children by first name only.");
      expect(t).toContain("Never discuss health");
    }
  });

  it("the reply language is the locale the turn passes", () => {
    expect(agentInstructions({ ...base, locale: "ar" })).toContain(
      "Write in Modern Standard Arabic.",
    );
    expect(agentInstructions({ ...base, locale: "ru" })).toContain("Write in Russian.");
  });
});

describe("message drafts in the system text (owner screenshot, 27 Nov)", () => {
  it("never invites a placeholder: no [date] / [time] gaps, optional lines left out", () => {
    expect(DRAFT_LINE).not.toMatch(/put anything you don't know in square brackets/i);
    expect(DRAFT_LINE).toContain("never contains placeholders or square brackets");
    expect(DRAFT_LINE).toContain("leave out optional lines");
  });

  it("signs off with the tenant's academy name, only where drafts are on", () => {
    const on = agentInstructions({ ...base, drafts: true, academyName: "Hawks Academy" });
    expect(on).toContain(DRAFT_LINE);
    expect(on).toContain(draftSignOffLine("Hawks Academy"));
    expect(on).toContain('"Hawks Academy"');
    // Drafts off: neither line, even with a name.
    const off = agentInstructions({ ...base, academyName: "Hawks Academy" });
    expect(off).not.toContain(DRAFT_LINE);
    expect(off).not.toContain("Hawks Academy");
    // No name: the draft line alone, and today's text otherwise.
    expect(agentInstructions({ ...base, drafts: true })).not.toContain("Sign a message draft off");
  });

  it("the name goes in quoted, so it reads as the academy's name and nothing more", () => {
    expect(draftSignOffLine('Hawks "Elite" Academy')).toContain('"Hawks \\"Elite\\" Academy"');
  });
});
