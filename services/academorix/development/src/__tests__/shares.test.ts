import { newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { development } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { authAs, grant, idem } from "#lib/testing";
import { ShareTokenRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { code, devWorld, type DevWorld, seedEnrollment } from "./test-world";

/*
 * Share links against the real handlers, RLS and iam grants: who may create a link (consent,
 * the minor-self rule, subject state), what the public snapshot may carry (no surname for a
 * minor, no academy, no team), the public resolve (unknown / expired / revoked → null) and
 * who may revoke.
 */

const EMPTY = {
  attribute: null,
  metricKey: null,
  unit: null,
  direction: "higher",
  commitment: null,
  baseline: null,
  target: null,
};

let w: DevWorld;
let adult: ReturnType<typeof authAs>;
let adultId: string;

const share = (who: DevWorld["owner"], input: Record<string, unknown>) =>
  development.createShareLink({ idempotencyKey: idem(), locale: "en", ...input } as never, {
    authData: who,
  });
const card = (athleteId: string) => ({ kind: "card", athleteId, sportKey: "football" });
const assess = (enrollmentId: string, who: DevWorld["owner"]) =>
  development.saveAssessment(
    { idempotencyKey: idem(), enrollmentId, values: { pac: 72 } },
    { authData: who },
  );

beforeAll(async () => {
  w = await devWorld("shr");
  // An adult athlete on the U10 team (a player-coach), signed in as themself.
  adult = authAs({ tenantID: w.tenantId, grants: [grant("athlete", w.rootPath)], name: "Adult" });
  adultId = newPublicId("athlete");
  const enrollmentId = newPublicId("enrollment");
  await development.syncAthlete({
    tenantId: w.tenantId,
    athlete: {
      id: adultId,
      firstName: "Hana",
      lastName: "Rahman",
      dateOfBirth: "1998-02-01",
      gender: "female",
      photoConsent: false,
      selfUserId: adult.userID,
    },
  });
  await seedEnrollment({
    tenantId: w.tenantId,
    enrollment: {
      id: enrollmentId,
      athleteId: adultId,
      teamId: w.u10.id,
      sportKey: "football",
      seasonId: null,
      startedOn: "2025-09-01",
      endedOn: null,
    },
  });
  await assess(enrollmentId, w.coach);
  await assess(w.u10.enrollments[0]!, w.coach);
  await assess(w.u10.enrollments[1]!, w.coach);
  await assess(w.u12.enrollments[1]!, w.otherCoach);
});

describe("share links: create", () => {
  it("an adult's own share carries the full name and the academy", async () => {
    const link = await share(adult, card(adultId));
    expect(link.url).toBe(`${envConfig().siteUrl}/s/${link.token}`);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link.snapshot).toMatchObject({
      kind: "card",
      locale: "en",
      displayName: "Hana Rahman",
      academyName: "shr academy",
      sportKey: "football",
      sportName: "Football",
      headline: "Player card",
      accent: "team",
    });
    expect(link.snapshot.detail).toMatch(/^Overall \d+$/);
    expect(link.text).toContain("Made with Academorix");
    const days = (Date.parse(link.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  it("a guardian shares a minor's card: first name only, no academy, no team", async () => {
    const link = await share(w.otherGuardian, { ...card(w.u10.athletes[1]!), locale: "ar" });
    expect(link.url).toBe(`${envConfig().siteUrl}/ar/s/${link.token}`);
    // ACA-3607: a card share carries the first name alone (no last initial).
    expect(link.snapshot.displayName).toBe("Kid1");
    expect(link.snapshot.academyName).toBeNull();
    expect(link.snapshot.sportName).toBe("كرة القدم");
    const all = `${JSON.stringify(link.snapshot)}\n${link.text}`;
    expect(all).not.toContain("Family1");
    expect(all).not.toContain("shr academy");
    expect(all).not.toContain("U10");
    expect(all).not.toContain("Downtown");
  });

  it("a minor can't share their own card; a guardian shares on their behalf", async () => {
    expect(await code(share(w.athleteSelf, card(w.u12.athletes[1]!)))).toBe("failed_precondition");
  });

  it("no photo consent, no link; someone else's child is not_found", async () => {
    expect(await code(share(w.guardian, card(w.u10.athletes[0]!)))).toBe("failed_precondition");
    expect(await code(share(w.guardian, card(w.u10.athletes[1]!)))).toBe("not_found");
    expect(await code(share(w.otherCoach, card(w.u10.athletes[1]!)))).toBe("not_found");
  });

  it("awards: a live one shares; a revoked one is refused", async () => {
    const templateId = (
      await development.saveAwardTemplate(
        {
          idempotencyKey: idem(),
          kind: "player_of_month",
          name: "Player of the Month",
          description: "Monthly award",
          sportKey: null,
          levels: [],
          oncePerPeriod: true,
          certificate: { title: "Player of the Month", body: "{name} — {award}", accent: "gold" },
        },
        { authData: w.owner },
      )
    ).id;
    const award = await development.issueAward(
      {
        idempotencyKey: idem(),
        templateId,
        athleteId: w.u10.athletes[1]!,
        period: "September 2026",
      },
      { authData: w.coach },
    );
    const link = await share(w.otherGuardian, { kind: "award", awardId: award.id });
    expect(link.snapshot).toMatchObject({
      kind: "award",
      headline: "Player of the Month",
      detail: "September 2026",
      displayName: "Kid1 F.",
      sportKey: "football",
    });
    await development.revokeAward(
      { idempotencyKey: idem(), awardId: award.id, reason: "Issued by mistake" },
      { authData: w.owner },
    );
    expect(await code(share(w.otherGuardian, { kind: "award", awardId: award.id }))).toBe(
      "failed_precondition",
    );
  });

  it("goals: only once achieved", async () => {
    const g = await development.createGoal(
      {
        idempotencyKey: idem(),
        athleteId: w.u10.athletes[1]!,
        type: "milestone",
        title: "Score from a corner",
        target: EMPTY,
      } as never,
      { authData: w.coach },
    );
    expect(await code(share(w.otherGuardian, { kind: "goal", goalId: g.id }))).toBe(
      "failed_precondition",
    );
    await development.confirmMilestone(
      { idempotencyKey: idem(), goalId: g.id },
      { authData: w.coach },
    );
    const link = await share(w.otherGuardian, { kind: "goal", goalId: g.id });
    expect(link.snapshot).toMatchObject({
      headline: "Goal achieved",
      detail: "Score from a corner",
    });
  });

  it("match shares aren't served here yet; the lifetime is 1–90 days", async () => {
    expect(await code(share(w.owner, { kind: "match", matchId: "fix_1", teamId: w.u10.id }))).toBe(
      "failed_precondition",
    );
    expect(await code(share(adult, { ...card(adultId), ttlDays: 91 }))).toBe("invalid_argument");
    const link = await share(adult, { ...card(adultId), ttlDays: 90 });
    expect((Date.parse(link.expiresAt) - Date.now()) / 86_400_000).toBeGreaterThan(89.9);
  });
});

describe("share links: public resolve + revoke", () => {
  it("resolves a live token to exactly its snapshot; unknown is null", async () => {
    const link = await share(w.otherGuardian, card(w.u10.athletes[1]!));
    const pub = await development.publicShare({ token: link.token });
    expect(pub.snapshot).toEqual(link.snapshot);
    expect(JSON.stringify(pub)).not.toContain("Family1");
    expect((await development.publicShare({ token: "x".repeat(43) })).snapshot).toBeNull();
    expect((await development.publicShare({ token: "short" })).snapshot).toBeNull();
  });

  it("an expired token is null", async () => {
    const link = await share(adult, card(adultId));
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256").update(link.token).digest("hex");
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.nativeUpdate(ShareTokenRow, { tokenHash: hash }, { expiresAt: new Date(Date.now() - 1) }),
    );
    expect((await development.publicShare({ token: link.token })).snapshot).toBeNull();
  });

  it("revoke: the creator (idempotent) or managers; others can't", async () => {
    const link = await share(w.otherGuardian, card(w.u10.athletes[1]!));
    const revoke = (who: DevWorld["owner"]) =>
      development.revokeShareLink({ idempotencyKey: idem(), token: link.token }, { authData: who });
    expect(await code(revoke(w.guardian))).toBe("not_found");
    expect(await code(revoke(w.otherCoach))).toBe("not_found");
    expect(await code(revoke(w.coach))).toBe("permission_denied");
    expect(await revoke(w.otherGuardian)).toEqual({ revoked: true });
    expect(await revoke(w.otherGuardian)).toEqual({ revoked: true });
    expect((await development.publicShare({ token: link.token })).snapshot).toBeNull();

    const other = await share(w.otherGuardian, card(w.u10.athletes[1]!));
    await development.revokeShareLink(
      { idempotencyKey: idem(), token: other.token },
      { authData: w.owner },
    );
    expect((await development.publicShare({ token: other.token })).snapshot).toBeNull();
  });
});

describe("share links: replay + junior privacy (ported from the fixture suite)", () => {
  it("is idempotent per key, writes Arabic words, and hides a junior's numbers", async () => {
    await development.savePlayerCardSettings(
      { idempotencyKey: idem(), settings: { hideNumbersUnderAge: 12 } },
      { authData: w.owner },
    );
    const key = idem();
    const req = {
      idempotencyKey: key,
      kind: "card",
      locale: "ar",
      athleteId: w.u10.athletes[1]!,
      sportKey: "football",
    };
    const a = await development.createShareLink(req, { authData: w.otherGuardian });
    const b = await development.createShareLink(req, { authData: w.otherGuardian });
    expect(b.token).toBe(a.token);
    expect(a.url).toBe(`${envConfig().siteUrl}/ar/s/${a.token}`);
    expect(a.snapshot).toMatchObject({ headline: "بطاقة اللاعب", sportName: "كرة القدم" });
    // A 9-year-old's public card carries no "Overall" while the academy hides numbers under 12.
    expect(a.snapshot.detail).toBeNull();
  });
});
