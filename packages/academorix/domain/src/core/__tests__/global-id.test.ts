import { describe, expect, it } from "vitest";

import type { Id } from "../ids";
import {
  createLinkRequest,
  decideLink,
  effectiveLinkStatus,
  endLink,
  formatAcademorixId,
  linkDeciders,
  LOOKUP_LIMIT,
  lookupCallerKey,
  lookupPerson,
  normalizeAcademorixId,
  projectShared,
  queriedHint,
  rateLimitState,
  readShared,
  validateShareFields,
  type GlobalPerson,
  type LookupLogEntry,
  type PersonLink,
  type ShareableProfile,
} from "../../global-id/index";

const NOW = new Date("2026-09-28T09:00:00Z");
const PERSON: GlobalPerson = {
  id: "per_01JZAIN7F3K9" as Id<"person">,
  dateOfBirth: "2011-02-09",
  homeTenantId: "ten_elite" as Id<"tenant">,
  homeAthleteId: "ath_zain" as Id<"athlete">,
  createdAt: "2025-01-01T00:00:00Z",
};
const REGISTRY = [
  PERSON,
  { ...PERSON, id: "per_01JLAYLA4B2C" as Id<"person">, dateOfBirth: "2013-11-02" },
];

const SOURCE: ShareableProfile & { medicalNotes: string; safeguarding: string } = {
  firstName: "Zain",
  lastName: "Rahman",
  dateOfBirth: "2011-02-09",
  photoUrl: "https://img/zain.jpg",
  sportHistory: [
    {
      sportKey: "swimming",
      academyName: "Elite",
      team: "Swim squad",
      from: "2023-09-01",
      to: null,
    },
  ],
  certificates: [{ title: "Level 3 swimmer", issuedOn: "2025-06-01", issuer: "Elite" }],
  // extra keys a sloppy caller might pass at run time — must never come out
  medicalNotes: "Asthma",
  safeguarding: "Open case",
};

const request = (over: Partial<Parameters<typeof createLinkRequest>[0]> = {}) =>
  createLinkRequest(
    {
      personId: PERSON.id,
      requesterTenantId: "ten_ace" as Id<"tenant">,
      requesterTenantName: "Ace Tennis Club",
      requestedByUserId: "usr_reem" as Id<"user">,
      requesterAthleteId: null,
      requestedFields: ["name", "dateOfBirth", "sportHistory", "certificates"],
      purpose: "Zain is joining our performance squad",
      ...over,
    },
    { id: "plk_1" as Id<"personLink">, now: NOW, person: PERSON, existing: [] },
  );

const pending = (): PersonLink => {
  const r = request();
  if (!r.ok) throw new Error(r.reason);
  return r.link;
};

describe("Academorix ID format", () => {
  it("formats and normalises", () => {
    expect(formatAcademorixId(PERSON.id)).toBe("01JZ-AIN7-F3K9");
    expect(normalizeAcademorixId(" 01jz-ain7-f3k9 ")).toBe(PERSON.id);
    expect(normalizeAcademorixId("per_01JZAIN7F3K9")).toBe(PERSON.id);
    expect(normalizeAcademorixId("zain")).toBeNull();
    expect(queriedHint("01JZ-AIN7-F3K9")).toBe("…F3K9");
  });
});

describe("lookup never leaks more than found", () => {
  it("is true only for id + date of birth together", () => {
    expect(
      lookupPerson(REGISTRY, { personId: "01JZ-AIN7-F3K9", dateOfBirth: "2011-02-09" }),
    ).toEqual({ found: true });
  });

  it("a wrong DOB, an unknown id, another person's DOB and garbage all look identical", () => {
    const answers = [
      lookupPerson(REGISTRY, { personId: PERSON.id, dateOfBirth: "2011-02-10" }),
      lookupPerson(REGISTRY, { personId: "per_01ZZZZZZZZZZ", dateOfBirth: "2011-02-09" }),
      lookupPerson(REGISTRY, { personId: PERSON.id, dateOfBirth: "2013-11-02" }),
      lookupPerson(REGISTRY, { personId: "not an id", dateOfBirth: "" }),
    ];
    for (const a of answers) {
      expect(a).toEqual({ found: false });
      expect(Object.keys(a)).toEqual(["found"]);
    }
  });

  it("rate-limits per caller and window", () => {
    const key = lookupCallerKey("ten_ace", "usr_reem");
    const log: LookupLogEntry[] = Array.from({ length: LOOKUP_LIMIT.max }, (_, i) => ({
      at: new Date(NOW.getTime() - (50 - i) * 60_000).toISOString(),
      callerKey: key,
      tenantId: "ten_ace" as Id<"tenant">,
      userId: "usr_reem" as Id<"user">,
      queriedHint: "…F3K9",
      found: false,
      limited: false,
    }));
    const s = rateLimitState(log, key, NOW);
    expect(s).toMatchObject({ allowed: false, remaining: 0 });
    expect(s.retryAfterMs).toBe(10 * 60_000);
    // another person at the same academy has their own budget
    expect(rateLimitState(log, lookupCallerKey("ten_ace", "usr_other"), NOW).allowed).toBe(true);
    // an hour later the window has moved on
    expect(rateLimitState(log, key, new Date(NOW.getTime() + 3_600_000)).allowed).toBe(true);
  });
});

describe("consent scope", () => {
  it("medical and safeguarding can never be requested or granted", () => {
    expect(validateShareFields(["name", "medical"])).toMatch(
      /Medical information can never be shared/,
    );
    expect(validateShareFields(["safeguarding"])).toMatch(/Safeguarding/);
    expect(validateShareFields(["bankDetails"])).toMatch(/can't be shared/);
    expect(validateShareFields([])).toMatch(/at least one/);
    expect(request({ requestedFields: ["name", "medical"] })).toMatchObject({ ok: false });
  });

  it("the family can only grant a subset of what was asked", () => {
    const l = pending();
    const tooMuch = decideLink(
      { ...l, requestedFields: ["name"] },
      { approve: true, fields: ["name", "photo"], byUserId: "usr_nadia" as Id<"user"> },
      NOW,
    );
    expect(tooMuch).toEqual({ ok: false, reason: "You can only share what the academy asked for" });
    const medical = decideLink(
      l,
      { approve: true, fields: ["name", "medical"], byUserId: "usr_nadia" as Id<"user"> },
      NOW,
    );
    expect(medical.ok).toBe(false);
    const ok = decideLink(
      l,
      { approve: true, fields: ["sportHistory", "name"], byUserId: "usr_nadia" as Id<"user"> },
      NOW,
    );
    expect(ok.ok && ok.link.grantedFields).toEqual(["name", "sportHistory"]);
  });

  it("the shared record carries exactly the granted fields — nothing else, ever", () => {
    const shared = projectShared(PERSON.id, SOURCE, ["name", "certificates"]);
    expect(Object.keys(shared).sort()).toEqual(["certificates", "fields", "name", "personId"]);
    expect(JSON.stringify(shared)).not.toMatch(/Asthma|Open case|zain\.jpg|2011-02-09|swimming/);
    expect(shared.name).toEqual({ firstName: "Zain", lastName: "Rahman" });
  });

  it("nothing is readable until approved, and nothing after revoke", () => {
    const l = pending();
    expect(readShared(l, SOURCE, NOW)).toBeNull();
    const approved = decideLink(
      l,
      { approve: true, fields: ["name"], byUserId: "usr_nadia" as Id<"user"> },
      NOW,
    );
    if (!approved.ok) throw new Error(approved.reason);
    expect(readShared(approved.link, SOURCE, NOW)?.name?.firstName).toBe("Zain");
    const revoked = endLink(
      approved.link,
      { side: "family", userId: "usr_nadia" as Id<"user"> },
      NOW,
    );
    if (!revoked.ok) throw new Error(revoked.reason);
    expect(revoked.link).toMatchObject({
      status: "revoked",
      grantedFields: [],
      endedByUserId: "usr_nadia",
    });
    expect(readShared(revoked.link, SOURCE, NOW)).toBeNull();
    expect(
      endLink(revoked.link, { side: "family", userId: "usr_nadia" as Id<"user"> }, NOW).ok,
    ).toBe(false);
  });
});

describe("link lifecycle", () => {
  it("refuses your own athlete, a short purpose and a second open request", () => {
    expect(request({ requesterTenantId: "ten_elite" as Id<"tenant"> })).toMatchObject({
      ok: false,
    });
    expect(request({ purpose: "pls" })).toMatchObject({ ok: false });
    const first = pending();
    const again = createLinkRequest(
      {
        personId: PERSON.id,
        requesterTenantId: "ten_ace" as Id<"tenant">,
        requesterTenantName: "Ace Tennis Club",
        requestedByUserId: "usr_reem" as Id<"user">,
        requesterAthleteId: null,
        requestedFields: ["name"],
        purpose: "Second try at linking",
      },
      { id: "plk_2" as Id<"personLink">, now: NOW, person: PERSON, existing: [first] },
    );
    expect(again).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/already has an open/),
    });
  });

  it("pending requests expire after 14 days and can't then be approved", () => {
    const l = pending();
    const later = new Date(NOW.getTime() + 15 * 86_400_000);
    expect(effectiveLinkStatus(l, later)).toBe("expired");
    expect(
      decideLink(l, { approve: true, fields: ["name"], byUserId: "usr_nadia" as Id<"user"> }, later)
        .ok,
    ).toBe(false);
  });

  it("decline, withdraw", () => {
    const d = decideLink(pending(), { approve: false, byUserId: "usr_nadia" as Id<"user"> }, NOW);
    expect(d.ok && d.link.status).toBe("declined");
    const w = endLink(pending(), { side: "requester", userId: "usr_reem" as Id<"user"> }, NOW);
    expect(w.ok && w.link.status).toBe("withdrawn");
  });

  it("an adult with an account decides for themselves; otherwise the guardians", () => {
    const guardians = ["usr_nadia" as Id<"user">];
    expect(
      linkDeciders(
        {
          dateOfBirth: "2011-02-09",
          athleteUserId: "usr_zain" as Id<"user">,
          guardianUserIds: guardians,
        },
        "2026-09-28",
      ),
    ).toEqual({ who: "guardians", userIds: guardians });
    expect(
      linkDeciders(
        {
          dateOfBirth: "2008-09-28",
          athleteUserId: "usr_zain" as Id<"user">,
          guardianUserIds: guardians,
        },
        "2026-09-28",
      ),
    ).toEqual({ who: "self", userIds: ["usr_zain"] });
    expect(
      linkDeciders(
        {
          dateOfBirth: "2008-09-29",
          athleteUserId: "usr_zain" as Id<"user">,
          guardianUserIds: guardians,
        },
        "2026-09-28",
      ).who,
    ).toBe("guardians");
  });
});
