import { describe, expect, it } from "vitest";

import { agentInstructions } from "./instructions";
import { NO_PROFILE } from "./profile";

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
