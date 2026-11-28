import type { AlertDismissReason, AlertReturnRule } from "../contracts/alerts";
import type { AlertLevel } from "../contracts/common";
import type { AlertSignal } from "../contracts/overview";
import { BASE_ACADEMIES, type AcademyKey, type LeafSlot, type OfficialKey } from "./base";
import type { World } from "./world";

/*
 * The sample world's alerts (board CcAlerts): the 23 that are open on the sample day, as the
 * nightly run and the live counters raised them, and three that were dismissed earlier. They add up
 * to the national figures per office (`OFFICE_FIGURES.alerts`): 4 serious, 13 warning, 6
 * information. The five the wall leads with are marked `top`. An alert names an academy by its
 * key and a place by its slot, never by words: names come from the authority.
 */

export interface AlertSeed {
  id: string;
  /** The serial of its number; the authority adds its own prefix and the year. */
  serial: string;
  level: AlertLevel;
  signal: AlertSignal;
  academy: AcademyKey | null;
  /** The area slot the alert belongs to when it names no academy. */
  leaf?: LeafSlot;
  params: (world: World) => Readonly<Record<string, string | number>>;
  /** Local time of the sample world. */
  since: string;
  pinned?: boolean;
  /** Only the safeguarding role learns which academy. */
  safeguarding?: boolean;
  /** Raised from a triage time: it exists only where triage times are shared. */
  triageTime?: boolean;
  /** One of the five the wall's feed leads with. */
  top?: true;
  assignedTo?: OfficialKey;
  /** Dismissed before the sample day (not part of the open 23). */
  dismissed?: {
    by: OfficialKey;
    at: string;
    reason: AlertDismissReason;
    ifReturns: AlertReturnRule;
  };
}

const NONE = () => ({});

export const ALERT_SEEDS: readonly AlertSeed[] = [
  // Serious (4)
  {
    id: "alr_safeguarding_triage",
    serial: "0420",
    level: "serious",
    signal: "safeguarding_alert",
    academy: "falcons",
    params: () => ({ count: 1 }),
    since: "2026-11-14T16:12:00",
    pinned: true,
    safeguarding: true,
    triageTime: true,
    top: true,
    assignedTo: "safeguarding",
  },
  {
    id: "alr_unlicensed_operator",
    serial: "0417",
    level: "serious",
    signal: "unlicensed_operator",
    academy: null,
    leaf: "c1",
    params: (world) => ({ areaId: world.areaOf.c1.id }),
    since: "2026-11-12T11:30:00",
    assignedTo: "licensing",
  },
  {
    id: "alr_appeal_due",
    serial: "0391",
    level: "serious",
    signal: "appeal_decision_due",
    academy: "karate",
    params: () => ({ date: "2026-12-06" }),
    since: "2026-11-06T10:20:00",
    top: true,
    assignedTo: "licensing",
  },
  {
    id: "alr_corrective_ace",
    serial: "0408",
    level: "serious",
    signal: "corrective_overdue",
    academy: "ace_tennis",
    params: () => ({ count: 1 }),
    since: "2026-11-09T02:00:00",
    assignedTo: "inspector_b",
  },
  // Warnings (13)
  {
    id: "alr_ratio_falcons",
    serial: "0412",
    level: "warning",
    signal: "sessions_below_ratio",
    academy: "falcons",
    params: () => ({ below: 4, of: 31 }),
    since: "2026-11-10T02:00:00",
    assignedTo: "inspector_c",
  },
  {
    id: "alr_corrective_falcons",
    serial: "0405",
    level: "warning",
    signal: "corrective_overdue",
    academy: "falcons",
    params: (world) => ({ count: 2, caseId: `${world.def.refs.case}-2026-031` }),
    since: "2026-11-07T02:00:00",
    assignedTo: "inspector_c",
  },
  {
    id: "alr_report_late",
    serial: "0400",
    level: "warning",
    signal: "report_late",
    academy: "volleyball",
    params: () => ({ days: 9, from: "2026-09-30" }),
    since: "2026-11-05T02:00:00",
    top: true,
    assignedTo: "inspector_c",
  },
  {
    id: "alr_corrective_volleyball",
    serial: "0399",
    level: "warning",
    signal: "corrective_overdue",
    academy: "volleyball",
    params: () => ({ count: 2 }),
    since: "2026-11-04T02:00:00",
  },
  {
    id: "alr_evidence_gymnastics",
    serial: "0397",
    level: "warning",
    signal: "evidence_overdue",
    academy: "gymnastics",
    params: () => ({ count: 2 }),
    since: "2026-11-03T02:00:00",
  },
  {
    id: "alr_credential_football",
    serial: "0394",
    level: "warning",
    signal: "credential_expired",
    academy: "football_portal",
    params: () => ({ count: 1 }),
    since: "2026-11-02T02:00:00",
  },
  {
    id: "alr_evidence_football",
    serial: "0389",
    level: "warning",
    signal: "evidence_overdue",
    academy: "football_portal",
    params: () => ({ count: 3 }),
    since: "2026-10-31T02:00:00",
  },
  {
    id: "alr_credential_elite",
    serial: "0385",
    level: "warning",
    signal: "credential_expired",
    academy: "elite",
    params: () => ({ count: 1 }),
    since: "2026-10-29T02:00:00",
  },
  {
    id: "alr_evidence_padel",
    serial: "0383",
    level: "warning",
    signal: "evidence_overdue",
    academy: "padel",
    params: () => ({ count: 1 }),
    since: "2026-10-28T02:00:00",
  },
  {
    id: "alr_licence_expiring",
    serial: "0380",
    level: "warning",
    signal: "licence_expiring",
    academy: "trail",
    params: () => ({ days: 12, date: "2026-11-26", renewal: "in_review" }),
    since: "2026-10-27T02:00:00",
    top: true,
    assignedTo: "licensing",
  },
  {
    id: "alr_credential_ace",
    serial: "0377",
    level: "warning",
    signal: "credential_expired",
    academy: "ace_tennis",
    params: () => ({ count: 1 }),
    since: "2026-10-26T02:00:00",
  },
  {
    id: "alr_evidence_karate",
    serial: "0372",
    level: "warning",
    signal: "evidence_overdue",
    academy: "karate",
    params: () => ({ count: 1 }),
    since: "2026-10-24T02:00:00",
  },
  {
    id: "alr_corrective_karate",
    serial: "0369",
    level: "warning",
    signal: "corrective_overdue",
    academy: "karate",
    params: () => ({ count: 1 }),
    since: "2026-10-22T02:00:00",
  },
  // Information (6)
  {
    id: "alr_weather",
    serial: "0419",
    level: "info",
    signal: "weather_alert",
    academy: null,
    leaf: "a1",
    params: (world) => ({ count: 2, areaId: world.areaOf.a1.id }),
    since: "2026-11-14T14:05:00",
    top: true,
  },
  {
    id: "alr_complaint_football",
    serial: "0414",
    level: "info",
    signal: "complaint_logged",
    academy: "football_portal",
    params: NONE,
    since: "2026-11-11T15:40:00",
  },
  {
    id: "alr_complaint_elite",
    serial: "0403",
    level: "info",
    signal: "complaint_logged",
    academy: "elite",
    params: NONE,
    since: "2026-11-06T09:15:00",
  },
  {
    id: "alr_complaint_dunes",
    serial: "0396",
    level: "info",
    signal: "complaint_logged",
    academy: "dunes",
    params: NONE,
    since: "2026-11-03T13:05:00",
  },
  {
    id: "alr_report_football",
    serial: "0392",
    level: "info",
    signal: "report_late",
    academy: "football_portal",
    params: () => ({ days: 1, from: "2026-11-12" }),
    since: "2026-11-13T02:00:00",
  },
  {
    id: "alr_evidence_swim",
    serial: "0388",
    level: "info",
    signal: "evidence_overdue",
    academy: "swim_new",
    params: () => ({ count: 1 }),
    since: "2026-10-31T02:00:00",
  },
  // Dismissed before the sample day: not part of the 23.
  {
    id: "alr_dismissed_1",
    serial: "0361",
    level: "warning",
    signal: "sessions_below_ratio",
    academy: "dunes",
    params: () => ({ below: 2, of: 40 }),
    since: "2026-10-12T02:00:00",
    dismissed: {
      by: "licensing",
      at: "2026-10-15T10:05:00",
      reason: "figures_wrong",
      ifReturns: "next_week",
    },
  },
  {
    id: "alr_dismissed_2",
    serial: "0358",
    level: "warning",
    signal: "corrective_overdue",
    academy: "gymnastics",
    params: () => ({ count: 1 }),
    since: "2026-10-08T02:00:00",
    dismissed: {
      by: "inspector_b",
      at: "2026-10-13T16:20:00",
      reason: "handled_in_case",
      ifReturns: "only_if_worse",
    },
  },
  {
    id: "alr_dismissed_3",
    serial: "0352",
    level: "info",
    signal: "complaint_logged",
    academy: "ace_tennis",
    params: NONE,
    since: "2026-10-02T09:00:00",
    dismissed: {
      by: "licensing",
      at: "2026-10-05T11:45:00",
      reason: "not_a_risk",
      ifReturns: "only_if_worse",
    },
  },
];

/**
 * An alert raised while the demo runs, from an incident reported on a visit. A worry about a child's safety carries a
 * count and the academy and nothing of the child or the report (the report itself keeps only its fact and its time),
 * and only the safeguarding role learns which academy (`safeguarding`). An immediate danger carries a count and the
 * academy, never the note, a person or what was done; it is pinned and goes to the duty officer.
 */
export interface RaisedAlert {
  id: string;
  serial: string;
  level: AlertSeed["level"];
  signal: AlertSeed["signal"];
  academy: AcademyKey;
  /** Local time, as the sample world's own. */
  since: string;
  params: Readonly<Record<string, string | number>>;
  safeguarding?: true;
  pinned?: true;
  assignedTo: OfficialKey;
}

/** A raised alert as the list reads every alert. */
export const raisedSeed = (r: RaisedAlert): AlertSeed => ({ ...r, params: () => r.params });

/** What the demo kept about each alert. Absent keys mean the seed's own answer. */
export interface StoredAlert {
  acknowledged?: { by: string; at: string };
  /** `null` is "unassigned" chosen in the demo. */
  assignedTo?: string | null;
  dismissed?: {
    by: string;
    at: string;
    reason: AlertDismissReason;
    note: string;
    ifReturns: AlertReturnRule;
  };
}

/** The smallest area an alert belongs to. */
export const seedLeaf = (a: AlertSeed): LeafSlot =>
  a.academy ? BASE_ACADEMIES[a.academy].leaf : a.leaf!;

interface StoredAlerts {
  alerts: Record<string, StoredAlert>;
}

/** Whether an alert is off the open list, dismissed before the sample day or in the demo. */
export const isDismissed = (state: StoredAlerts, seed: AlertSeed): boolean =>
  Boolean(seed.dismissed ?? state.alerts[seed.id]?.dismissed);

/** How many of the open alerts the demo has dismissed in these areas, by level. */
export function dismissedInDemo(
  state: StoredAlerts,
  leaves: readonly LeafSlot[],
): Record<AlertLevel, number> {
  const out: Record<AlertLevel, number> = { serious: 0, warning: 0, info: 0 };
  for (const seed of ALERT_SEEDS) {
    if (seed.dismissed || !state.alerts[seed.id]?.dismissed) continue;
    if (leaves.includes(seedLeaf(seed))) out[seed.level] += 1;
  }
  return out;
}
