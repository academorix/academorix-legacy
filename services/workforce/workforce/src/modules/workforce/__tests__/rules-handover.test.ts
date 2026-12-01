import { describe, expect, it } from "vitest";

import {
  HANDOVER_KEEP_DAYS,
  HANDOVER_NOTE_MAX,
  cleanHandoverNote,
  handoverExpiry,
  handoverOpen,
  healthTermsIn,
  nextPeople,
  pickHandoverShift,
  readChecks,
  splitNote,
  takenOver,
  takeoverFloor,
  takesOver,
  type NextCandidate,
  type OpenHandover,
  type ShiftSpan,
  type TakingShift,
} from "../functions/rules-handover";

/*
 * ACA-1507, the shift handover's pure rules: the four checks, the note (cleaned, at most 1,000
 * characters, never a child's health in three languages), when a shift can be handed over, which
 * shift is handed over now, who comes next at the venue, and the 90-day expiry.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (iso: string) => new Date(iso);
const shift = (id: string, start: string, end: string): ShiftSpan => ({
  id,
  startsAt: at(start),
  endsAt: at(end),
});

describe("readChecks", () => {
  it("takes the four checks as booleans", () => {
    expect(
      readChecks({
        keysReturned: true,
        pickupsDone: false,
        issueReported: true,
        equipmentBack: false,
      }),
    ).toEqual({
      keysReturned: true,
      pickupsDone: false,
      issueReported: true,
      equipmentBack: false,
    });
  });

  it("refuses a missing or non-boolean check, and anything that is not an object", () => {
    expect(readChecks({ keysReturned: true, pickupsDone: true, issueReported: true })).toBeNull();
    expect(
      readChecks({
        keysReturned: "yes",
        pickupsDone: true,
        issueReported: true,
        equipmentBack: true,
      }),
    ).toBeNull();
    expect(readChecks(null)).toBeNull();
    expect(readChecks("all")).toBeNull();
  });

  it("drops anything else the request carries", () => {
    expect(
      readChecks({
        keysReturned: true,
        pickupsDone: true,
        issueReported: false,
        equipmentBack: true,
        childHealth: "x",
      }),
    ).toEqual({ keysReturned: true, pickupsDone: true, issueReported: false, equipmentBack: true });
  });
});

describe("healthTermsIn", () => {
  it("finds a child's health in English, Arabic and Russian", () => {
    expect(healthTermsIn("Musa used his inhaler twice")).toEqual(["inhaler"]);
    expect(healthTermsIn("Peanut ALLERGY reaction at 17:20")).toEqual(["allerg"]);
    expect(healthTermsIn("Lina was injured on pitch 2")).toEqual(["injur"]);
    expect(healthTermsIn("عنده حساسية من الفول السوداني")).toEqual(["حساسية"]);
    expect(healthTermsIn("أخذ الدواء في الاستراحة")).toEqual(["دواء"]);
    expect(healthTermsIn("У Миши астма, нужен ингалятор")).toEqual(["астм", "ингалятор"]);
  });

  it("matches a vowelled Arabic word", () => {
    expect(healthTermsIn("إِصابة في الركبة")).toEqual(["إصابة"]);
  });

  it("leaves the words of a venue and a shift alone", () => {
    expect(
      healthTermsIn(
        "Goal net torn on the east side, reported in Issues.\nMusa waited until 17:50, handed over at bay 4.\nKeys for the Dojo are with Yusuf until 15:00",
      ),
    ).toEqual([]);
    expect(healthTermsIn("الشبكة ممزقة في الملعب 1، المفاتيح مع يوسف")).toEqual([]);
    expect(healthTermsIn("Ключи у Юсуфа до 15:00, приступили к уборке")).toEqual([]);
    expect(healthTermsIn("الشبكات مربوطة، نوبة المساء تبدأ 17:30")).toEqual([]);
    expect(healthTermsIn("Medicine ball back in the kit room")).toEqual([]);
  });

  it("matches at the start of a word only for Latin and Cyrillic stems", () => {
    expect(healthTermsIn("the reinjury list")).toEqual([]);
    expect(healthTermsIn("Feverish evening")).toEqual(["fever"]);
  });
});

describe("cleanHandoverNote", () => {
  it("trims lines, drops blank runs and control characters; empty is no note", () => {
    expect(
      cleanHandoverNote("  Keys with Yusuf  \r\n\r\n\r\n Lost property: shelf 2 \u0007"),
    ).toEqual({ ok: true, note: "Keys with Yusuf\n\nLost property: shelf 2" });
    expect(cleanHandoverNote("   \n  ")).toEqual({ ok: true, note: null });
    expect(cleanHandoverNote(undefined)).toEqual({ ok: true, note: null });
    expect(cleanHandoverNote(null)).toEqual({ ok: true, note: null });
  });

  it("refuses a note over the limit, a note that is not text, and a child's health", () => {
    expect(cleanHandoverNote("x".repeat(HANDOVER_NOTE_MAX))).toEqual({
      ok: true,
      note: "x".repeat(HANDOVER_NOTE_MAX),
    });
    expect(cleanHandoverNote("x".repeat(HANDOVER_NOTE_MAX + 1))).toEqual({
      ok: false,
      why: "too_long",
    });
    expect(cleanHandoverNote(42)).toEqual({ ok: false, why: "invalid" });
    expect(cleanHandoverNote("Adam had a seizure after training")).toEqual({
      ok: false,
      why: "health",
    });
  });
});

describe("when a shift can be handed over", () => {
  const s = shift("wsh_a", "2026-11-28T13:00:00Z", "2026-11-28T17:30:00Z");

  it("from 30 minutes before it starts to 12 hours after it ends", () => {
    expect(handoverOpen(s, at("2026-11-28T12:29:00Z"))).toBe(false);
    expect(handoverOpen(s, at("2026-11-28T12:30:00Z"))).toBe(true);
    expect(handoverOpen(s, at("2026-11-28T17:30:00Z"))).toBe(true);
    expect(handoverOpen(s, at("2026-11-29T05:30:00Z"))).toBe(true);
    expect(handoverOpen(s, at("2026-11-29T05:31:00Z"))).toBe(false);
  });

  it("picks the open shift whose end is nearest, never one already handed over", () => {
    const morning = shift("wsh_m", "2026-11-28T06:00:00Z", "2026-11-28T10:00:00Z");
    const afternoon = shift("wsh_p", "2026-11-28T13:00:00Z", "2026-11-28T17:30:00Z");
    const tomorrow = shift("wsh_t", "2026-11-29T13:00:00Z", "2026-11-29T17:30:00Z");
    const now = at("2026-11-28T17:25:00Z");
    expect(pickHandoverShift([morning, afternoon, tomorrow], now, new Set())?.id).toBe("wsh_p");
    expect(pickHandoverShift([morning, afternoon, tomorrow], now, new Set(["wsh_p"]))?.id).toBe(
      "wsh_m",
    );
    expect(pickHandoverShift([tomorrow], now, new Set())).toBeNull();
  });
});

describe("nextPeople", () => {
  const mine = shift("wsh_me", "2026-11-28T13:00:00Z", "2026-11-28T17:30:00Z");
  const c = (staffId: string, shiftId: string, start: string): NextCandidate => ({
    staffId,
    shiftId,
    startsAt: at(start),
  });

  it("earliest first from an hour before the end to 12 hours after, each person once, never me", () => {
    const people = nextPeople(
      [
        c("usr_late", "wsh_3", "2026-11-29T06:00:00Z"),
        c("usr_karim", "wsh_2", "2026-11-28T17:30:00Z"),
        c("usr_karim", "wsh_4", "2026-11-28T19:00:00Z"),
        c("usr_me", "wsh_5", "2026-11-28T18:00:00Z"),
        c("usr_early", "wsh_6", "2026-11-28T16:00:00Z"),
        c("usr_noor", "wsh_7", "2026-11-28T16:45:00Z"),
        c("usr_same", "wsh_me", "2026-11-28T13:00:00Z"),
      ],
      mine,
      "usr_me",
    );
    expect(people.map((p) => p.staffId)).toEqual(["usr_noor", "usr_karim"]);
  });

  it("keeps at most `limit` people", () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      c(`usr_${i}`, `wsh_${i}`, new Date(mine.endsAt.getTime() + i * MIN).toISOString()),
    );
    expect(nextPeople(many, mine, "usr_me")).toHaveLength(10);
    expect(nextPeople(many, mine, "usr_me", 3)).toHaveLength(3);
  });
});

describe("takesOver", () => {
  const end = at("2026-11-28T17:30:00Z");

  it("from an hour before the end until 12 hours after, both ends included", () => {
    expect(takesOver(end, at("2026-11-28T16:30:00Z"))).toBe(true);
    expect(takesOver(end, at("2026-11-28T17:30:00Z"))).toBe(true);
    expect(takesOver(end, at("2026-11-29T05:30:00Z"))).toBe(true);
    expect(takesOver(end, at("2026-11-28T16:29:00Z"))).toBe(false);
    expect(takesOver(end, at("2026-11-29T05:31:00Z"))).toBe(false);
  });
});

describe("takenOver", () => {
  const ends = at("2026-11-28T17:30:00Z");
  const open = (over: Partial<OpenHandover> = {}): OpenHandover => ({
    id: "who_1",
    venueId: "res_pitch",
    shiftId: "wsh_out",
    fromStaffId: "usr_omar",
    toStaffId: null,
    toNextShift: true,
    shiftEndsAt: ends,
    ...over,
  });
  const mine = (over: Partial<TakingShift> = {}): TakingShift => ({
    id: "wsh_in",
    venueId: "res_pitch",
    startsAt: at("2026-11-28T17:30:00Z"),
    ...over,
  });

  it("a live shift of mine at the venue, starting in the window, takes it over", () => {
    expect([...takenOver([open()], [mine()], "usr_karim")]).toEqual(["who_1"]);
    const later = mine({ startsAt: at("2026-11-29T05:00:00Z") });
    expect([...takenOver([open()], [later], "usr_karim")]).toEqual(["who_1"]);
  });

  it("not at another venue, not outside the window, not with no shift of mine", () => {
    expect(takenOver([open()], [mine({ venueId: "res_hall" })], "usr_karim").size).toBe(0);
    const tooLate = mine({ startsAt: at("2026-11-29T06:00:00Z") });
    expect(takenOver([open()], [tooLate], "usr_karim").size).toBe(0);
    const tooEarly = mine({ startsAt: at("2026-11-28T13:00:00Z") });
    expect(takenOver([open()], [tooEarly], "usr_karim").size).toBe(0);
    expect(takenOver([open()], [], "usr_karim").size).toBe(0);
  });

  it("never one with a recipient, one I wrote, the handed-over shift itself, or one gone", () => {
    expect(takenOver([open({ toStaffId: "usr_noor" })], [mine()], "usr_karim").size).toBe(0);
    expect(takenOver([open()], [mine()], "usr_omar").size).toBe(0);
    expect(takenOver([open()], [mine({ id: "wsh_out" })], "usr_karim").size).toBe(0);
    for (const gone of [{ venueId: null }, { shiftId: null }, { shiftEndsAt: null }])
      expect(takenOver([open(gone)], [mine()], "usr_karim").size).toBe(0);
  });

  it("never one written to a named person whose link the erasure cleared", () => {
    expect(takenOver([open({ toNextShift: false })], [mine()], "usr_karim").size).toBe(0);
  });

  it("the floor reaches back 90 days, 12 hours and an hour", () => {
    const now = at("2026-11-28T12:00:00Z");
    expect(now.getTime() - takeoverFloor(now).getTime()).toBe(
      HANDOVER_KEEP_DAYS * 24 * HOUR + 13 * HOUR,
    );
  });
});

describe("expiry and reading", () => {
  it("a handover is kept 90 days", () => {
    const created = at("2026-11-28T17:31:00Z");
    expect(handoverExpiry(created).getTime() - created.getTime()).toBe(
      HANDOVER_KEEP_DAYS * 24 * HOUR,
    );
  });

  it("splits a note into its lines", () => {
    expect(splitNote("Net torn\n\nMusa waited until 17:50")).toEqual([
      "Net torn",
      "Musa waited until 17:50",
    ]);
    expect(splitNote(null)).toEqual([]);
  });
});
