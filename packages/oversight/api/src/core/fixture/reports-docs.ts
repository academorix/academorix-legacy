import type { Count, Rate, SportKey } from "../../contracts/common";
import { GENERIC_SPORT } from "../sports";
import type {
  ReportCell,
  ReportColumn,
  ReportDocument,
  ReportFigure,
  ReportRow,
  ReportSection,
} from "../../contracts/reports";
import { LEAF_OFFICE, LEAVES, OFFICES, type LeafSlot, type OfficeSlot } from "./base";
import { caseFigures } from "./cases-data";
import { figuresOf, officeFigures, type OfficeFigures } from "./figures";
import { inspectionFigures } from "./inspections-data";
import { wholeOffices } from "./overview";
import {
  AGE_BANDS,
  cellsFor,
  PARTICIPATION_SPORTS,
  RETENTION,
  shareOutInts,
} from "./participation-data";
import { pathway } from "./participation";
import { privacyFor, type Privacy } from "./privacy";
import type { Caller, FixtureState } from "./runtime";
import { view as safeguardingView } from "./safeguarding";
import { triageTimesShared } from "./shows";

/*
 * The reports of the catalogue as data (board CcReports, in the style of CcMinisterReportP1 and
 * P2): headline figures and tables, cut to the caller's reach before anything is counted and
 * suppressed here with the same rules as the screens. A report holds counts of children only as
 * `count` and `rate` cells; safety is counts and times; a report about staff is counts of adults
 * with the named record behind a request. The demo makes no file: a print or an export is a line
 * in the record of exports.
 */

const PERIOD = { from: "2026-10-14", to: "2026-11-13" } as const;
const BUCKETS = ["2026-11-21", "2026-11-28", "2026-12-05", "2026-12-14"] as const;

interface Ctx {
  caller: Caller;
  state: FixtureState;
  leaves: readonly LeafSlot[];
  f: OfficeFigures;
  p: Privacy;
  /** Safety counts are exact from the level of an office up. */
  whole: boolean;
  /** The offices wholly inside the caller's reach, in the board's order. */
  offices: readonly OfficeSlot[];
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const leavesOf = (o: OfficeSlot) => LEAVES.filter((l) => LEAF_OFFICE[l] === o);

const number = (n: number): ReportCell => ({ kind: "number", n });
const percent = (pct: number): ReportCell => ({ kind: "percent", pct });
const count = (value: Count): ReportCell => ({ kind: "count", value });
const rate = (value: Rate): ReportCell => ({ kind: "rate", value });
const word = (key: string): ReportCell => ({ kind: "word", key });
const none: ReportCell = { kind: "none" };

const col = (id: string): ReportColumn => ({ id, labelKey: id });
const cols = (...ids: string[]) => ids.map(col);
const figure = (
  id: string,
  value: ReportCell,
  hintKey?: string,
  hintParams?: Record<string, number>,
): ReportFigure => ({
  id,
  labelKey: id,
  value,
  ...(hintKey ? { hintKey, ...(hintParams ? { hintParams } : {}) } : {}),
});

function context(caller: Caller, state: FixtureState, scoped?: readonly LeafSlot[]): Ctx {
  const leaves = scoped ?? caller.official.leaves;
  return {
    caller,
    state,
    leaves,
    f: figuresOf(leaves),
    p: privacyFor(caller.world.profile),
    whole: wholeOffices(leaves),
    offices: OFFICES.filter((o) => leavesOf(o).every((l) => leaves.includes(l))),
  };
}

/** The label of the row that adds the offices up. */
const totalLabel = (c: Ctx): ReportCell =>
  word(c.offices.length === OFFICES.length ? "all_units" : "in_reach");

const officeCell = (c: Ctx, o: OfficeSlot): ReportCell => ({
  kind: "office",
  id: c.caller.world.officeOf[o].id,
});

/** One row per office wholly in reach, then the total of everything in reach. */
function byOffice(
  c: Ctx,
  office: (o: OfficeSlot, of: OfficeFigures) => ReportCell[],
  total: ReportCell[],
): ReportRow[] {
  return [
    ...c.offices.map((o) => ({
      id: `office_${o}`,
      cells: [officeCell(c, o), ...office(o, officeFigures(o))],
    })),
    { id: "total", total: true, cells: [totalLabel(c), ...total] },
  ];
}

const section = (
  id: string,
  columns: ReportColumn[],
  rows: ReportRow[],
  note?: { key: string; params?: Record<string, number> },
): ReportSection => ({
  id,
  titleKey: id,
  columns,
  rows,
  ...(note ? { noteKey: note.key, ...(note.params ? { noteParams: note.params } : {}) } : {}),
});

/** What suppression did: cells under the floor and the cells hidden with them. */
function suppressionOf(sections: readonly ReportSection[]): { underFloor: number; hidden: number } {
  let underFloor = 0;
  let hidden = 0;
  for (const s of sections)
    for (const r of s.rows)
      for (const cell of r.cells)
        if (cell.kind === "count" && cell.value.kind === "suppressed") {
          if (cell.value.reason === "floor") underFloor += 1;
          else hidden += 1;
        }
  return { underFloor, hidden };
}

type Body = Pick<ReportDocument, "figures" | "sections"> &
  Partial<Pick<ReportDocument, "namedRecordBehindRequest" | "triageTimes">>;

/* ---- Licensing ---------------------------------------------------------------------------- */

function expiringBody(c: Ctx): Body {
  const { f, caller } = c;
  const trail = caller.world.academy("trail");
  const trailIn = c.leaves.includes(trail.leaf);
  const inReview = trailIn ? Math.min(1, f.expiringIn30Days) : 0;
  const next60 = f.expiringIn30Days + Math.round(f.licensed * 0.04);
  const next90 = next60 + Math.round(f.licensed * 0.06);
  return {
    figures: [
      figure("fig_expiring_30", number(f.expiringIn30Days)),
      figure("fig_expiring_60", number(next60)),
      figure("fig_expiring_90", number(next90)),
      figure("fig_in_review", number(inReview), "hint_renewals", {
        notStarted: f.expiringIn30Days - inReview,
      }),
    ],
    sections: [
      section(
        "sec_buckets",
        cols("col_to_date", "col_count"),
        BUCKETS.map((to, i) => ({
          id: `to_${to}`,
          cells: [{ kind: "date", date: to }, number(f.expiringBuckets[i]!)],
        })),
      ),
      section(
        "sec_by_unit",
        cols("col_unit", "col_expiring", "col_in_review", "col_not_started"),
        byOffice(
          c,
          (o, of) => {
            const review = trailIn && trail.officeId === caller.world.officeOf[o].id ? 1 : 0;
            return [
              number(of.expiringIn30Days),
              number(Math.min(review, of.expiringIn30Days)),
              number(of.expiringIn30Days - Math.min(review, of.expiringIn30Days)),
            ];
          },
          [number(f.expiringIn30Days), number(inReview), number(f.expiringIn30Days - inReview)],
        ),
      ),
      ...(trailIn && trail.licence.validTo
        ? [
            section("sec_nearest", cols("col_academy", "col_expires", "col_renewal"), [
              {
                id: "nearest",
                cells: [
                  { kind: "academy", academy: caller.world.academyRef("trail") },
                  { kind: "date", date: trail.licence.validTo },
                  word("renewal_in_review"),
                ],
              },
            ]),
          ]
        : []),
    ],
  };
}

function renewalsBody(c: Ctx): Body {
  const { f } = c;
  return {
    figures: [
      figure("fig_licensed", number(f.licensed), "hint_conditions", { count: f.withConditions }),
      figure("fig_expiring_30", number(f.expiringIn30Days)),
      figure("fig_lapsed", number(f.lapsed)),
      figure("fig_paused", number(f.pausedOrSuspended)),
    ],
    sections: [
      section(
        "sec_status",
        cols(
          "col_unit",
          "col_licensed",
          "col_conditions",
          "col_expiring",
          "col_lapsed",
          "col_paused",
        ),
        byOffice(
          c,
          (_, of) => [
            number(of.licensed),
            number(of.withConditions),
            number(of.expiringIn30Days),
            number(of.lapsed),
            number(of.pausedOrSuspended),
          ],
          [
            number(f.licensed),
            number(f.withConditions),
            number(f.expiringIn30Days),
            number(f.lapsed),
            number(f.pausedOrSuspended),
          ],
        ),
        { key: "note_status" },
      ),
    ],
  };
}

/** Applications: how long each office's waiting applicants have waited (the fixture's own). */
const WAITS: Record<OfficeSlot, { median: number; longest: number }> = {
  a: { median: 12, longest: 20 },
  b: { median: 21, longest: 41 },
  c: { median: 15, longest: 27 },
};

function applicationsBody(c: Ctx): Body {
  const { f } = c;
  const waits = c.offices.map((o) => WAITS[o]);
  const median = waits.length ? Math.round(sum(waits.map((w) => w.median)) / waits.length) : null;
  const longest = waits.length ? Math.max(...waits.map((w) => w.longest)) : null;
  const days = (n: number | null): ReportCell => (n === null ? none : { kind: "days", n });
  return {
    figures: [
      figure("fig_waiting", number(f.applicants)),
      figure("fig_median_wait", days(median)),
      figure("fig_longest_wait", days(longest)),
    ],
    sections: [
      section(
        "sec_by_unit",
        cols("col_unit", "col_waiting", "col_median_wait", "col_longest_wait"),
        byOffice(
          c,
          (o, of) => [number(of.applicants), days(WAITS[o].median), days(WAITS[o].longest)],
          [number(f.applicants), days(median), days(longest)],
        ),
        { key: "note_applications" },
      ),
    ],
  };
}

function bandsBody(c: Ctx): Body {
  const { f } = c;
  const notScored = (of: OfficeFigures) => of.academies - of.scored - of.provisional;
  return {
    figures: [
      figure("fig_scored", number(f.scored), "hint_provisional", { count: f.provisional }),
      figure("band_meets", number(f.bands.meets)),
      figure("band_improving", number(f.bands.improving)),
      figure("band_below", number(f.bands.below), "hint_gate", { count: f.belowByGate }),
    ],
    sections: [
      section(
        "sec_bands",
        cols(
          "col_unit",
          "band_meets",
          "band_improving",
          "band_below",
          "band_provisional",
          "col_not_scored",
          "col_academies",
        ),
        byOffice(
          c,
          (_, of) => [
            number(of.bands.meets),
            number(of.bands.improving),
            number(of.bands.below),
            number(of.provisional),
            number(notScored(of)),
            number(of.academies),
          ],
          [
            number(f.bands.meets),
            number(f.bands.improving),
            number(f.bands.below),
            number(f.provisional),
            number(notScored(f)),
            number(f.academies),
          ],
        ),
        { key: "note_bands", params: { byGate: f.belowByGate, below: f.bands.below } },
      ),
    ],
  };
}

/* ---- People ------------------------------------------------------------------------------- */

function credentialsBody(c: Ctx): Body {
  const { f } = c;
  const qualified = (of: OfficeFigures) => Math.round(of.staff.of * 0.95);
  const firstAid = (of: OfficeFigures) => Math.round(of.staff.of * 0.9);
  return {
    figures: [
      figure("fig_staff", number(f.staff.of)),
      figure("fig_verified_pct", percent(Math.round((f.staff.verified / f.staff.of) * 100))),
      figure("fig_expiring_soon", number(f.staff.expiringSoon)),
    ],
    sections: [
      section(
        "sec_credentials",
        cols(
          "col_unit",
          "col_staff",
          "col_verified",
          "col_qualified",
          "col_first_aid",
          "col_expiring_soon",
        ),
        byOffice(
          c,
          (_, of) => [
            number(of.staff.of),
            number(of.staff.verified),
            number(qualified(of)),
            number(firstAid(of)),
            number(of.staff.expiringSoon),
          ],
          [
            number(f.staff.of),
            number(f.staff.verified),
            number(qualified(f)),
            number(firstAid(f)),
            number(f.staff.expiringSoon),
          ],
        ),
        { key: "note_credentials" },
      ),
    ],
    namedRecordBehindRequest: true,
  };
}

/** Athletes a coach looks after, on average, in the fixture. */
const ATHLETES_PER_COACH = 21;

function coachBody(c: Ctx): Body {
  const sportCells = cellsFor(c.leaves).all;
  const rows: ReportRow[] = PARTICIPATION_SPORTS.map((sport, i) => {
    const athletes = sum(sportCells[i]!);
    const total = Math.max(1, Math.round(athletes / ATHLETES_PER_COACH));
    const [l1, l2, l3] = shareOutInts(total, [42, 38, 20]);
    return {
      id: `sport_${sport}`,
      cells: [{ kind: "sport", sport }, number(l1!), number(l2!), number(l3!), number(total)],
    };
  });
  const totals = [1, 2, 3, 4].map((i) =>
    sum(rows.map((r) => (r.cells[i] as { kind: "number"; n: number }).n)),
  );
  const coaches = totals[3]!;
  return {
    figures: [
      figure("fig_coaches", number(coaches)),
      figure("fig_level_3", number(totals[2]!)),
      figure("fig_per_100", number(Math.round((coaches / Math.max(1, c.f.athletes)) * 1000) / 10)),
    ],
    sections: [
      section(
        "sec_coaches",
        cols("col_sport", "col_level_1", "col_level_2", "col_level_3", "col_total"),
        [
          ...rows,
          {
            id: "total",
            total: true,
            cells: [word("all_sports"), ...totals.map((n) => number(n))],
          },
        ],
        { key: "note_coaches" },
      ),
    ],
    namedRecordBehindRequest: true,
  };
}

function trainingBody(c: Ctx): Body {
  const { f } = c;
  const staff = shareOutInts(f.staff.of, [22, 48, 30]);
  const trained = shareOutInts(
    f.trained,
    staff.map((s, i) => s * [0.9, 1, 1.05][i]!),
  );
  const pct = (a: number, b: number) => percent(Math.round((a / Math.max(1, b)) * 100));
  const sizes = ["size_small", "size_medium", "size_large"] as const;
  return {
    figures: [
      figure("fig_staff", number(f.staff.of)),
      figure("fig_trained", number(f.trained)),
      figure("fig_coverage", pct(f.trained, f.staff.of)),
    ],
    sections: [
      section(
        "sec_by_unit",
        cols("col_unit", "col_staff", "col_trained", "col_share"),
        byOffice(
          c,
          (_, of) => [number(of.staff.of), number(of.trained), pct(of.trained, of.staff.of)],
          [number(f.staff.of), number(f.trained), pct(f.trained, f.staff.of)],
        ),
        { key: "note_training" },
      ),
      section("sec_by_size", cols("col_size", "col_staff", "col_trained", "col_share"), [
        ...sizes.map((s, i) => ({
          id: s,
          cells: [word(s), number(staff[i]!), number(trained[i]!), pct(trained[i]!, staff[i]!)],
        })),
        {
          id: "total",
          total: true,
          cells: [
            word("all_sizes"),
            number(f.staff.of),
            number(f.trained),
            pct(f.trained, f.staff.of),
          ],
        },
      ]),
    ],
    namedRecordBehindRequest: false,
  };
}

/* ---- Safety ------------------------------------------------------------------------------- */

function safetyBody(c: Ctx): Body {
  const { f, p, whole } = c;
  const safety = (n: number, exact = whole): ReportCell => ({
    kind: "safety",
    value: p.banded(n, exact),
  });
  const total = (i: OfficeFigures["incidents"]) => i.injury + i.illness + i.behaviour + i.nearMiss;
  const kinds = ["injury", "illness", "behaviour", "near_miss"] as const;
  const kindN = [
    f.incidents.injury,
    f.incidents.illness,
    f.incidents.behaviour,
    f.incidents.nearMiss,
  ];
  const all = total(f.incidents);
  return {
    figures: [
      figure("fig_incidents", safety(all)),
      figure("fig_signed_off", rate(p.rate(f.incidents.signedOff, all))),
      figure("fig_within_ratio", rate(p.rate(f.ratio.within, f.ratio.sessions, 1))),
    ],
    sections: [
      section(
        "sec_by_kind",
        cols("col_kind", "col_count"),
        [
          ...kinds.map((k, i) => ({
            id: `kind_${k}`,
            cells: [word(`kind_${k}`), safety(kindN[i]!)],
          })),
          { id: "total", total: true, cells: [word("all_kinds"), safety(all)] },
        ],
        { key: "note_safety" },
      ),
      section(
        "sec_by_unit",
        cols("col_unit", "col_incidents", "col_signed_off", "col_within_ratio"),
        byOffice(
          c,
          (_, of) => [
            safety(total(of.incidents), true),
            rate(p.rate(of.incidents.signedOff, total(of.incidents))),
            rate(p.rate(of.ratio.within, of.ratio.sessions, 1)),
          ],
          [
            safety(all),
            rate(p.rate(f.incidents.signedOff, all)),
            rate(p.rate(f.ratio.within, f.ratio.sessions, 1)),
          ],
        ),
      ),
    ],
  };
}

function timelinessBody(c: Ctx): Body {
  const { caller, state, leaves } = c;
  const shared = triageTimesShared(state);
  const v = safeguardingView(caller, leaves, null, state);
  const sections: ReportSection[] = [
    section(
      "sec_by_unit",
      cols(
        "col_unit",
        "col_concerns_30",
        ...(shared ? ["col_on_time", "col_overdue_now"] : []),
        "col_referrals",
      ),
      v.byOffice.map((o) => ({
        id: `office_${o.officeId}`,
        cells: [
          { kind: "office", id: o.officeId } as ReportCell,
          { kind: "safety", value: o.concernsRaised30Days } as ReportCell,
          ...(shared
            ? [
                (o.triage ? rate(o.triage.rate) : none) as ReportCell,
                (o.triageOverdueNow
                  ? { kind: "safety", value: o.triageOverdueNow }
                  : none) as ReportCell,
              ]
            : []),
          { kind: "safety", value: o.referrals30Days } as ReportCell,
        ],
      })),
      { key: shared ? "note_timeliness" : "note_timeliness_not_shared" },
    ),
  ];
  if (shared && v.bySeverity.length)
    sections.push(
      section(
        "sec_by_severity",
        cols("col_severity", "col_time_allowed", "col_on_time", "col_concerns_12"),
        v.bySeverity.map((s) => ({
          id: `severity_${s.severity}`,
          cells: [
            word(`severity_${s.severity}`),
            { kind: "minutes", n: s.targetHours * 60 },
            rate(s.rate),
            { kind: "safety", value: s.of },
          ],
        })),
      ),
    );
  if (v.byAcademy)
    sections.push(
      section(
        "sec_by_academy",
        cols(
          "col_academy",
          "col_concerns_30",
          ...(shared ? ["col_on_time_12", "col_overdue_now", "col_over_by"] : []),
          "col_referrals",
        ),
        v.byAcademy.items
          .filter((a) => a.concerns30Days > 0 || (a.overdueNow ?? 0) > 0)
          .slice(0, 8)
          .map((a) => ({
            id: `academy_${a.academy.id}`,
            cells: [
              { kind: "academy", academy: a.academy } as ReportCell,
              number(a.concerns30Days),
              ...(shared
                ? [
                    (a.triage12Months ? number(a.triage12Months.onTime) : none) as ReportCell,
                    number(a.overdueNow ?? 0),
                    (a.overdue
                      ? { kind: "minutes", n: a.overdue.hoursOver * 60 }
                      : none) as ReportCell,
                  ]
                : []),
              number(a.referrals30Days),
            ],
          })),
      ),
    );
  return {
    figures: [
      figure("fig_concerns_30", { kind: "safety", value: v.kpis.concernsRaised30Days }),
      figure(
        "fig_triaged",
        v.kpis.triage ? rate(v.kpis.triage.rate) : none,
        shared ? undefined : "hint_not_shared",
      ),
      figure("fig_referrals", { kind: "safety", value: v.kpis.referrals30Days }),
    ],
    sections,
    triageTimes: shared ? "shared" : "not_shared",
  };
}

/** Alerts academies sent this month by kind, per office (the fixture's own, summing to 15). */
const ALERTS: Record<OfficeSlot, { kinds: readonly number[]; ack: number }> = {
  a: { kinds: [4, 1, 1, 0], ack: 6 },
  b: { kinds: [3, 1, 1, 0], ack: 4 },
  c: { kinds: [2, 1, 0, 1], ack: 9 },
};

function emergencyBody(c: Ctx): Body {
  const { f, p } = c;
  const safety = (n: number): ReportCell => ({ kind: "safety", value: p.banded(n, true) });
  const mine = c.offices.map((o) => ALERTS[o]);
  const kinds = [0, 1, 2, 3].map((i) => sum(mine.map((m) => m.kinds[i]!)));
  const all = sum(kinds);
  const median = mine.length ? Math.round(sum(mine.map((m) => m.ack)) / mine.length) : null;
  const minutes = (n: number | null): ReportCell => (n === null ? none : { kind: "minutes", n });
  return {
    figures: [
      figure("fig_alerts_month", safety(all)),
      figure("fig_alerts_today", safety(f.emergencyAlertsToday)),
      figure("fig_ack_time", minutes(median)),
    ],
    sections: [
      section(
        "sec_by_unit",
        cols(
          "col_unit",
          "col_weather",
          "col_venue",
          "col_evacuation",
          "col_transport",
          "col_total",
          "col_ack_time",
        ),
        byOffice(
          c,
          (o) => [
            ...ALERTS[o].kinds.map(safety),
            safety(sum(ALERTS[o].kinds)),
            minutes(ALERTS[o].ack),
          ],
          [...kinds.map(safety), safety(all), minutes(median)],
        ),
        { key: "note_emergency" },
      ),
    ],
  };
}

/* ---- Participation ------------------------------------------------------------------------ */

function sportRows(c: Ctx, matrix: readonly (readonly number[])[]) {
  const { p } = c;
  const cells = p.table(matrix);
  return PARTICIPATION_SPORTS.map((sport, i) => ({
    sport,
    cells: cells[i]!,
    total: p.count(sum(matrix[i]!)),
  }));
}

function participationBody(c: Ctx): Body {
  const { f, p } = c;
  const { all } = cellsFor(c.leaves);
  const rows = sportRows(c, all);
  const colTotals = AGE_BANDS.map((_, j) => p.count(sum(all.map((r) => r[j]!))));
  const girls = f.girls;
  const boys = f.athletes - f.girls;
  return {
    figures: [
      figure("fig_athletes", count(p.count(f.athletes))),
      figure("fig_girls", count(p.count(girls))),
      figure("fig_boys", count(p.count(boys))),
    ],
    sections: [
      section(
        "sec_sport_age",
        cols("col_sport", "age_u8", "age_8_11", "age_12_15", "age_16_17", "col_total"),
        [
          ...rows.map((r) => ({
            id: `sport_${r.sport}`,
            cells: [
              { kind: "sport", sport: r.sport } as ReportCell,
              ...r.cells.map(count),
              count(r.total),
            ],
          })),
          {
            id: "total",
            total: true,
            cells: [word("all_sports"), ...colTotals.map(count), count(p.count(f.athletes))],
          },
        ],
        { key: "note_participation" },
      ),
      section(
        "sec_by_unit",
        cols("col_unit", "col_athletes", "col_girls", "col_boys", "col_girls_share"),
        byOffice(
          c,
          (_, of) => [
            count(p.count(of.athletes)),
            count(p.count(of.girls)),
            count(p.count(of.athletes - of.girls)),
            rate(p.rate(of.girls, of.athletes)),
          ],
          [
            count(p.count(f.athletes)),
            count(p.count(girls)),
            count(p.count(boys)),
            rate(p.rate(girls, f.athletes)),
          ],
        ),
        { key: "note_one_athlete_once" },
      ),
    ],
  };
}

/** Of the cohort that joined a year ago, the share still training by age band and by sport. */
const STILL_BY_AGE: readonly number[] = [0.74, 0.72, 0.64, 0.57];
const STILL_BY_SPORT: Partial<Record<SportKey, number>> = {
  football: 0.68,
  swimming: 0.74,
  karate: 0.66,
  tennis: 0.7,
  gymnastics: 0.75,
  basketball: 0.62,
};

function retentionBody(c: Ctx): Body {
  const { f, p } = c;
  const joinedOf = (leaves: readonly LeafSlot[]) => sum(leaves.map((l) => RETENTION[l].joined));
  // `after12` is a percentage of the cohort in the board's table: the part is worked out here.
  const still = (leaves: readonly LeafSlot[]) =>
    Math.round(sum(leaves.map((l) => (RETENTION[l].joined * RETENTION[l].after12) / 100)));
  const joined = joinedOf(c.leaves);
  const stillAll = still(c.leaves);
  const byAge = shareOutInts(
    joined,
    AGE_BANDS.map((b) => f.ages[b]),
  );
  const sportKeys = Object.keys(STILL_BY_SPORT) as SportKey[];
  const sportWeights = sportKeys.map((s) => f.sports[s as keyof typeof f.sports] ?? 0);
  const bySport = shareOutInts(joined, [...sportWeights, f.sports.rest]);
  return {
    figures: [
      figure("fig_cohort", count(p.count(joined)), "hint_cohort"),
      figure("fig_still", rate(p.rate(stillAll, joined))),
    ],
    sections: [
      section(
        "sec_by_unit",
        cols("col_unit", "col_joined", "col_still", "col_share"),
        byOffice(
          c,
          (o) => {
            const l = leavesOf(o);
            return [
              count(p.count(joinedOf(l))),
              count(p.count(still(l))),
              rate(p.rate(still(l), joinedOf(l))),
            ];
          },
          [count(p.count(joined)), count(p.count(stillAll)), rate(p.rate(stillAll, joined))],
        ),
        { key: "note_retention" },
      ),
      section(
        "sec_by_age",
        cols("col_age", "col_joined", "col_still", "col_share"),
        AGE_BANDS.map((band, i) => {
          const part = Math.round(byAge[i]! * STILL_BY_AGE[i]!);
          return {
            id: `age_${band}`,
            cells: [
              { kind: "age", band } as ReportCell,
              count(p.count(byAge[i]!)),
              count(p.count(part)),
              rate(p.rate(part, byAge[i]!)),
            ],
          };
        }),
      ),
      section("sec_by_sport", cols("col_sport", "col_joined", "col_still", "col_share"), [
        ...sportKeys.map((sport, i) => {
          const part = Math.round(bySport[i]! * STILL_BY_SPORT[sport]!);
          return {
            id: `sport_${sport}`,
            cells: [
              { kind: "sport", sport } as ReportCell,
              count(p.count(bySport[i]!)),
              count(p.count(part)),
              rate(p.rate(part, bySport[i]!)),
            ],
          };
        }),
        (() => {
          const n = bySport[sportKeys.length]!;
          const part = Math.round(n * 0.67);
          return {
            id: "sport_rest",
            cells: [
              { kind: "sport", sport: GENERIC_SPORT } as ReportCell,
              count(p.count(n)),
              count(p.count(part)),
              rate(p.rate(part, n)),
            ],
          };
        })(),
      ]),
    ],
  };
}

function pathwayBody(c: Ctx): Body {
  const view = pathway(c.caller);
  const stageWord = (stage: string) => word(`stage_${stage}`);
  return {
    figures: [
      figure("fig_swimmers", count(view.kpis.swimmers)),
      figure("fig_squads", number(view.squads.length)),
      figure("fig_nominated", number(view.kpis.nominated.n)),
    ],
    sections: [
      section(
        "sec_stages",
        cols("col_stage", "col_athletes", "col_moves_on"),
        view.stages.map((s) => ({
          id: `stage_${s.stage}`,
          cells: [stageWord(s.stage), count(s.swimmers), s.next ? rate(s.next) : none],
        })),
        { key: "note_pathway" },
      ),
      section(
        "sec_squads",
        cols("col_stage", "age_u8", "age_8_11", "age_12_15", "col_total"),
        view.squads.map((s) => ({
          id: `squad_${s.stage}`,
          cells: [stageWord(s.stage), ...s.cells.map(count), count(s.total)],
        })),
        {
          key: "note_squads",
          params: {
            underFloor: view.squadSuppression.underFloor,
            hidden: view.squadSuppression.secondary,
          },
        },
      ),
    ],
  };
}

/** Girls in the four smallest sports, by age band (the board's own table for the jurisdiction). */
const SMALL: readonly { sport: SportKey; girls: readonly number[] }[] = (
  [
    ["athletics", 301, [52, 109, 36]],
    ["volleyball", 275, [31, 98, 34]],
    ["padel", 160, [22, 58, 19]],
    ["handball", 68, [9, 31, 4]],
  ] as const
).map(([sport, total, [u8, from8, from16]]) => ({
  sport,
  girls: [u8, from8, total - u8 - from8 - from16, from16],
}));

function girlsBody(c: Ctx): Body {
  const { f, p, caller } = c;
  const { all, girls } = cellsFor(c.leaves);
  const sports = PARTICIPATION_SPORTS.map((sport, i) => ({
    sport,
    athletes: sum(all[i]!),
    girls: sum(girls[i]!),
  }));
  const athletes = p.line(sports.map((s) => s.athletes));
  const girlCounts = p.line(sports.map((s) => s.girls));
  const smallRows = caller.official.all
    ? SMALL
    : (["athletics", "volleyball", "padel", "handball"] as const).map((sport) => ({
        sport: sport as SportKey,
        girls: girls[PARTICIPATION_SPORTS.indexOf(sport)]!,
      }));
  const small = p.table(smallRows.map((r) => r.girls));
  return {
    figures: [
      figure("fig_girls", count(p.count(f.girls))),
      figure("fig_girls_share", rate(p.rate(f.girls, f.athletes))),
      figure("fig_athletes", count(p.count(f.athletes))),
    ],
    sections: [
      section(
        "sec_girls_by_sport",
        cols("col_sport", "col_athletes", "col_girls", "col_girls_share"),
        [
          ...sports.map((s, i) => ({
            id: `sport_${s.sport}`,
            cells: [
              { kind: "sport", sport: s.sport } as ReportCell,
              count(athletes[i]!),
              count(girlCounts[i]!),
              rate(
                girlCounts[i]!.kind === "value" ? p.rate(s.girls, s.athletes) : { kind: "tooFew" },
              ),
            ],
          })),
          {
            id: "total",
            total: true,
            cells: [
              word("all_sports"),
              count(p.count(f.athletes)),
              count(p.count(f.girls)),
              rate(p.rate(f.girls, f.athletes)),
            ],
          },
        ],
        { key: "note_one_athlete_once" },
      ),
      section(
        "sec_girls_small",
        cols("col_sport", "age_u8", "age_8_11", "age_12_15", "age_16_17", "col_total"),
        smallRows.map((r, i) => ({
          id: `small_${r.sport}`,
          cells: [
            { kind: "sport", sport: r.sport } as ReportCell,
            ...small[i]!.map(count),
            count(p.count(sum(r.girls))),
          ],
        })),
        { key: "note_girls_small" },
      ),
    ],
  };
}

/* ---- Inspections and cases ---------------------------------------------------------------- */

function findingsBody(c: Ctx): Body {
  const { f, state } = c;
  const visits = inspectionFigures(state, c.leaves);
  const row = (of: OfficeFigures, v: { thisMonth: number; done: number; unannounced: number }) => [
    number(v.thisMonth),
    number(v.done),
    number(v.unannounced),
    number(of.findings.critical),
    number(of.findings.major),
    number(of.findings.minor),
    number(of.correctiveOverdue),
  ];
  return {
    figures: [
      figure("fig_visits", number(visits.thisMonth), "hint_visits", {
        done: visits.done,
        unannounced: visits.unannounced,
      }),
      figure(
        "fig_open_findings",
        number(f.findings.critical + f.findings.major + f.findings.minor),
        "hint_findings",
        { critical: f.findings.critical, major: f.findings.major, minor: f.findings.minor },
      ),
      figure("fig_overdue", number(f.correctiveOverdue)),
    ],
    sections: [
      section(
        "sec_by_unit",
        cols(
          "col_unit",
          "col_visits",
          "col_done",
          "col_unannounced",
          "col_critical",
          "col_major",
          "col_minor",
          "col_overdue",
        ),
        byOffice(c, (o, of) => row(of, inspectionFigures(state, leavesOf(o))), row(f, visits)),
        { key: "note_findings" },
      ),
    ],
  };
}

function casesBody(c: Ctx): Body {
  const { state } = c;
  const all = caseFigures(state, c.leaves);
  const row = (x: ReturnType<typeof caseFigures>) => [
    number(x.notice),
    number(x.warning),
    number(x.fineReference),
    number(x.measure),
    number(x.appeals),
    number(x.closedThisYear),
  ];
  return {
    figures: [
      figure("fig_open_cases", number(all.open)),
      figure("fig_measures", number(all.measure)),
      figure("fig_appeals", number(all.appeals)),
    ],
    sections: [
      section(
        "sec_by_unit",
        cols(
          "col_unit",
          "col_notice",
          "col_warning",
          "col_fine_reference",
          "col_measure",
          "col_appeals",
          "col_closed_year",
        ),
        byOffice(c, (o) => row(caseFigures(state, leavesOf(o))), row(all)),
        { key: "note_cases" },
      ),
    ],
  };
}

const BODIES: Record<string, (c: Ctx) => Body> = {
  licences_expiring: expiringBody,
  licences_renewals: renewalsBody,
  applications: applicationsBody,
  bands_by_office: bandsBody,
  staff_credentials: credentialsBody,
  coach_register: coachBody,
  training_coverage: trainingBody,
  safety_numbers: safetyBody,
  safeguarding_timeliness: timelinessBody,
  emergency_alerts: emergencyBody,
  participation_sport_age: participationBody,
  retention_12_months: retentionBody,
  pathway_counts: pathwayBody,
  girls_in_sport: girlsBody,
  inspections_findings: findingsBody,
  cases_enforcement: casesBody,
};

/** The ids of the reports that have a body in this module (the minister's has its own call). */
export const REPORT_BODY_IDS = Object.keys(BODIES);

export interface ReportEnvelope {
  group: ReportDocument["group"];
  childrenFigures: boolean;
  formats: ReportDocument["formats"];
}

/** One report as a document for the caller, or `null` when this module has no body for it. */
export function reportDocument(
  caller: Caller,
  state: FixtureState,
  reportId: string,
  envelope: ReportEnvelope,
  /** The smallest areas the report is narrowed to (inside the caller's reach); absent: everything in reach. */
  scoped?: readonly LeafSlot[],
): ReportDocument | null {
  const body = BODIES[reportId];
  if (!body) return null;
  const c = context(caller, state, scoped);
  const { figures, sections, namedRecordBehindRequest = false, triageTimes = null } = body(c);
  const { world, official } = caller;
  return {
    reportId,
    titleKey: reportId,
    descriptionKey: reportId,
    group: envelope.group,
    period: PERIOD,
    issuedOn: world.workedOutAt.slice(0, 10),
    workedOutAt: world.workedOutAt,
    childrenFigures: envelope.childrenFigures,
    suppression: envelope.childrenFigures ? suppressionOf(sections) : null,
    figures,
    sections,
    namedRecordBehindRequest,
    triageTimes,
    formats: envelope.formats,
    canExport: official.can.exportReports,
    canSchedule: official.can.exportReports,
    preparedBy: world.officialRef(official.key),
    footer: {
      aggregatedOnly: true,
      noChildNamed: true,
      floor: Math.max(6, world.profile.minCount),
      sampleData: true,
    },
  };
}
