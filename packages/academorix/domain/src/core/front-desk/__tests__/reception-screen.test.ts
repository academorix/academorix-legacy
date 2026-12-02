import { describe, expect, it } from "vitest";

import {
  RECEPTION_NOTICE_BODY_MAX,
  receptionNotices,
  receptionScreenSessions,
  type ReceptionNoticeInput,
  type ReceptionScreenSessionInput,
} from "../reception-screen";

const NOW = new Date("2026-11-29T15:00:00.000Z");
const DAY = 86_400_000;

const session = (over: Partial<ReceptionScreenSessionInput["event"]> = {}, team = "U10 Boys") =>
  ({
    event: {
      id: `evt_${team}_${over.kind ?? "training"}`,
      kind: "training",
      status: "scheduled",
      sportKey: "football",
      title: "Omar's catch-up with Coach Sara",
      venue: "Pitch 2",
      startsAt: "2026-11-29T15:30:00.000Z",
      endsAt: "2026-11-29T16:30:00.000Z",
      meetAt: null,
      notes: "Lina has a sore ankle",
      ...over,
    },
    team: { name: team },
    scopePath: "root.branch.team",
    roster: [{ athleteId: "ath_1", firstName: "Omar", lastName: "Khan" }],
  }) satisfies ReceptionScreenSessionInput;

describe("receptionScreenSessions", () => {
  it("a session is its team, kind, place and times: never its title, notes or roster", () => {
    const out = receptionScreenSessions([session()], NOW);
    expect(out).toEqual([
      {
        eventId: "evt_U10 Boys_training",
        teamName: "U10 Boys",
        kind: "training",
        sportKey: "football",
        venue: "Pitch 2",
        startsAt: "2026-11-29T15:30:00.000Z",
        endsAt: "2026-11-29T16:30:00.000Z",
        phase: "arriving",
        cancelled: false,
      },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/Omar|Khan|Lina|Sara|ankle|ath_/);
  });

  it("a private session is left out whole; a cancelled one says so; earliest first", () => {
    const out = receptionScreenSessions(
      [
        session({ kind: "private_session" }, "Private"),
        session(
          {
            kind: "match",
            startsAt: "2026-11-29T18:00:00.000Z",
            endsAt: "2026-11-29T19:30:00.000Z",
          },
          "U12 Girls",
        ),
        session(
          {
            status: "cancelled",
            startsAt: "2026-11-29T09:00:00.000Z",
            endsAt: "2026-11-29T10:00:00.000Z",
          },
          "U8 Mini",
        ),
      ],
      NOW,
    );
    expect(out.map((s) => [s.teamName, s.kind, s.cancelled, s.phase])).toEqual([
      ["U8 Mini", "training", true, "finished"],
      ["U12 Girls", "match", false, "upcoming"],
    ]);
  });
});

const notice = (over: Partial<ReceptionNoticeInput> = {}): ReceptionNoticeInput => ({
  id: "ann_1",
  title: "Pool closed on Friday",
  body: "Swimming moves to Saturday morning.",
  translations: { ar: { title: "المسبح مغلق يوم الجمعة", body: "تنتقل السباحة إلى صباح السبت." } },
  pinned: true,
  status: "sent",
  sendAt: new Date(NOW.getTime() - DAY),
  teamIds: [],
  personas: ["guardian"],
  scopePaths: [],
  ...over,
});

describe("receptionNotices", () => {
  it("pinned family notices from the last 30 days, newest first, at most five", () => {
    const rows = Array.from({ length: 7 }, (_, i) =>
      notice({ id: `ann_${i}`, sendAt: new Date(NOW.getTime() - (i + 1) * DAY) }),
    );
    expect(receptionNotices(rows, NOW, null).map((n) => n.id)).toEqual([
      "ann_0",
      "ann_1",
      "ann_2",
      "ann_3",
      "ann_4",
    ]);
  });

  it("leaves out unpinned, unsent, scheduled, old, team and staff-only notices", () => {
    const rows = [
      notice({ id: "unpinned", pinned: false }),
      notice({ id: "draft", status: "scheduled" }),
      notice({ id: "later", sendAt: new Date(NOW.getTime() + DAY) }),
      notice({ id: "old", sendAt: new Date(NOW.getTime() - 31 * DAY) }),
      notice({ id: "team", teamIds: ["tea_1"] }),
      notice({ id: "staff", personas: ["coach", "admin"] }),
      notice({ id: "ok" }),
    ];
    expect(receptionNotices(rows, NOW, null).map((n) => n.id)).toEqual(["ok"]);
  });

  it("a desk narrowed to a branch shows the academy's notices and its branch's, not another branch's", () => {
    const rows = [
      notice({ id: "academy", scopePaths: ["root"] }),
      notice({ id: "mine", scopePaths: ["root.north"] }),
      notice({ id: "theirs", scopePaths: ["root.south"] }),
    ];
    expect(
      receptionNotices(rows, NOW, "root.north")
        .map((n) => n.id)
        .sort(),
    ).toEqual(["academy", "mine"]);
    expect(receptionNotices(rows, NOW, null)).toHaveLength(3);
  });

  it("cuts a long body to 280 characters, translations too", () => {
    const long = "x".repeat(400);
    const [n] = receptionNotices(
      [notice({ body: long, translations: { ru: { title: "t", body: long } } })],
      NOW,
      null,
    );
    expect(n?.body).toHaveLength(RECEPTION_NOTICE_BODY_MAX);
    expect(n?.translations.ru?.body).toHaveLength(RECEPTION_NOTICE_BODY_MAX);
  });
});
