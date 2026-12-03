import { describe, expect, it } from "vitest";

import { AUDIT_ACTIONS, AUDIT_TARGET_LABELS } from "../core/log/actions";

/** The Media day steps MD-14 catalogues; the job's own steps come with the service (MD-1). */
const MD14_ACTIONS = [
  "portrait.checks_passed",
  "portrait.refused",
  "portrait.coach_approved",
  "portrait.coach_returned",
  "portrait.approved",
  "portrait.declined",
  "portrait.withdrawn",
] as const;

describe("Media day audit actions (MD-14)", () => {
  it("names the AI portrait as a record kind", () => {
    expect(AUDIT_TARGET_LABELS.portrait).toBe("AI portrait");
  });

  it("catalogues the checks, the review and a withdrawal", () => {
    for (const action of MD14_ACTIONS) expect(AUDIT_ACTIONS).toHaveProperty([action]);
  });

  it("keeps every portrait action on the portrait, under development", () => {
    const portrait = Object.entries(AUDIT_ACTIONS).filter(([key]) => key.startsWith("portrait."));
    expect(portrait.length).toBeGreaterThanOrEqual(MD14_ACTIONS.length);
    for (const [, spec] of portrait) {
      expect(spec.target).toBe("portrait");
      expect(spec.module).toBe("development");
      expect(spec.verb).not.toBe("view");
    }
  });

  it("records a withdrawal as a deletion", () => {
    expect(AUDIT_ACTIONS["portrait.withdrawn"].verb).toBe("delete");
  });
});

describe("Media day set actions (ACA-867 slice 2)", () => {
  it("catalogues the look, the set steps, reference photos and the processing yes", () => {
    for (const action of [
      "media_day_look.changed",
      "media_day_processing.accepted",
      "media_day_set.created",
      "media_day_set.member_changed",
      "media_day_set.families_asked",
      "media_day_set.started",
      "media_day_set.stopped",
      "media_day_set.sent",
      "media_day_set.downloaded",
      "media_day_reference_photo.added",
      "media_day_reference_photo.removed",
    ] as const)
      expect(AUDIT_ACTIONS[action].module).toBe("development");
    expect(AUDIT_TARGET_LABELS.media_day_set).toBe("Media day team set");
    expect(AUDIT_ACTIONS["media_day_set.downloaded"].verb).toBe("export");
    expect(AUDIT_ACTIONS["media_day_reference_photo.removed"].verb).toBe("delete");
  });

  it("catalogues the stuck removal alert of the retention sweep (CTO 2 Dec)", () => {
    const spec = AUDIT_ACTIONS["media_day_reference_photo.removal_failed"];
    expect(spec.target).toBe("media_day_reference_photo");
    expect(spec.module).toBe("development");
    expect(spec.verb).toBe("delete");
  });
});
