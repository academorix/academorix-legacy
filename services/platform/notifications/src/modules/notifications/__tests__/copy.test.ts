import { describe, expect, it } from "vitest";

import { applyCopy, fill, unknownVariables, variablesOf } from "../services/copy.service";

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
});
