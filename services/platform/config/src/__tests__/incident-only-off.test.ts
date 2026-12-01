import { describe, expect, it } from "vitest";

import { FLAG_CATALOGUE } from "@academorix/api";

import {
  INCIDENT_ONLY_OFF_FLAGS,
  incidentOnlyOffRefused,
} from "../modules/config/functions/incident-only-off";

/* ACA-2919 kill switch: the revoked-before check goes off only through the Ops incident pause. */

describe("incident-only-off flags", () => {
  it("turning identity.tokenRevocationCheck on is a plain write; off or removed is refused", () => {
    expect(incidentOnlyOffRefused("identity.tokenRevocationCheck", true)).toBe(false);
    expect(incidentOnlyOffRefused("identity.tokenRevocationCheck", false)).toBe(true);
    expect(incidentOnlyOffRefused("identity.tokenRevocationCheck", null)).toBe(true);
  });

  it("every other flag is untouched", () => {
    expect(incidentOnlyOffRefused("identity.academyRemoval", false)).toBe(false);
    expect(incidentOnlyOffRefused("community", null)).toBe(false);
  });

  it("names real platform-wide boolean flags, off in production until an operator turns them on", () => {
    for (const key of INCIDENT_ONLY_OFF_FLAGS) {
      const def = FLAG_CATALOGUE[key as keyof typeof FLAG_CATALOGUE];
      expect(def).toBeDefined();
      expect(def.type).toBe("boolean");
      expect(def.tenantOverridable).toBe(false);
      expect(def.userOverridable).toBe(false);
      expect(def.default).toEqual({ development: true, staging: true, production: false });
    }
  });
});
