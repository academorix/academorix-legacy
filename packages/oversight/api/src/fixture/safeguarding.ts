import type {
  AcademyWithoutLead,
  SafeguardingAcademyRow,
  SafeguardingApi,
  SafeguardingFigures,
  SafeguardingLeadState,
  SafeguardingView,
  SafetyRate,
  TriageSeverity,
} from "../contracts/safeguarding";
import { ApiError } from "../core/errors";
import {
  LEAF_OFFICE,
  LEAVES,
  LOCAL_TODAY,
  OFFICES,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import { safetyCallsIn, safetyCallsOf } from "./calls-data";
import { figuresOf, officeFigures, type OfficeFigures } from "./figures";
import { wholeOffices } from "./overview";
import { decodeCursor, encodeCursor } from "./paging";
import { privacyFor, type Privacy } from "./privacy";
import { academyInReach, addDays } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import { triageTimesShared } from "./shows";
import type { World } from "./world";

/*
 * SAFEGUARDING domain on sample data: counts and times only. The fixture holds no case, no
 * category and no name, because none ever reaches the authority. Figures by academy go to the
 * role with `viewSafeguardingByAcademy` and to nobody else.
 */

const PERIOD = { from: "2026-10-14", to: "2026-11-13" } as const;
/** Days an academy has to name a lead once asked. */
const DUE_IN_DAYS = 14;

interface AcademySafeguarding {
  concerns30Days: number;
  triage: readonly [onTime: number, of: number];
  overdue?: { severity: TriageSeverity; raisedAt: string; dueAt: string; hoursOver: number };
  referrals30Days: number;
  lead: SafeguardingLeadState;
  trainingPct: number | null;
}

/** The named academies. The first six rows are the board's; the others are the fixture's own. */
export const ACADEMY_SAFEGUARDING: Record<AcademyKey, AcademySafeguarding> = {
  falcons: {
    concerns30Days: 2,
    triage: [4, 5],
    overdue: {
      severity: "high",
      raisedAt: "2026-11-14T12:40:00",
      dueAt: "2026-11-14T13:40:00",
      hoursOver: 3,
    },
    referrals30Days: 0,
    lead: "lead_only",
    trainingPct: 79,
  },
  elite: {
    concerns30Days: 3,
    triage: [6, 6],
    referrals30Days: 1,
    lead: "lead_and_deputy",
    trainingPct: 93,
  },
  gymnastics: {
    concerns30Days: 2,
    triage: [9, 9],
    referrals30Days: 0,
    lead: "lead_and_deputy",
    trainingPct: 90,
  },
  karate: {
    concerns30Days: 1,
    triage: [2, 2],
    referrals30Days: 0,
    lead: "lead_and_deputy",
    trainingPct: 71,
  },
  padel: {
    concerns30Days: 1,
    triage: [1, 1],
    referrals30Days: 0,
    lead: "lead_and_deputy",
    trainingPct: 100,
  },
  ace_tennis: {
    concerns30Days: 0,
    triage: [3, 3],
    referrals30Days: 0,
    lead: "lead_and_deputy",
    trainingPct: 86,
  },
  football_portal: {
    concerns30Days: 1,
    triage: [4, 4],
    referrals30Days: 0,
    lead: "lead_only",
    trainingPct: 82,
  },
  dunes: {
    concerns30Days: 0,
    triage: [1, 1],
    referrals30Days: 0,
    lead: "lead_and_deputy",
    trainingPct: 100,
  },
  volleyball: {
    concerns30Days: 0,
    triage: [2, 2],
    referrals30Days: 0,
    lead: "lead_only",
    trainingPct: 75,
  },
  trail: {
    concerns30Days: 0,
    triage: [0, 0],
    referrals30Days: 0,
    lead: "lead_only",
    trainingPct: 67,
  },
  swim_new: {
    concerns30Days: 0,
    triage: [0, 0],
    referrals30Days: 0,
    lead: "none",
    trainingPct: 75,
  },
  handball: {
    concerns30Days: 0,
    triage: [0, 0],
    referrals30Days: 0,
    lead: "none",
    trainingPct: null,
  },
};

/** Whether an academy names a safeguarding lead (a public fact: the register shows it). */
/** What the demo kept of "Contact the academy's lead" for one overdue triage. */
const contactOf = (world: World, state: FixtureState, triageId: string) => {
  const c = state.leadContacts[triageId];
  return c ? { at: c.at, by: world.officialRef(c.by) } : undefined;
};

export const hasNamedLead = (academy: AcademyKey) => ACADEMY_SAFEGUARDING[academy].lead !== "none";

/** Academies without a lead that the sample world does not name, per office. */
const UNNAMED_WITHOUT_LEAD: Record<
  (typeof OFFICES)[number],
  { applicants: number; provisional: number }
> = {
  a: { applicants: 1, provisional: 1 },
  b: { applicants: 0, provisional: 0 },
  c: { applicants: 2, provisional: 1 },
};

/** Triage over 12 months by the severity set at triage (212 concerns, 199 in time). */
const BY_SEVERITY: readonly {
  severity: TriageSeverity;
  targetHours: number;
  onTime: number;
  of: number;
}[] = [
  { severity: "immediate", targetHours: 1, onTime: 9, of: 9 },
  { severity: "high", targetHours: 24, onTime: 38, of: 41 },
  { severity: "medium", targetHours: 72, onTime: 92, of: 98 },
  { severity: "low", targetHours: 168, onTime: 60, of: 64 },
];

/** A safety rate: shown from the level of an office up, `tooFew` below it or on nothing. */
const safetyRate = (part: number, base: number, whole: boolean): SafetyRate =>
  whole && base > 0
    ? { kind: "value", pct: Math.round((part / base) * 100), base }
    : { kind: "tooFew" };

function figures(
  f: OfficeFigures,
  p: Privacy,
  whole: boolean,
  shared: boolean,
): SafeguardingFigures {
  const safety = (n: number) => p.banded(n, whole);
  return {
    concernsRaised30Days: safety(f.concerns30Days),
    triage: shared
      ? {
          rate: safetyRate(f.triage.onTime, f.triage.of, whole),
          onTime: safety(f.triage.onTime),
          of: safety(f.triage.of),
        }
      : null,
    triageOverdueNow: shared ? safety(f.triageOverdueNow) : null,
    referrals30Days: safety(f.referrals),
    namedLead: { withLead: f.withLead, of: f.academies },
    training: {
      trained: f.trained,
      of: f.staff.of,
      pct: Math.round((f.trained / Math.max(1, f.staff.of)) * 100),
    },
  };
}

function withoutLead(caller: Caller, a: AcademyKey, state: FixtureState): AcademyWithoutLead {
  const { world, official } = caller;
  const academy = world.academy(a);
  const asked = state.safeguardingLeadAsks[a];
  const p = privacyFor(world.profile);
  return {
    academy: { id: academy.id, name: academy.name },
    areaId: academy.areaId,
    officeId: academy.officeId,
    licenceStatus: academy.licence.status,
    band: academy.band,
    appliedOn: academy.licence.status === "applicant" ? academy.licence.date : undefined,
    athletes: academy.athletes === null ? null : p.count(academy.athletes),
    asked: asked
      ? {
          on: asked.on,
          dueOn: addDays(asked.on, DUE_IN_DAYS),
          by: world.officialRef(asked.by as OfficialKey),
        }
      : null,
    canAsk: official.can.viewSafeguardingByAcademy && !asked,
  };
}

export function view(
  caller: Caller,
  leaves: readonly LeafSlot[],
  scope: string | null,
  state: FixtureState,
): SafeguardingView {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  // Safety calls the call centre logged in the demo are concerns raised, in the academy's area.
  const base = figuresOf(leaves);
  const f = { ...base, concerns30Days: base.concerns30Days + safetyCallsIn(state.calls, leaves) };
  const whole = wholeOffices(leaves);
  const all = leaves.length === LEAVES.length;
  const lead = official.can.viewSafeguardingByAcademy;
  // Decided here, by "the server": where triage times are not shared, none leaves this function.
  const shared = triageTimesShared(state);
  const offices = OFFICES.filter((o) =>
    LEAVES.filter((l) => LEAF_OFFICE[l] === o).every((l) => leaves.includes(l)),
  );
  // An academy belongs to the area of its main branch here, so the rows add up to the offices.
  const named = world.academies.filter((a) => leaves.includes(a.leaf));
  const order = (a: AcademyKey) => {
    const s = ACADEMY_SAFEGUARDING[a];
    return shared
      ? ([s.overdue ? 0 : 1, -s.concerns30Days, -s.triage[1]] as const)
      : ([1, -s.concerns30Days, 0] as const);
  };
  const rows: SafeguardingAcademyRow[] = named
    .map((a) => {
      const s = ACADEMY_SAFEGUARDING[a.key];
      return {
        academy: { id: a.id, name: a.name },
        areaId: a.areaId,
        officeId: a.officeId,
        athletes: a.athletes === null ? null : p.count(a.athletes),
        concerns30Days: s.concerns30Days + safetyCallsOf(state.calls, a.key),
        triage12Months: shared ? { onTime: s.triage[0], of: s.triage[1] } : null,
        overdueNow: shared ? (s.overdue ? 1 : 0) : null,
        overdue:
          shared && s.overdue
            ? { dueAt: world.at(s.overdue.dueAt), hoursOver: s.overdue.hoursOver }
            : undefined,
        referrals30Days: s.referrals30Days,
        lead: s.lead,
        trainingPct: s.trainingPct,
      };
    })
    .sort((x, y) => {
      const keyOf = (id: string) => world.academies.find((w) => w.id === id)!.key;
      const [a, b] = [order(keyOf(x.academy.id)), order(keyOf(y.academy.id))];
      return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    });
  const namedWithout = named.filter((a) => !hasNamedLead(a.key));
  const without = f.academies - f.withLead;
  const unnamed = offices.reduce(
    (n, o) => ({
      applicants: n.applicants + UNNAMED_WITHOUT_LEAD[o].applicants,
      provisional: n.provisional + UNNAMED_WITHOUT_LEAD[o].provisional,
    }),
    { applicants: 0, provisional: 0 },
  );
  return {
    period: PERIOD,
    scope,
    asOf: { at: world.workedOutAt, lateAcademies: 0 },
    triageTimes: shared ? "shared" : "not_shared",
    kpis: { ...figures(f, p, whole, shared), referralsAllWithinTime: shared ? true : null },
    overdue: named
      .filter((a) => shared && ACADEMY_SAFEGUARDING[a.key].overdue)
      .map((a) => {
        const o = ACADEMY_SAFEGUARDING[a.key].overdue!;
        return {
          id: `tri_${a.key}`,
          academy: lead ? { id: a.id, name: a.name } : null,
          restricted: !lead,
          severity: o.severity,
          raisedAt: world.at(o.raisedAt),
          dueAt: world.at(o.dueAt),
          hoursOver: o.hoursOver,
          leadContact: lead ? contactOf(world, state, `tri_${a.key}`) : undefined,
        };
      }),
    byOffice: offices.map((o) => ({
      officeId: world.officeOf[o].id,
      academies: officeFigures(o).academies,
      ...figures(
        {
          ...officeFigures(o),
          concerns30Days:
            officeFigures(o).concerns30Days +
            safetyCallsIn(
              state.calls,
              LEAVES.filter((l) => LEAF_OFFICE[l] === o),
            ),
        },
        p,
        true,
        shared,
      ),
    })),
    // The split by severity is the jurisdiction's; a narrower view is not given one.
    bySeverity:
      all && shared
        ? BY_SEVERITY.map((s) => ({
            severity: s.severity,
            targetHours: s.targetHours,
            rate: safetyRate(s.onTime, s.of, true),
            of: p.banded(s.of, true),
          }))
        : [],
    byAcademy: lead ? { items: rows, total: f.academies } : null,
    restrictedTo: lead ? null : world.officialRef("safeguarding"),
    withoutLead: {
      total: without,
      items: namedWithout.map((a) => withoutLead(caller, a.key, state)),
      more: {
        total: Math.max(0, without - namedWithout.length),
        ...(whole ? unnamed : {}),
      },
      dueInDays: DUE_IN_DAYS,
    },
    can: { viewByAcademy: lead, askForLead: lead },
  };
}

/** The clocks of the pack (version 3): triage within, and the report within after triage. */
const CLOCKS = BY_SEVERITY.map((s) => ({
  severity: s.severity,
  triageHours: s.targetHours,
  referralHours: s.targetHours,
}));

export function safeguardingFixture(rt: FixtureRuntime): SafeguardingApi {
  return {
    getReferralHandoff: () =>
      rt.read("getReferralHandoff", () => {
        const caller = rt.caller("safeguarding");
        const { world, official } = caller;
        const p = privacyFor(world.profile);
        const shared = triageTimesShared(rt.state);
        const lead = official.can.viewSafeguardingByAcademy;
        const leaves = official.leaves;
        const f = figuresOf(leaves);
        const whole = wholeOffices(leaves);
        const offices = OFFICES.filter((o) =>
          LEAVES.filter((l) => LEAF_OFFICE[l] === o).every((l) => leaves.includes(l)),
        );
        const high = BY_SEVERITY.find((s) => s.severity === "high")!;
        return {
          asOf: { at: world.workedOutAt, lateAcademies: 0 },
          clocks: CLOCKS,
          escalationMinutes: 15,
          triageTimes: shared ? "shared" : "not_shared",
          referrals: {
            made30Days: p.banded(f.referrals, whole),
            allWithinTime: shared ? true : null,
            late: lead && shared ? p.banded(0, true) : null,
          },
          byOffice: offices.map((o) => ({
            officeId: world.officeOf[o].id,
            referrals30Days: p.banded(officeFigures(o).referrals, true),
          })),
          example: {
            referredAt: world.at("2026-11-14T14:20:00"),
            to: world.def.referral.body,
            reference: world.def.referral.reference,
            severity: "high",
            triagedAt: world.at("2026-11-14T11:05:00"),
            targetHours: high.targetHours,
            withinTime: shared ? true : null,
            academyCode: "0412",
          },
          can: { viewByAcademy: lead },
        };
      }),

    getSafeguarding: (query = {}) =>
      rt.read("getSafeguarding", () => {
        const caller = rt.caller("safeguarding");
        return view(caller, rt.leavesFor(caller, query.scope), query.scope ?? null, rt.state);
      }),

    listSafeguardingAcademies: ({ scope, sort, cursor, limit = 25 } = {}) =>
      rt.read("listSafeguardingAcademies", () => {
        const caller = rt.caller("safeguarding");
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const v = view(caller, rt.leavesFor(caller, scope), scope ?? null, rt.state);
        if (!v.byAcademy)
          throw new ApiError("permission_denied", "Only the safeguarding lead sees it by academy.");
        const shared = v.triageTimes === "shared";
        const order = sort ?? (shared ? "overdue" : "concerns");
        if (
          !["overdue", "concerns", "training"].includes(order) ||
          (order === "overdue" && !shared)
        )
          throw new ApiError("invalid_argument", "Unknown order.", [
            {
              field: "sort",
              message: shared ? "overdue, concerns, training" : "concerns, training",
            },
          ]);
        // The view's own order is overdue first, then most concerns; the other orders break their
        // ties with it (the sort is stable).
        const rows = [...v.byAcademy.items];
        if (order === "concerns" && shared)
          rows.sort((a, b) => b.concerns30Days - a.concerns30Days);
        else if (order === "training")
          rows.sort((a, b) => (a.trainingPct ?? 101) - (b.trainingPct ?? 101));
        const start = decodeCursor(cursor, rows.length);
        return {
          items: rows.slice(start, start + limit),
          nextCursor: start + limit < rows.length ? encodeCursor(start + limit) : undefined,
          total: v.byAcademy.total,
        };
      }),

    requestSafeguardingLead: ({ academyId, idempotencyKey }) =>
      rt.write("requestSafeguardingLead", idempotencyKey, () => {
        const caller = rt.caller("safeguarding");
        if (!caller.official.can.viewSafeguardingByAcademy)
          throw new ApiError("permission_denied", "Only the safeguarding lead can ask for a lead.");
        const a = academyInReach(caller, academyId);
        if (hasNamedLead(a.key))
          throw new ApiError(
            "failed_precondition",
            "This academy already names a safeguarding lead.",
            [],
            "lead_already_named",
          );
        if (rt.state.safeguardingLeadAsks[a.key])
          throw new ApiError(
            "failed_precondition",
            "This academy was already asked.",
            [],
            "already_asked",
          );
        rt.state.safeguardingLeadAsks = {
          ...rt.state.safeguardingLeadAsks,
          [a.key]: { by: caller.official.key, on: LOCAL_TODAY },
        };
        return withoutLead(caller, a.key, rt.state);
      }),
  };
}
