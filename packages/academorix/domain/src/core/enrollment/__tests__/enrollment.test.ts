import { describe, expect, it } from "vitest";

import {
  checkJoinWaitlist,
  checkLeadMove,
  checkOfferResponse,
  checkRegistrationDecision,
  checkTrialBooking,
  contactBlocker,
  dueForExpiry,
  followUpState,
  freePlaces,
  leadMoves,
  marketingAudience,
  offerCountdown,
  offerState,
  planAutoOffers,
  sourceAttribution,
  validateLeadDraft,
  validateOfferDeadline,
  validateRegistrationRequest,
  waitlistOrder,
  waitlistPosition,
  windowRemaining,
  type Lead,
  type Offer,
  type WaitlistEntry,
} from "../index";

const NOW = new Date("2026-09-28T10:00:00Z");
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

const entry = (id: string, joinedAt: string, over: Partial<WaitlistEntry> = {}): WaitlistEntry => ({
  id: `wle_${id}`,
  teamId: "tea_u10",
  windowId: null,
  registrationId: null,
  athleteId: null,
  child: { firstName: id, lastName: "Test", dateOfBirth: "2017-03-01" },
  guardianUserId: "usr_parent",
  priority: "standard",
  status: "waiting",
  joinedAt,
  offerId: null,
  note: null,
  ...over,
});

const offer = (over: Partial<Offer> = {}): Offer => ({
  id: "ofr_1",
  teamId: "tea_u10",
  waitlistEntryId: "wle_a",
  registrationId: null,
  athleteId: null,
  child: { firstName: "A", lastName: "Test", dateOfBirth: "2017-03-01" },
  guardianUserId: "usr_parent",
  origin: "auto",
  planId: null,
  status: "sent",
  sentAt: hours(-10),
  expiresAt: hours(62),
  decidedAt: null,
  decidedByUserId: null,
  reason: null,
  invoiceId: null,
  enrollmentId: null,
  ...over,
});

describe("waitlist promotion", () => {
  const queue = [
    entry("c", "2026-09-03T09:00:00Z"),
    entry("a", "2026-09-01T09:00:00Z"),
    entry("s", "2026-09-10T09:00:00Z", { priority: "sibling" }),
    entry("b", "2026-09-02T09:00:00Z"),
    entry("gone", "2026-08-01T09:00:00Z", { status: "withdrawn" as never }),
    entry("o", "2026-08-15T09:00:00Z", { status: "offered" }),
  ];

  it("orders by priority, then join time; only waiting entries count", () => {
    expect(waitlistOrder(queue).map((e) => e.id)).toEqual(["wle_s", "wle_a", "wle_b", "wle_c"]);
    expect(waitlistPosition(queue, "wle_b")).toBe(3);
    expect(waitlistPosition(queue, "wle_o")).toBeNull();
  });

  it("free places = capacity − enrolled − open offers, capped by the window", () => {
    expect(freePlaces({ capacity: 16, enrolled: 14, openOffers: 1, windowRemaining: null })).toBe(
      1,
    );
    expect(freePlaces({ capacity: 16, enrolled: 16, openOffers: 0, windowRemaining: null })).toBe(
      0,
    );
    expect(freePlaces({ capacity: 16, enrolled: 18, openOffers: 0, windowRemaining: null })).toBe(
      0,
    );
    expect(freePlaces({ capacity: 16, enrolled: 10, openOffers: 1, windowRemaining: 2 })).toBe(1);
    expect(windowRemaining({ capacity: 40, registered: 38 })).toBe(2);
    expect(windowRemaining({ capacity: null, registered: 38 })).toBeNull();
  });

  it("auto-offers the next people in line when places free up, with the default deadline", () => {
    const plan = planAutoOffers(
      queue,
      { capacity: 16, enrolled: 14, openOffers: 0, windowRemaining: null },
      NOW,
    );
    expect(plan.map((p) => p.entryId)).toEqual(["wle_s", "wle_a"]);
    expect(plan[0]!.expiresAt).toBe(hours(72));
    expect(
      planAutoOffers(
        queue,
        { capacity: 16, enrolled: 16, openOffers: 0, windowRemaining: null },
        NOW,
      ),
    ).toEqual([]);
    // A held offer keeps its place — no double-offering.
    expect(
      planAutoOffers(
        queue,
        { capacity: 16, enrolled: 15, openOffers: 1, windowRemaining: null },
        NOW,
      ),
    ).toEqual([]);
  });

  it("refuses duplicates and children already on the team", () => {
    const input = {
      teamId: "tea_u10",
      child: { firstName: "a", lastName: "test", dateOfBirth: "2017-03-01" },
      athleteId: null,
    };
    expect(checkJoinWaitlist(queue, input, false)).toMatch(/already on this waitlist/);
    expect(checkJoinWaitlist(queue, { ...input, teamId: "tea_u12" }, false)).toBeNull();
    expect(checkJoinWaitlist([], input, true)).toMatch(/already on this team/);
  });
});

describe("offer expiry", () => {
  it("a sent offer past its deadline reads as expired and can't be answered", () => {
    const late = offer({ expiresAt: hours(-1) });
    expect(offerState(late, NOW)).toBe("expired");
    expect(checkOfferResponse(late, NOW)).toBe("This offer has expired");
    expect(offerState(offer(), NOW)).toBe("sent");
    expect(checkOfferResponse(offer(), NOW)).toBeNull();
    expect(checkOfferResponse(offer({ status: "declined" }), NOW)).toMatch(/already declined/);
  });

  it("the sweep picks only sent offers at or past their deadline", () => {
    const offers = [
      offer({ id: "ofr_due", expiresAt: hours(0) }),
      offer({ id: "ofr_late", expiresAt: hours(-5) }),
      offer({ id: "ofr_live", expiresAt: hours(1) }),
      offer({ id: "ofr_done", status: "accepted", expiresAt: hours(-5) }),
    ];
    expect(dueForExpiry(offers, NOW).map((o) => o.id)).toEqual(["ofr_due", "ofr_late"]);
  });

  it("counts down and flags the last day", () => {
    expect(offerCountdown(hours(52), NOW)).toMatchObject({
      label: "2d 4h",
      urgent: false,
      expired: false,
    });
    expect(offerCountdown(hours(5.2), NOW)).toMatchObject({ label: "5h 12m", urgent: true });
    expect(offerCountdown(hours(-1), NOW)).toMatchObject({ label: "Expired", expired: true });
  });

  it("deadlines are between a day and two weeks", () => {
    expect(validateOfferDeadline(hours(2), NOW)).toMatch(/24 hours/);
    expect(validateOfferDeadline(hours(24 * 15), NOW)).toMatch(/14 days/);
    expect(validateOfferDeadline(hours(48), NOW)).toBeNull();
  });
});

describe("leads", () => {
  const lead = (over: Partial<Lead> = {}): Lead => ({
    id: "led_1",
    stage: "new",
    source: "website",
    sourceDetail: null,
    referredByUserId: null,
    contact: { firstName: "Sara", lastName: "K", email: "sara@example.com", phone: null },
    child: null,
    sportKey: "football",
    branchScopeId: null,
    ownerUserId: null,
    consent: { marketing: false, recordedAt: null, via: null },
    followUpOn: null,
    lostReason: null,
    trialBookingId: null,
    registrationId: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    stageChangedAt: NOW.toISOString(),
    ...over,
  });

  it("trial stages follow the booking; lost needs a reason; won is terminal", () => {
    expect(checkLeadMove(lead(), "trial_booked", { trial: null })).toMatch(/Book a trial/);
    expect(checkLeadMove(lead(), "trial_booked", { trial: "booked" })).toBeNull();
    expect(
      checkLeadMove(lead({ stage: "trial_booked" }), "trial_done", { trial: "no_show" }),
    ).toMatch(/didn't attend/);
    expect(checkLeadMove(lead(), "lost", { trial: null })).toMatch(/why/);
    expect(checkLeadMove(lead({ stage: "won" }), "new", { trial: null })).toMatch(/can't move/);
    expect(checkLeadMove(lead({ stage: "lost" }), "contacted", { trial: null })).toMatch(/Reopen/);
    expect(leadMoves(lead(), { trial: null })).toEqual(["contacted", "offer", "won", "lost"]);
  });

  it("no marketing without consent; service replies are fine", () => {
    expect(contactBlocker(lead(), "marketing", "email")).toBe("No marketing consent recorded");
    expect(
      contactBlocker(
        lead({ consent: { marketing: false, recordedAt: NOW.toISOString(), via: "web_form" } }),
        "marketing",
        "email",
      ),
    ).toBe("Opted out of marketing");
    expect(contactBlocker(lead(), "service", "email")).toBeNull();
    expect(contactBlocker(lead(), "service", "whatsapp")).toBe("No phone number");
    const ok = lead({
      id: "led_2",
      consent: { marketing: true, recordedAt: NOW.toISOString(), via: "web_form" },
    });
    const r = marketingAudience([lead(), ok], "marketing", "email");
    expect(r.eligible.map((l) => l.id)).toEqual(["led_2"]);
    expect(r.skipped[0]!.reason).toBe("No marketing consent recorded");
  });

  it("follow-ups: due today, overdue before, none when closed", () => {
    expect(followUpState(lead({ followUpOn: "2026-09-28" }), "2026-09-28")).toBe("due");
    expect(followUpState(lead({ followUpOn: "2026-09-27" }), "2026-09-28")).toBe("overdue");
    expect(followUpState(lead({ followUpOn: "2026-09-30" }), "2026-09-28")).toBe("scheduled");
    expect(followUpState(lead({ followUpOn: "2026-09-27", stage: "won" }), "2026-09-28")).toBe(
      "none",
    );
  });

  it("attributes conversion per source", () => {
    const stats = sourceAttribution([
      lead({ source: "referral", stage: "won" }),
      lead({ source: "referral", stage: "lost" }),
      lead({ source: "referral", stage: "contacted" }),
      lead({ source: "website" }),
    ]);
    expect(stats.find((s) => s.source === "referral")).toMatchObject({
      total: 3,
      open: 1,
      won: 1,
      lost: 1,
      conversion: 0.5,
    });
    expect(stats.find((s) => s.source === "website")!.conversion).toBeNull();
  });

  it("validates a new lead", () => {
    const d = {
      source: "referral" as const,
      contact: { firstName: "A", lastName: "B" },
      marketingConsent: false,
    };
    expect(validateLeadDraft(d).map((e) => e.field)).toEqual(["contact.email", "sourceDetail"]);
  });
});

describe("registrations and trials", () => {
  it("decisions follow the status machine and team capacity", () => {
    expect(
      checkRegistrationDecision({ status: "submitted" }, "accept", {
        teamId: "tea_1",
        teamFull: false,
      }),
    ).toBeNull();
    expect(
      checkRegistrationDecision({ status: "submitted" }, "accept", {
        teamId: "tea_1",
        teamFull: true,
      }),
    ).toMatch(/waitlist/);
    expect(
      checkRegistrationDecision({ status: "submitted" }, "waitlist", {
        teamId: "tea_1",
        teamFull: false,
      }),
    ).toMatch(/free place/);
    expect(checkRegistrationDecision({ status: "in_review" }, "decline", {})).toMatch(/reason/);
    expect(checkRegistrationDecision({ status: "accepted" }, "decline", { reason: "x" })).toMatch(
      /can't be declined/,
    );
  });

  it("validates a request; the public link needs the terms", () => {
    const d = {
      child: {
        firstName: "Mira",
        lastName: "Haddad",
        dateOfBirth: "2016-05-01",
        gender: "female" as const,
      },
      guardian: { firstName: "Rana", lastName: "Haddad", email: "rana@example.com", phone: null },
      sportKey: "swimming" as const,
      marketingConsent: false,
    };
    expect(validateRegistrationRequest(d, "2026-09-28", "family_app")).toEqual([]);
    // The family app's placeholder guardian ("-") is replaced server-side: it must pass here.
    expect(
      validateRegistrationRequest(
        { ...d, guardian: { ...d.guardian, firstName: "-", lastName: "-" } },
        "2026-09-28",
        "family_app",
      ),
    ).toEqual([]);
    // The same placeholder typed on the public form is refused.
    expect(
      validateRegistrationRequest(
        { ...d, guardian: { ...d.guardian, firstName: "-", lastName: "-" }, acceptTerms: true },
        "2026-09-28",
        "public_link",
      ).map((x) => x.field),
    ).toEqual(["guardian.firstName", "guardian.lastName"]);
    expect(validateRegistrationRequest(d, "2026-09-28", "public_link").map((e) => e.field)).toEqual(
      ["acceptTerms"],
    );
    expect(
      validateRegistrationRequest({ ...d, sportKey: "" }, "2026-09-28", "family_app")[0]!.field,
    ).toBe("sportKey");
    // A name typed on the form is a name: no sentence, no address, no digits.
    const hostile = (firstName: string) =>
      validateRegistrationRequest(
        { ...d, guardian: { ...d.guardian, firstName }, acceptTerms: true },
        "2026-09-28",
        "public_link",
      ).map((e) => e.field);
    for (const bad of [
      "Click evil.com to verify your account now please",
      "visit evil.com",
      "http://evil.example/login",
      "me@evil.test",
      "Nadia2",
      "A".repeat(61),
    ])
      expect(hostile(bad), bad).toEqual(["guardian.firstName"]);
    for (const ok of ["Nadia", "Mary-Anne", "O'Neil", "O’Brien", "محمد", "Анна", "Jr."])
      expect(hostile(ok), ok).toEqual([]);
  });

  it("books trials only on future, open trial sessions", () => {
    const ev = { kind: "trial" as const, status: "scheduled" as const, startsAt: hours(48) };
    expect(checkTrialBooking(ev, 0, NOW)).toBeNull();
    expect(checkTrialBooking({ ...ev, kind: "training" }, 0, NOW)).toMatch(/trial session/);
    expect(checkTrialBooking({ ...ev, startsAt: hours(-1) }, 0, NOW)).toMatch(/started/);
    expect(checkTrialBooking(ev, 12, NOW)).toMatch(/full/);
  });
});
