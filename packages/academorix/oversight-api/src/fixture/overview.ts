import type {
  AlertSummary,
  InspectionToday,
  OverviewApi,
  OverviewPeriod,
  OverviewView,
  WallView,
} from "../contracts/overview";
import {
  LEAF_OFFICE,
  LEAVES,
  OFFICES,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import {
  figuresOf,
  INCIDENT_PERIOD_FACTOR,
  LATE_BY_LEAF,
  LEAF_CLUSTERS,
  MEDIAN_TREND,
  MORE_SPORTS,
  officeFigures,
  TOP_SPORTS,
} from "./figures";
import { privacyFor } from "./privacy";
import type { Caller, FixtureRuntime } from "./runtime";
import type { World } from "./world";

/*
 * OVERVIEW domain on sample data. Every figure is cut to the caller's reach and to the view
 * filter before it is suppressed, as the real aggregates store would do.
 */

interface AlertSeed {
  id: string;
  level: AlertSummary["level"];
  signal: AlertSummary["signal"];
  academy: AcademyKey | null;
  /** The area the alert belongs to when it names no academy. */
  leaf?: LeafSlot;
  params: (world: World) => AlertSummary["params"];
  since: string;
  pinned?: boolean;
  /** Only the safeguarding role learns which academy. */
  safeguarding?: boolean;
}

/** The alerts the wall and the feeds lead with (the alerts domain holds all 23). */
export const TOP_ALERTS: readonly AlertSeed[] = [
  {
    id: "alr_safeguarding_triage",
    level: "serious",
    signal: "safeguarding_alert",
    academy: "falcons",
    params: () => ({ count: 1 }),
    since: "2026-11-14T16:12:00",
    pinned: true,
    safeguarding: true,
  },
  {
    id: "alr_appeal_due",
    level: "serious",
    signal: "appeal_decision_due",
    academy: "karate",
    params: () => ({ date: "2026-12-06" }),
    since: "2026-11-06T10:20:00",
  },
  {
    id: "alr_licence_expiring",
    level: "warning",
    signal: "licence_expiring",
    academy: "trail",
    params: () => ({ days: 12, date: "2026-11-26" }),
    since: "2026-10-27T02:00:00",
  },
  {
    id: "alr_report_late",
    level: "warning",
    signal: "report_late",
    academy: "volleyball",
    params: () => ({ days: 9, from: "2026-09-30" }),
    since: "2026-11-05T02:00:00",
  },
  {
    id: "alr_weather",
    level: "info",
    signal: "weather_alert",
    academy: null,
    leaf: "a1",
    params: (world) => ({ count: 2, areaId: world.areaOf.a1.id }),
    since: "2026-11-14T14:05:00",
  },
];

export const INSPECTIONS_TODAY: readonly {
  id: string;
  time: string;
  academy: AcademyKey;
  kind: InspectionToday["kind"];
  inspector: OfficialKey;
  status: InspectionToday["status"];
  findings?: InspectionToday["findings"];
}[] = [
  {
    id: "ins_today_1",
    time: "09:30",
    academy: "gymnastics",
    kind: "planned",
    inspector: "inspector_b",
    status: "done",
    findings: { minor: 2 },
  },
  {
    id: "ins_today_2",
    time: "11:00",
    academy: "trail",
    kind: "renewal",
    inspector: "inspector_b",
    status: "done",
    findings: {},
  },
  {
    id: "ins_today_3",
    time: "15:30",
    academy: "ace_tennis",
    kind: "follow_up",
    inspector: "inspector_b",
    status: "on_site",
  },
  {
    id: "ins_today_4",
    time: "17:30",
    academy: "falcons",
    kind: "unannounced",
    inspector: "inspector_c",
    status: "next",
  },
];

/** Where today's two weather alerts were sent from (academy branches, never a person). */
const EMERGENCIES: readonly { id: string; academy: AcademyKey; branch: number }[] = [
  { id: "emg_1", academy: "football_portal", branch: 0 },
  { id: "emg_2", academy: "karate", branch: 0 },
];

function alertsFor({ world, official }: Caller, leaves: readonly LeafSlot[]): AlertSummary[] {
  return TOP_ALERTS.filter((a) =>
    leaves.includes(a.academy ? world.academy(a.academy).leaf : a.leaf!),
  ).map((a) => {
    const restricted = Boolean(a.safeguarding) && !official.can.viewSafeguardingByAcademy;
    return {
      id: a.id,
      level: a.level,
      signal: a.signal,
      academy: a.academy && !restricted ? world.academyRef(a.academy) : null,
      params: a.params(world),
      since: world.at(a.since),
      restricted,
      canOpen: !restricted && official.can.sections.includes("alerts"),
      pinned: Boolean(a.pinned),
    };
  });
}

/** Academies in view whose report did not arrive last night, and the one the feed may name. */
function lateIn(world: World, leaves: readonly LeafSlot[]): WallView["late"] {
  const count = leaves.reduce((n, l) => n + (LATE_BY_LEAF[l] ?? 0), 0);
  const named = world.academies.find((a) => a.figuresFrom && leaves.includes(a.leaf));
  return { count, first: named ? world.academyRef(named.key) : null };
}

/** Whether a view is as wide as an office or wider: every office it touches is in it whole. */
export function wholeOffices(leaves: readonly LeafSlot[]): boolean {
  return OFFICES.every((o) => {
    const own = LEAVES.filter((l) => LEAF_OFFICE[l] === o);
    const mine = own.filter((l) => leaves.includes(l));
    return mine.length === 0 || mine.length === own.length;
  });
}

function wall(caller: Caller, leaves: readonly LeafSlot[]): WallView {
  const { world } = caller;
  const f = figuresOf(leaves);
  const p = privacyFor(world.profile);
  // Safety counts are exact from the office level up, banded below it.
  const safety = (n: number) => p.banded(n, wholeOffices(leaves));
  const offices = OFFICES.filter((o) =>
    LEAVES.some((l) => LEAF_OFFICE[l] === o && leaves.includes(l)),
  );
  const late = lateIn(world, leaves);
  return {
    asOf: { at: world.liveTick, lateAcademies: late.count },
    workedOutAt: world.workedOutAt,
    connection: "live",
    live: {
      reportingAcademies: f.live.reportingAcademies,
      sessionsNow: f.live.sessionsNow,
      athletesNow: p.count(f.live.athletesNow),
    },
    licensed: {
      licensed: f.licensed,
      of: f.academies,
      lapsed: f.lapsed,
      pausedOrSuspended: f.pausedOrSuspended,
      expiringIn30Days: f.expiringIn30Days,
    },
    staffVerified: {
      verified: f.staff.verified,
      of: f.staff.of,
      pct: Math.round((f.staff.verified / f.staff.of) * 100),
    },
    sessionsWithinRatio: p.rate(f.ratio.within, f.ratio.sessions, 1),
    regions: leaves.map((l) => ({
      areaId: world.areaOf[l].id,
      centre: world.areaOf[l].centre,
      academies: LEAF_CLUSTERS[l].academies,
      bands: LEAF_CLUSTERS[l].bands,
    })),
    offices: offices.map((o) => {
      const own = leaves.filter((l) => LEAF_OFFICE[l] === o);
      const total = own.reduce((n, l) => n + LEAF_CLUSTERS[l].academies, 0);
      // The centre sits among the office's areas, pulled towards where its academies are.
      const centre = [0, 1].map(
        (i) =>
          own.reduce((n, l) => n + world.areaOf[l].centre[i]! * LEAF_CLUSTERS[l].academies, 0) /
          total,
      ) as [number, number];
      const sum = (band: keyof (typeof LEAF_CLUSTERS)["a1"]["bands"]) =>
        own.reduce((n, l) => n + LEAF_CLUSTERS[l].bands[band], 0);
      return {
        officeId: world.officeOf[o].id,
        centre,
        academies: total,
        bands: {
          meets: sum("meets"),
          improving: sum("improving"),
          below: sum("below"),
          provisional: sum("provisional"),
        },
      };
    }),
    emergencies: EMERGENCIES.filter((e) => leaves.includes(world.academy(e.academy).leaf)).map(
      (e) => ({
        id: e.id,
        kind: "weather" as const,
        place: world.academy(e.academy).branches[e.branch]!.at,
      }),
    ),
    alerts: {
      open: f.alerts.serious + f.alerts.warning + f.alerts.info,
      serious: f.alerts.serious,
      warning: f.alerts.warning,
      info: f.alerts.info,
      top: alertsFor(caller, leaves),
    },
    inspectionsToday: INSPECTIONS_TODAY.filter((i) =>
      leaves.includes(world.academy(i.academy).leaf),
    ).map((i) => ({
      id: i.id,
      time: i.time,
      academy: world.academyRef(i.academy),
      kind: i.kind,
      inspector: world.officialRef(i.inspector),
      status: i.status,
      findings: i.findings,
      place: world.academy(i.academy).branches[0]!.at,
    })),
    bands: {
      meets: f.bands.meets,
      improving: f.bands.improving,
      below: f.bands.below,
      provisional: f.provisional,
      scored: f.scored,
      median: f.median,
    },
    findings: {
      open: f.findings.critical + f.findings.major + f.findings.minor,
      critical: f.findings.critical,
      major: f.findings.major,
      minor: f.findings.minor,
    },
    cases: {
      open: f.cases.notice + f.cases.warning + f.cases.fineReference + f.cases.measure,
      appeals: f.cases.appeals,
    },
    safeguarding: {
      concernsRaised30Days: safety(f.concerns30Days),
      triagedOnTime: p.rate(f.triage.onTime, f.triage.of),
    },
    late,
  };
}

const PERIODS: Record<OverviewPeriod, { from: string; to: string; months: number }> = {
  "30d": { from: "2026-10-14", to: "2026-11-13", months: 2 },
  term: { from: "2026-09-01", to: "2026-11-13", months: 3 },
  year: { from: "2025-11-14", to: "2026-11-13", months: 12 },
};

const EXPIRY_DATES = ["2026-11-21", "2026-11-28", "2026-12-05", "2026-12-14"] as const;

function overview(
  caller: Caller,
  leaves: readonly LeafSlot[],
  period: OverviewPeriod,
  scope: string | null,
): OverviewView {
  const { world, official } = caller;
  const f = figuresOf(leaves);
  const p = privacyFor(world.profile);
  const k = INCIDENT_PERIOD_FACTOR[period];
  const incidents = {
    injury: Math.round(f.incidents.injury * k),
    illness: Math.round(f.incidents.illness * k),
    behaviour: Math.round(f.incidents.behaviour * k),
    nearMiss: Math.round(f.incidents.nearMiss * k),
  };
  const incidentTotal =
    incidents.injury + incidents.illness + incidents.behaviour + incidents.nearMiss;
  const whole = leaves.length === LEAVES.length;
  // Safety counts are exact from the office level up, banded below it.
  const safety = (n: number) => p.banded(n, wholeOffices(leaves));
  const offices = OFFICES.filter((o) =>
    LEAVES.filter((l) => LEAF_OFFICE[l] === o).every((l) => leaves.includes(l)),
  );
  const trail = world.academy("trail");
  const sportRows = [
    ...TOP_SPORTS.map((sport) => ({
      sport,
      n: f.sports[sport as keyof typeof f.sports],
    })),
    { sport: null, n: f.sports.rest },
  ];
  const sportCounts = p.line(sportRows.map((r) => r.n));
  const ageKeys = ["u8", "8_11", "12_15", "16_17"] as const;
  const ageCounts = p.line(ageKeys.map((a) => f.ages[a]));
  const [girls, boys] = p.line([f.girls, f.athletes - f.girls]) as [
    OverviewView["byGender"]["girls"],
    OverviewView["byGender"]["boys"],
  ];
  const swimming = sportCounts[TOP_SPORTS.indexOf("swimming")]!;
  const worstOffice = offices
    .map((o) => ({ o, n: officeFigures(o).correctiveOverdue }))
    .sort((x, y) => y.n - x.n)[0];

  return {
    period: { key: period, from: PERIODS[period].from, to: PERIODS[period].to },
    scope,
    asOf: { at: world.workedOutAt, lateAcademies: lateIn(world, leaves).count },
    kpis: {
      academies: { total: f.academies, licensed: f.licensed, applicants: f.applicants },
      licensed: { licensed: f.licensed, expiringIn30Days: f.expiringIn30Days },
      athletes: {
        total: p.count(f.athletes),
        girlsShare: p.share(girls, f.athletes),
        boysShare: p.share(boys, f.athletes),
      },
      staffVerified: {
        verified: f.staff.verified,
        of: f.staff.of,
        pct: Math.round((f.staff.verified / f.staff.of) * 100),
        expiringSoon: f.staff.expiringSoon,
      },
      medianScore: { median: f.median, scored: f.scored, provisional: f.provisional },
    },
    brief:
      official.can.useAssistant && whole
        ? {
            from: world.workedOutAt,
            items: [
              {
                id: "brief_licences",
                kind: "licences_expiring",
                params: {
                  count: f.expiringIn30Days,
                  date: "2026-12-14",
                  inReview: 1,
                  notStarted: f.expiringIn30Days - 1,
                  academyId: trail.id,
                },
                target: "/academies?status=expiring",
              },
              {
                id: "brief_corrective",
                kind: "corrective_overdue_office",
                params: {
                  officeId: world.officeOf[worstOffice!.o].id,
                  count: worstOffice!.n,
                  total: f.correctiveOverdue,
                },
                target: `/inspections?view=corrective&scope=${world.officeOf[worstOffice!.o].id}`,
              },
              // A count of children is said only when it may be shown.
              ...(swimming.kind === "value"
                ? [
                    {
                      id: "brief_growth",
                      kind: "sport_growth" as const,
                      params: { sport: "swimming", pct: 6, athletes: swimming.n, academies: 38 },
                      target: "/academies?sport=swimming",
                    },
                  ]
                : []),
            ],
          }
        : null,
    bands: {
      meets: f.bands.meets,
      improving: f.bands.improving,
      below: f.bands.below,
      provisional: f.provisional,
      scored: f.scored,
      movedThisMonth: { total: f.moved.up + f.moved.down, up: f.moved.up, down: f.moved.down },
      belowByGate: f.belowByGate,
    },
    expiring: {
      total: f.expiringIn30Days,
      featured: leaves.includes(trail.leaf)
        ? {
            academy: world.academyRef("trail"),
            areaId: trail.areaId,
            sport: trail.sports[0]!,
            licenceNumber: trail.licence.number,
            reportsThrough: trail.reportsThrough,
            expires: trail.licence.validTo!,
            renewal: "in_review",
          }
        : null,
      buckets: EXPIRY_DATES.map((to, i) => ({ to, count: f.expiringBuckets[i]! })),
    },
    scoresByOffice: offices.map((o) => {
      const of = officeFigures(o);
      return {
        officeId: world.officeOf[o].id,
        academies: of.academies,
        scored: of.scored,
        median: of.median,
        histogram: of.histogram,
      };
    }),
    bySport: sportRows.map((r, i) => ({
      sport: r.sport,
      ...(r.sport === null ? { moreSports: MORE_SPORTS } : {}),
      athletes: sportCounts[i]!,
      share: p.share(sportCounts[i]!, f.athletes),
      ...(r.sport === "swimming" ? { growthPct: 6 } : {}),
    })),
    byAge: ageKeys.map((band, i) => ({
      band,
      athletes: ageCounts[i]!,
      share: p.share(ageCounts[i]!, f.athletes),
    })),
    byGender: {
      girls,
      boys,
      girlsShare: p.share(girls, f.athletes),
      boysShare: p.share(boys, f.athletes),
    },
    safety: {
      incidents: {
        total: safety(incidentTotal),
        injury: safety(incidents.injury),
        illness: safety(incidents.illness),
        behaviour: safety(incidents.behaviour),
        nearMiss: safety(incidents.nearMiss),
      },
      signedOffInTime: p.rate(Math.round(f.incidents.signedOff * k), incidentTotal),
      sessionsWithinRatio: p.rate(f.ratio.within, f.ratio.sessions, 1),
      reportingAcademies: f.live.reportingAcademies,
      concernsRaised30Days: safety(f.concerns30Days),
      triagedOnTime: p.rate(f.triage.onTime, f.triage.of),
      referrals: { made: safety(f.referrals), allWithinTime: true },
      emergencyAlertsToday: safety(f.emergencyAlertsToday),
      academiesWithLead: { withLead: f.withLead, of: f.academies },
    },
    inspections: {
      thisMonth: f.inspections.thisMonth,
      done: f.inspections.done,
      today: f.inspections.today,
      unannounced: f.inspections.unannounced,
      openFindings: {
        total: f.findings.critical + f.findings.major + f.findings.minor,
        academies: f.findings.academies,
        critical: f.findings.critical,
        major: f.findings.major,
        minor: f.findings.minor,
      },
      correctiveOverdue: {
        total: f.correctiveOverdue,
        byOffice: offices
          .map((o) => ({
            officeId: world.officeOf[o].id,
            count: officeFigures(o).correctiveOverdue,
          }))
          .sort((x, y) => y.count - x.count),
      },
    },
    cases: {
      open: f.cases.notice + f.cases.warning + f.cases.fineReference + f.cases.measure,
      notice: f.cases.notice,
      warning: f.cases.warning,
      fineReference: f.cases.fineReference,
      measure: f.cases.measure,
      appeals: f.cases.appeals,
    },
    trend: MEDIAN_TREND.slice(-PERIODS[period].months).map((t) => ({
      ...t,
      // The trend is the jurisdiction's; a narrower view moves with it around its own median.
      median: t.median + (f.median - MEDIAN_TREND[MEDIAN_TREND.length - 1]!.median),
    })),
  };
}

export function overviewFixture(rt: FixtureRuntime): OverviewApi {
  return {
    getWall: (query = {}) =>
      rt.read("getWall", () => {
        const caller = rt.caller("wall");
        return wall(caller, rt.leavesFor(caller, query.scope));
      }),
    getOverview: (query = {}) =>
      rt.read("getOverview", () => {
        const caller = rt.caller("overview");
        const leaves = rt.leavesFor(caller, query.scope);
        return overview(caller, leaves, query.period ?? "30d", query.scope ?? null);
      }),
  };
}
