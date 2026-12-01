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
