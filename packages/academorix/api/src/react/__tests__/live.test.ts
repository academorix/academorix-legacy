import { describe, expect, it, vi } from "vitest";

import { queryKeys } from "..";
import { createChangeFeed, parseLiveFrame } from "../../http/live-changes";
import { competitionKeys } from "../competition";
import { createInvalidationBatcher, LIVE_RESOURCE_KEYS, liveKeysFor } from "../live";
import { developmentKeys } from "../development";
import { documentsKeys } from "../documents";
import { notificationKeys } from "../notifications";
import { facilityKeys } from "../facilities";
import { financeKeys } from "../finance";
import { frontDeskKeys } from "../front-desk";
import { goalKeys } from "../goals";
import { marketingKeys } from "../marketing";
import { privateSessionKeys } from "../private-sessions";
import { regionKeys } from "../regions";
import { registerKeys } from "../registers";
import { rosterKeys } from "../rosters";
import { scheduleKeys } from "../scheduling";
import { supportKeys } from "../support";
import { tenancyKeys } from "../tenancy";

/** True when `prefix` is a prefix of `key` (react-query's partial matching). */
const prefixes = (prefix: readonly unknown[], key: readonly unknown[]) =>
  prefix.every((p, i) => JSON.stringify(p) === JSON.stringify(key[i]));
const hits = (resource: string, key: readonly unknown[]) =>
  liveKeysFor([resource]).some((p) => prefixes(p, key));

describe("LIVE_RESOURCE_KEYS — resource → query key prefixes", () => {
  it("an athlete change reaches the athlete lists, profile, households and rosters", () => {
    expect(hits("athlete", queryKeys.adminAthletePage({}))).toBe(true);
    expect(hits("athlete", queryKeys.adminAthletes())).toBe(true);
    expect(hits("athlete", queryKeys.adminAthlete("ath_1"))).toBe(true);
    expect(hits("athlete", queryKeys.athleteTimeline("ath_1"))).toBe(true);
    expect(hits("athlete", queryKeys.adminHouseholds())).toBe(true);
    expect(hits("athlete", rosterKeys.board(null))).toBe(true);
    expect(hits("athlete", queryKeys.adminSeasons)).toBe(false);
  });

  it("an event change reaches the schedule board, event lists and coach home", () => {
    expect(hits("event", scheduleKeys.board({ from: "a", to: "b" }))).toBe(true);
    expect(hits("event", queryKeys.events({ from: "a", to: "b" } as never))).toBe(true);
    expect(hits("event", queryKeys.event("evt_1"))).toBe(true);
    expect(hits("event", queryKeys.adminEvents({ from: "a", to: "b" }))).toBe(true);
    expect(hits("event", queryKeys.coachToday)).toBe(true);
    // Feed settings are not session data.
    expect(hits("event", scheduleKeys.feeds)).toBe(false);
  });

  it("a season change reaches the seasons list, season detail, structure and tenancy", () => {
    expect(hits("season", queryKeys.adminSeasons)).toBe(true);
    expect(hits("season", queryKeys.adminSeason("sea_1"))).toBe(true);
    expect(hits("season", queryKeys.adminStructure)).toBe(true);
    expect(hits("season", tenancyKeys.snapshot)).toBe(true);
    expect(hits("season", queryKeys.adminAthletePage({}))).toBe(false);
  });

  it("scope and team changes reach the structure, regions and team screens", () => {
    expect(hits("scope", tenancyKeys.snapshot)).toBe(true);
    expect(hits("scope", regionKeys.board)).toBe(true);
    expect(hits("scope", queryKeys.adminStructure)).toBe(true);
    expect(hits("team", queryKeys.adminTeams)).toBe(true);
    expect(hits("team", queryKeys.team("tea_1"))).toBe(true);
    expect(hits("team", queryKeys.myTeams)).toBe(true);
  });

  it("sport, staff, transfer and private-session changes reach their screens (row 15.26)", () => {
    expect(hits("sport", queryKeys.adminSports)).toBe(true);
    expect(hits("sport", queryKeys.adminStructure)).toBe(true);
    expect(hits("staff", queryKeys.adminStaff)).toBe(true);
    expect(hits("staff", ["admin", "branch-staff", "scp_1"])).toBe(true);
    expect(hits("staff", ["staffPhoto", "ten_1", "usr_1", "256"])).toBe(true);
    expect(hits("staff", ["admin", "staffPhotos", "ten_1", "needed"])).toBe(true);
    expect(hits("staff", queryKeys.team("tea_1"))).toBe(true);
    expect(hits("scope", ["admin", "branch-staff", "scp_1"])).toBe(true);
    expect(hits("transfer", queryKeys.adminTransfers())).toBe(true);
    expect(hits("transfer", queryKeys.adminAthlete("ath_1"))).toBe(true);
    expect(hits("private_booking", privateSessionKeys.board)).toBe(true);
    expect(hits("private_coach", privateSessionKeys.board)).toBe(true);
    expect(hits("private_booking", queryKeys.adminStaff)).toBe(false);
  });

  it("a background job's change reaches the member's jobs list, not the whole inbox (V2)", () => {
    expect(hits("background_job", ["notifications", "jobs"])).toBe(true);
    expect(hits("background_job", ["notifications", "inbox", {}])).toBe(false);
  });

  it("never names the whole 'admin' or 'audit' roots (too broad for a notice)", () => {
    for (const keys of Object.values(LIVE_RESOURCE_KEYS))
      for (const k of keys) {
        expect(k).not.toEqual(["admin"]);
        expect(k[0]).not.toBe("audit");
      }
  });

  it("dedupes across resources and ignores unknown ones", () => {
    const keys = liveKeysFor(["season", "team", "nope", "toString"]);
    const ids = keys.map((k) => JSON.stringify(k));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(JSON.stringify(["tenancy"]));
    expect(liveKeysFor(["nope", "constructor"])).toEqual([]);
  });

  it("an invoice change reaches the admin invoices and commerce overview", () => {
    expect(hits("invoice", queryKeys.adminInvoices())).toBe(true);
    expect(hits("invoice", queryKeys.adminOverview)).toBe(true);
    expect(hits("invoice", queryKeys.adminAthletePage({}))).toBe(false);
  });

  it("an invoice change reaches the console's Refine invoice list (live-tables.spec, ACA-1997)", () => {
    // Refine v5 keys a list ["data", <provider>, <resource>, "list", params]; the table of
    // Finance › Invoices is that list, so a void in another window must invalidate it.
    expect(hits("invoice", ["data", "default", "invoices", "list", { filters: [] }])).toBe(true);
  });

  it("an attendance change reaches registers, coach today, event and admin overview", () => {
    expect(hits("attendance", registerKeys.list({ from: "a", to: "b" }))).toBe(true);
    expect(hits("attendance", queryKeys.coachToday)).toBe(true);
    expect(hits("attendance", queryKeys.event("evt_1"))).toBe(true);
    expect(hits("attendance", queryKeys.adminOverview)).toBe(true);
    expect(hits("attendance", queryKeys.adminSeasons)).toBe(false);
  });

  it("an enrollment change reaches rosters and admin athlete/team screens", () => {
    expect(hits("enrollment", rosterKeys.board(null))).toBe(true);
    expect(hits("enrollment", queryKeys.adminAthletePage({}))).toBe(true);
    expect(hits("enrollment", queryKeys.adminAthletes())).toBe(true);
    expect(hits("enrollment", queryKeys.adminTeams)).toBe(true);
    expect(hits("enrollment", queryKeys.team("tea_1"))).toBe(true);
    expect(hits("enrollment", queryKeys.adminInvoices())).toBe(false);
  });

  it("checkin, visitor, day_pass and approval changes reach front desk", () => {
    expect(hits("checkin", frontDeskKeys.board())).toBe(true);
    expect(hits("checkin", registerKeys.list({ from: "a", to: "b" }))).toBe(true);
    expect(hits("visitor", frontDeskKeys.board())).toBe(true);
    expect(hits("day_pass", frontDeskKeys.board())).toBe(true);
    expect(hits("approval", frontDeskKeys.board())).toBe(true);
    expect(hits("approval", queryKeys.adminSeasons)).toBe(false);
  });

  it("facility, facility_block and facility_booking changes reach facilities", () => {
    expect(hits("facility", facilityKeys.bookings({} as never))).toBe(true);
    expect(hits("facility_block", facilityKeys.bookings({} as never))).toBe(true);
    expect(hits("facility_booking", facilityKeys.bookings({} as never))).toBe(true);
    expect(hits("facility", queryKeys.adminSeasons)).toBe(false);
  });

  it("the live Venue page redraws on a venue, a check-in, an attendance or a session change (L1)", () => {
    const live = facilityKeys.venueLive("res_1", "2026-11-17T17:00:00Z");
    expect(hits("venue", live)).toBe(true);
    expect(hits("venue", facilityKeys.venueModel("res_1", false))).toBe(true);
    expect(hits("checkin", live)).toBe(true);
    expect(hits("attendance", live)).toBe(true);
    expect(hits("event", live)).toBe(true);
    expect(hits("athlete", live)).toBe(false);
  });

  it("document, document_template and signature_request changes reach documents", () => {
    expect(hits("document", documentsKeys.queue())).toBe(true);
    expect(hits("document_template", documentsKeys.queue())).toBe(true);
    expect(hits("signature_request", documentsKeys.queue())).toBe(true);
    expect(hits("document", queryKeys.adminSeasons)).toBe(false);
  });

  it("competition and fixture changes reach competition screens", () => {
    expect(hits("competition", competitionKeys.list())).toBe(true);
    expect(hits("fixture", competitionKeys.list())).toBe(true);
    expect(hits("fixture", queryKeys.adminAthletePage({}))).toBe(false);
  });

  it("registration_window and age_rule changes reach structure and seasons", () => {
    expect(hits("registration_window", queryKeys.adminStructure)).toBe(true);
    expect(hits("registration_window", queryKeys.adminSeasons)).toBe(true);
    expect(hits("registration_window", queryKeys.adminSeason("sea_1"))).toBe(true);
    expect(hits("age_rule", queryKeys.adminStructure)).toBe(true);
    expect(hits("age_rule", queryKeys.adminSeasons)).toBe(true);
    expect(hits("age_rule", queryKeys.adminAthletePage({}))).toBe(false);
  });

  it("expense, vendor, pay_run and recurring_expense changes reach finance", () => {
    expect(hits("expense", financeKeys.expenses())).toBe(true);
    expect(hits("expense_category", financeKeys.expenses())).toBe(true);
    expect(hits("vendor", financeKeys.expenses())).toBe(true);
    expect(hits("pay_run", financeKeys.expenses())).toBe(true);
    expect(hits("recurring_expense", financeKeys.expenses())).toBe(true);
    expect(hits("expense", queryKeys.adminAthletePage({}))).toBe(false);
  });

  it("goal changes reach goals and development", () => {
    expect(hits("goal", goalKeys.team())).toBe(true);
    expect(hits("goal", developmentKeys.pathways)).toBe(true);
    expect(hits("goal", queryKeys.adminSeasons)).toBe(false);
  });

  it("award, pathway, scouting_note, development_card and player_card changes reach development", () => {
    expect(hits("award", developmentKeys.pathways)).toBe(true);
    expect(hits("pathway", developmentKeys.pathways)).toBe(true);
    expect(hits("scouting_note", developmentKeys.pathways)).toBe(true);
    expect(hits("development_card", developmentKeys.pathways)).toBe(true);
    expect(hits("player_card", developmentKeys.pathways)).toBe(true);
    expect(hits("award", queryKeys.adminSeasons)).toBe(false);
  });

  it("campaign, audience, automation and marketing_template changes reach marketing", () => {
    expect(hits("campaign", marketingKeys.overview)).toBe(true);
    expect(hits("audience", marketingKeys.overview)).toBe(true);
    expect(hits("automation", marketingKeys.overview)).toBe(true);
    expect(hits("marketing_template", marketingKeys.overview)).toBe(true);
    expect(hits("campaign", queryKeys.adminSeasons)).toBe(false);
  });

  it("support_ticket changes reach support", () => {
    expect(hits("support_ticket", supportKeys.grants)).toBe(true);
    expect(hits("support_ticket", queryKeys.adminSeasons)).toBe(false);
  });
});

function fakeTimers() {
  let t = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, x]) => x.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        t = due[1].at;
        due[1].fn();
      }
      t = end;
    },
  };
}

describe("createInvalidationBatcher", () => {
  it("coalesces a burst into one flush after the quiet period", () => {
    const clock = fakeTimers();
    const flushed: string[][][] = [];
    const b = createInvalidationBatcher({ ...clock, flush: (k) => flushed.push(k), delayMs: 400 });
    b.add("athlete");
    clock.advance(100);
    b.add("athlete");
    b.add("season");
    clock.advance(399);
    expect(flushed).toHaveLength(0);
    clock.advance(1);
    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toEqual(liveKeysFor(["athlete", "season"]));
  });

  it("a steady stream still flushes by maxWait", () => {
    const clock = fakeTimers();
    let n = 0;
    const b = createInvalidationBatcher({
      ...clock,
      flush: () => n++,
      delayMs: 400,
      maxWaitMs: 1_000,
    });
    for (let i = 0; i < 10; i++) {
      b.add("event");
      clock.advance(300);
    }
    expect(n).toBeGreaterThanOrEqual(2);
  });

  it("unknown resources schedule nothing; addAll covers every mapped key; dispose cancels", () => {
    const clock = fakeTimers();
    const flushed: string[][][] = [];
    const b = createInvalidationBatcher({ ...clock, flush: (k) => flushed.push(k) });
    b.add("unknown");
    clock.advance(5_000);
    expect(flushed).toHaveLength(0);
    b.addAll();
    clock.advance(5_000);
    expect(flushed[0]).toEqual(liveKeysFor(Object.keys(LIVE_RESOURCE_KEYS)));
    b.add("athlete");
    b.dispose();
    clock.advance(5_000);
    expect(flushed).toHaveLength(1);
  });
});

describe("the change feed", () => {
  it("parses change frames and ignores hello, ping and junk", () => {
    expect(
      parseLiveFrame({ t: "change", resource: "athlete", id: "ath_1", op: "update", at: "x" }),
    ).toEqual({ resource: "athlete", id: "ath_1", op: "update", at: "x" });
    expect(parseLiveFrame({ t: "hello" })).toBeNull();
    expect(parseLiveFrame({ t: "ping" })).toBeNull();
    expect(parseLiveFrame({ t: "change", resource: "athlete", id: "a", op: "drop" })).toBeNull();
    expect(parseLiveFrame("change")).toBeNull();
  });

  it("opens on the first subscriber, reports a reconnect, and closes after the last", () => {
    const sockets: { h: Parameters<Parameters<typeof createChangeFeed>[0]>[1]; closed: boolean }[] =
      [];
    const feed = createChangeFeed((_path, h) => {
      const s = { h, closed: false };
      sockets.push(s);
      return { send: () => undefined, close: () => void (s.closed = true) };
    });
    const seen: string[] = [];
    const off = feed.subscribe({
      change: (c) => seen.push(`${c.resource}:${c.op}`),
      reconnected: () => seen.push("reconnected"),
    });
    expect(sockets).toHaveLength(1);
    sockets[0]!.h.onOpen();
    sockets[0]!.h.onMessage({ t: "change", resource: "event", id: "evt_1", op: "create" });
    expect(seen).toEqual(["event:create"]);
    vi.useFakeTimers();
    try {
      sockets[0]!.h.onClose({ final: false });
      vi.advanceTimersByTime(1_000); // first backoff step
      expect(sockets).toHaveLength(2);
      sockets[1]!.h.onOpen();
      expect(seen).toEqual(["event:create", "reconnected"]);
      off();
      expect(sockets[1]!.closed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the notification inbox and a burst of changes", () => {
  it("a notification notice refreshes the inbox list and the unread badge", () => {
    expect(hits("notification", notificationKeys.inbox({} as never))).toBe(true);
    expect(hits("notification", notificationKeys.counts)).toBe(true);
    expect(hits("payer_invoice", ["commerce", "orders", "all"])).toBe(true);
  });

  it("400 changes in a burst flush once, with each key prefix once", () => {
    const flush = vi.fn();
    const timers: (() => void)[] = [];
    const b = createInvalidationBatcher({
      flush,
      setTimer: (fn) => timers.push(fn),
      clearTimer: () => undefined,
    });
    for (let i = 0; i < 400; i++) b.add("athlete");
    // Only the last armed timer fires; the batcher cleared the earlier ones.
    timers.at(-1)!();
    expect(flush).toHaveBeenCalledTimes(1);
    const keys = flush.mock.calls[0]![0] as string[][];
    expect(new Set(keys.map((k) => JSON.stringify(k))).size).toBe(keys.length);
  });
});
