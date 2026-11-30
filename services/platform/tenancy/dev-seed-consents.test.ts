import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ownConsentAnswers, type SeedConsentLink } from "./dev-seed-consents";

/*
 * Pure (no Encore): the demo world's consents follow ACA-2584 (CTO ruling FIG-88: staff never
 * record a guardian's consent). On 22d the seeder sent each guardian's consents with
 * `people.createAthlete`, people refused every athlete (`people_consent_staff_cannot_record`),
 * no guardian was linked and the top-up's community step answered "not found" for every family
 * (platform/tenancy/demo-topup.test.ts). The seed now sends none and each guardian answers
 * themself (`people.setConsents` as that guardian) once the link is claimed.
 */

const NOW = new Date("2026-11-30T09:00:00Z");
const USERS = new Map([
  ["usr_sara", "usr_real_sara"],
  ["usr_khalid", "usr_real_khalid"],
]);
const LINKS: SeedConsentLink[] = [
  { userId: "usr_sara", consents: { photo: true, medical: true, transport: true } },
  { userId: "usr_khalid", consents: { photo: false, medical: true, transport: false } },
];

describe("ownConsentAnswers", () => {
  it("plans one answer per linked guardian, as that guardian (the real user id), in link order", () => {
    expect(ownConsentAnswers("ath_1", "2016-04-01", LINKS, USERS, NOW)).toEqual([
      {
        athleteId: "ath_1",
        userId: "usr_real_sara",
        consents: { photo: true, medical: true, transport: true },
      },
      {
        athleteId: "ath_1",
        userId: "usr_real_khalid",
        consents: { photo: false, medical: true, transport: false },
      },
    ]);
  });

  it("keeps each 'no' as given (a refusal is an answer too)", () => {
    const [, khalid] = ownConsentAnswers("ath_1", "2016-04-01", LINKS, USERS, NOW);
    expect(khalid?.consents.photo).toBe(false);
    expect(khalid?.consents.transport).toBe(false);
  });

  it("hands out a copy: changing an answer never changes the world's link", () => {
    const [sara] = ownConsentAnswers("ath_1", "2016-04-01", LINKS, USERS, NOW);
    expect(sara?.consents).not.toBe(LINKS[0]?.consents);
  });

  it("skips a guardian with no account in this academy, and one with no answers", () => {
    const links: SeedConsentLink[] = [
      { userId: "usr_nobody", consents: { photo: true } },
      { userId: "usr_khalid", consents: {} },
      { userId: "usr_sara", consents: { medical: true } },
    ];
    expect(ownConsentAnswers("ath_2", "2016-04-01", links, USERS, NOW)).toEqual([
      { athleteId: "ath_2", userId: "usr_real_sara", consents: { medical: true } },
    ]);
  });

  it("plans nothing for an athlete of 18 or more (R6: the athlete decides alone)", () => {
    expect(ownConsentAnswers("ath_3", "2008-11-30", LINKS, USERS, NOW)).toEqual([]);
    expect(ownConsentAnswers("ath_3", "2001-03-08", LINKS, USERS, NOW)).toEqual([]);
  });

  it("plans the guardian's answers the day before the 18th birthday", () => {
    expect(ownConsentAnswers("ath_4", "2008-12-01", LINKS, USERS, NOW)).toHaveLength(2);
  });
});

describe("the demo world seed (dev-seed-world.ts)", () => {
  const src = readFileSync(join(__dirname, "dev-seed-world.ts"), "utf8");
  const createCall = src.slice(
    src.indexOf("await people.createAthlete("),
    src.indexOf("ageOverride: true", src.indexOf("await people.createAthlete(")),
  );

  it("sends people.createAthlete no consents (staff never record a guardian's, ACA-2584)", () => {
    expect(createCall).toContain("guardians: links.map(");
    expect(createCall).not.toMatch(/\bconsents\b/);
  });

  it("plans the guardians' answers only for an athlete it has just created", () => {
    const planned = src.indexOf("answers.push(...ownConsentAnswers(created.athlete.id");
    expect(planned).toBeGreaterThan(src.indexOf("await people.createAthlete("));
    // The rerun path (the athlete is already there) plans nothing: its answers are on file.
    const rerun = src.slice(src.indexOf("if (have) {"), src.indexOf("await people.createAthlete("));
    expect(rerun).not.toContain("answers.push");
  });

  it("records them as each guardian, after the family has claimed the link", () => {
    const claimed = src.indexOf("await people.acceptFamilyInvite(");
    const recorded = src.indexOf("await people.setConsents(");
    const peopleEnd = src.indexOf('if (opts.part === "people") return out;');
    expect(claimed).toBeGreaterThan(-1);
    expect(recorded).toBeGreaterThan(claimed);
    expect(peopleEnd).toBeGreaterThan(recorded);
    const step = src.slice(src.indexOf("for (const ans of answers)"), peopleEnd);
    expect(step).toContain("authAs({ tenantID: tenantId, userID: ans.userId, grants: [] })");
    expect(step).toContain("consents: ans.consents");
    // The call is made as the guardian, never as the seeder (`as`, an academy owner).
    expect(step).toMatch(/consents: ans\.consents,\s*\},\s*guardian,\s*\);/);
    expect(step).not.toContain("guardianUserId");
  });
});
