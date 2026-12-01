import { describe, expect, it } from "vitest";

import {
  applyCopy,
  fill,
  isCatalogueKey,
  unknownVariables,
  variablesOf,
} from "../services/copy.service";

const moved = {
  category: "schedule",
  kind: "session_changed",
  title: "Moved: U12 Training",
  body: "Now 2026-10-20 17:00.",
  data: { title: "U12 Training", startsAt: "2026-10-20T17:00:00Z", venue: "Pitch 2" },
};

describe("notification copy", () => {
  it("allows the common and per-key variables, refuses anything else", () => {
    expect(unknownVariables("schedule.session_changed", "{{title}} at {{ startsAt }}")).toEqual([]);
    expect(
      unknownVariables("schedule.session_changed", "{{academyName}}: {{defaultBody}}"),
    ).toEqual([]);
    expect(unknownVariables("schedule.session_changed", "{{iban}}", "{{dob}} {{iban}}")).toEqual([
      "dob",
      "iban",
    ]);
    // a key without its own list still has the common ones only
    expect(unknownVariables("messages.message", "{{venue}}")).toEqual(["venue"]);
    expect(Object.keys(variablesOf("messages.message")).sort()).toEqual([
      "academyName",
      "defaultBody",
      "defaultTitle",
    ]);
  });

  it("fills slots, prints times like producers do, and never leaves braces", () => {
    expect(fill("{{title}} — {{startsAt}} {{missing}}", moved.data)).toBe(
      "U12 Training — 2026-10-20 17:00",
    );
  });

  it("applies the recipient's language and falls back to the producer's text", () => {
    const rows = [
      { locale: "ar", subject: "تغيير: {{title}}", body: "{{academyName}}: {{venue}}" },
    ];
    expect(applyCopy(moved, rows, "ar", "Riverside")).toEqual({
      title: "تغيير: U12 Training",
      body: "Riverside: Pitch 2",
    });
    expect(applyCopy(moved, rows, "en", "Riverside")).toEqual({
      title: moved.title,
      body: moved.body,
    });
  });

  it("keeps the producer's title when the override has no subject (sms / whatsapp)", () => {
    const rows = [{ locale: "en", subject: null, body: "{{defaultBody}} See you there." }];
    expect(applyCopy(moved, rows, "en", "Riverside")).toEqual({
      title: moved.title,
      body: "Now 2026-10-20 17:00. See you there.",
    });
  });

  it("ACA-368: the team-family goal's copy can't name the scorer or carry their athlete id", () => {
    // Not in the catalogue (a save is refused) and no slot but the common ones.
    expect(isCatalogueKey("schedule.match_goal")).toBe(false);
    expect(
      unknownVariables(
        "schedule.match_goal",
        "{{scorerFirstName}} {{athleteFirstName}} {{athleteName}}",
        "{{athleteId}} {{teamName}}",
      ),
    ).toEqual(["athleteFirstName", "athleteId", "athleteName", "scorerFirstName", "teamName"]);
    // A stored row is filled from the common slots only, even from data carrying the scorer.
    const goal = {
      category: "schedule",
      kind: "match_goal",
      title: "Goal! U10 Lions 2–1",
      body: "34'",
      data: {
        fixtureId: "fix_1",
        teamName: "U10 Lions",
        athleteId: "ath_layla",
        scorerFirstName: "Layla",
      },
    };
    const rows = [
      {
        locale: "en",
        subject: "{{defaultTitle}} {{scorerFirstName}}",
        body: "{{academyName}}: {{defaultBody}} {{athleteId}}",
      },
    ];
    const out = applyCopy(goal, rows, "en", "Riverside");
    expect(out).toEqual({ title: "Goal! U10 Lions 2–1", body: "Riverside: 34'" });
    expect(`${out.title} ${out.body}`).not.toMatch(/Layla|ath_layla/);
  });
});
