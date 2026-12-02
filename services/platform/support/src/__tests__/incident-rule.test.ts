import { platformIncidentTextProblem } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  checkDeclare,
  checkUpdate,
  cleanAreas,
  incidentState,
  trailAction,
} from "../modules/support/actions/incident-rule";

/* Platform incidents (R1-108d, ACA-1054), the pure rules. */

const declare = {
  title: "  Sign-in is slow  ",
  severity: "major",
  areas: ["console", "api"],
  body: "Sign-in takes 20 seconds or more since 09:40. We are looking at it.",
};

describe("checkDeclare", () => {
  it("trims the words and keeps the areas in the list's order", () => {
    expect(checkDeclare(declare)).toEqual({
      ok: true,
      value: {
        title: "Sign-in is slow",
        severity: "major",
        areas: ["api", "console"],
        body: "Sign-in takes 20 seconds or more since 09:40. We are looking at it.",
      },
    });
  });

  it("allows no areas while they are not known yet", () => {
    const r = checkDeclare({ ...declare, areas: [] });
    expect(r.ok && r.value.areas).toEqual([]);
  });

  it("refuses an empty or long title, an unknown severity or area, an empty body", () => {
    for (const bad of [
      { ...declare, title: "   " },
      { ...declare, title: "x".repeat(121) },
      { ...declare, severity: "huge" },
      { ...declare, areas: ["console", "the moon"] },
      { ...declare, areas: "console" },
      { ...declare, body: "" },
      { ...declare, body: "x".repeat(2001) },
    ])
      expect(checkDeclare(bad)).toMatchObject({ ok: false, code: "support_incident_invalid" });
  });

  it("refuses personal data in the title or the body", () => {
    for (const bad of [
      { ...declare, title: "Owner sam@example.test cannot sign in" },
      { ...declare, body: "Call the parent on +971 50 123 4567" },
      { ...declare, body: "Athlete ath_01HZX cannot be found" },
    ])
      expect(checkDeclare(bad)).toMatchObject({
        ok: false,
        code: "support_incident_personal_data",
      });
  });
});

describe("platformIncidentTextProblem", () => {
  it("names what it found", () => {
    expect(platformIncidentTextProblem("mail ops@academorix.com")).toBe("email");
    expect(platformIncidentTextProblem("number 0501234567")).toBe("phone");
    expect(platformIncidentTextProblem("see usr_abc123")).toBe("person_id");
  });

  it("lets dates, times, versions, status codes and academy ids through", () => {
    for (const ok of [
      "Since 2026-11-28 10:15 the API answers 502 and 503",
      "Fixed in 4.12.0, build 1203",
      "Payments for ten_01HZX are delayed by 30 minutes",
      "Between 09:00:00 and 09:45:30 UTC",
    ])
      expect(platformIncidentTextProblem(ok)).toBeNull();
  });
});

describe("checkUpdate", () => {
  const open = { status: "investigating" as const, severity: "major" as const };

  it("keeps the severity unless the update names a new one", () => {
    expect(checkUpdate(open, { status: "identified", body: " Found it " })).toEqual({
      ok: true,
      value: { status: "identified", severity: "major", body: "Found it" },
    });
    const r = checkUpdate(open, { status: "monitoring", body: "Fix out", severity: "minor" });
    expect(r.ok && r.value.severity).toBe("minor");
  });

  it("refuses an update to a resolved incident", () => {
    expect(
      checkUpdate(
        { status: "resolved", severity: "minor" },
        { status: "investigating", body: "Again" },
      ),
    ).toMatchObject({ ok: false, code: "support_incident_resolved" });
  });

  it("refuses an unknown status or severity, an empty body and personal data", () => {
    expect(checkUpdate(open, { status: "done", body: "x" })).toMatchObject({ ok: false });
    expect(checkUpdate(open, { status: "identified", body: "x", severity: "big" })).toMatchObject({
      ok: false,
    });
    expect(checkUpdate(open, { status: "identified", body: " " })).toMatchObject({ ok: false });
    expect(
      checkUpdate(open, { status: "identified", body: "Reported by coach@example.test" }),
    ).toMatchObject({ ok: false, code: "support_incident_personal_data" });
  });
});

describe("the small helpers", () => {
  it("cleanAreas drops nothing it knows and refuses what it doesn't", () => {
    expect(cleanAreas(undefined)).toEqual([]);
    expect(cleanAreas(["ops", "api", "ops"])).toEqual(["api", "ops"]);
    expect(cleanAreas(["nope"])).toBeNull();
  });

  it("incidentState defaults to all", () => {
    expect(incidentState("open")).toBe("open");
    expect(incidentState("resolved")).toBe("resolved");
    expect(incidentState(undefined)).toBe("all");
    expect(incidentState("closed")).toBe("all");
  });

  it("trailAction names a resolution", () => {
    expect(trailAction("resolved")).toBe("incident.resolved");
    expect(trailAction("monitoring")).toBe("incident.updated");
  });
});
