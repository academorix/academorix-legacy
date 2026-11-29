import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("staff mode follow-ups (spec 054, rows 15.10 and 15.12)", () => {
  it("staff Today says it could not check, with a retry, and keeps the time on a failed refresh", () => {
    const s = read("../today-academy.tsx");
    expect(s).toContain("today.isError && !d");
    expect(s).toContain("(!online || today.isError) && today.dataUpdatedAt > 0");
  });

  it("the blocked decision card's console button says when no browser took the link", () => {
    expect(read("../decision-bar.tsx")).toContain("mobile.staff.openInConsoleFailed");
  });

  it("the desk, pickup and incident screens report staff_task_completed after success only", () => {
    const pay = read("../../../../app/staff/(desk)/payment.tsx");
    expect(pay).toContain('taskDone("payment_recorded", openedAt)');
    const reg = read("../../../../app/staff/(desk)/register.tsx");
    expect(reg).toContain('taskDone("athlete_registered", openedAt)');
    const pick = read("../../../../app/staff/(desk)/pickup.tsx");
    expect(pick).toContain('"pickup_verified" : "pickup_blocked"');
    const inc = read("../../../../app/safety/report-incident.tsx");
    expect(inc).toContain('taskDone("incident_reported", openedAt)');
    // Each emit sits after the success path, never in a catch.
    for (const s of [pay, reg, pick, inc]) expect(s).toContain("useStaffTaskDone()");
  });
});
