import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * ACA-3195 (board ShotMedicalCardPhone): the on-duty coach's medical card. The server decides the
 * masking (`contactsForDuty` in @academorix/domain, applied by services/care/medical on an on-duty
 * read); the phone only shows what it was sent and dials the number behind the call button.
 */
const view = readFileSync(join(__dirname, "..", "medical-card-view.tsx"), "utf8");
const screen = readFileSync(
  join(__dirname, "..", "..", "..", "app", "medical", "[athleteId].tsx"),
  "utf8",
);

describe("the on-duty coach's medical card (ACA-3195)", () => {
  it("shows the number the server masked, and dials the stored one", () => {
    expect(view).toContain("isolate(c.phoneMasked ?? c.phone)");
    expect(view).toContain("Linking.openURL(`tel:${c.phone.replace(");
  });

  it("never masks or unmasks on the phone", () => {
    expect(view).not.toMatch(/maskPhone|contactsForDuty/);
    expect(screen).not.toMatch(/maskPhone|contactsForDuty/);
  });

  it("the call button's name never reads the number out", () => {
    const label = /accessibilityLabel=\{t\("mobile\.medicalCard\.callA11y", \{([^}]*)\}\)\}/.exec(
      view,
    );
    expect(label?.[1]).toBeDefined();
    expect(label![1]).not.toContain("phone");
    expect(view).not.toContain("mobile.safety.medicalCardView.callA11y");
  });

  it("the duty notice and the access notice are callouts, not hand-built boxes", () => {
    expect(screen).toContain('tone="success"');
    expect(screen).toContain('t("mobile.medicalCard.onDutyUntil"');
    expect(screen).toContain('t("mobile.medicalCard.viewRecorded"');
    expect(screen).toContain('<Callout tone="info" icon={Lock} title={p.access.reason} />');
    expect(screen).not.toContain("mobile.medical.emergencyWindow");
  });

  it("the profile's card says it is not kept on this phone", () => {
    expect(screen).toMatch(/<MedicalCardView[\s\S]*?\bnotKept\b[\s\S]*?\/>/);
    expect(view).toContain('t("mobile.medicalCard.notKept")');
  });

  it("the status chips follow the model's rule, so an expired clearance still shows", () => {
    expect(screen).toContain("const showStatus = showsStatusChips(p);");
    expect(screen).not.toMatch(/showStatus = p\.access\.scope/);
  });

  it("the header line carries the child's age from the athlete read, never the medical read", () => {
    expect(screen).toContain("const athlete = useAthlete(p.athleteId);");
    expect(screen).toContain('t("mobile.medicalCard.age", { age: athlete.data.age })');
    expect(screen).toContain(
      "[q.data.team.name, age, q.data.event.venue, time(q.data.event.startsAt)]",
    );
  });

  it("writes only the radius roles", () => {
    for (const s of [view, screen]) expect(s).not.toMatch(/\brounded-(?:sm|md|lg|xl|2xl|3xl)\b/);
  });
});
