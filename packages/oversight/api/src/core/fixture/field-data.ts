import type { FindingSeverity, InspectionKind, TextRef } from "../../contracts/common";
import type { ChecklistAnswer, ChecklistSectionKey, CorrectiveStatus } from "../../contracts/field";
import {
  ACADEMY_STANDING,
  LOCAL_TODAY,
  type AcademyKey,
  type OfficeSlot,
  type OfficialKey,
} from "./base";
import { addDays } from "./reach";

/*
 * Inspections in the field, on sample data (design canvas, boards CcInspectionRoute,
 * CcTabletChecklist, CcTabletFinding, CcInspectorPhone, CcInspectorApp and CcCorrective).
 *
 * The checklist is the sample pack's (version 3): 32 items, 18 of them answered from records on
 * file. A follow-up visit takes the open findings and a sample of the items. Nothing here names
 * a place or a person: an item is a key of the app's catalogue, a visit is a visit of
 * ./inspections-data.ts, an academy is a key of the sample world.
 */

export interface PackItem {
  key: string;
  section: Exclude<ChecklistSectionKey, "open_findings">;
  onFile: boolean;
  /** The standard of the pack it belongs to. */
  standard: string;
}

const item = (
  section: PackItem["section"],
  key: string,
  onFile: boolean,
  standard: string,
): PackItem => ({ key, section, onFile, standard });

/** The pack's checklist: 32 items, 18 answered from records on file. */
export const PACK_ITEMS: readonly PackItem[] = [
  item("licensing", "trade_licence", true, "licensing.trade_licence"),
  item("licensing", "sports_permit", true, "licensing.sports_permit"),
  item("licensing", "insurance", true, "licensing.insurance"),
  item("licensing", "reports_on_time", true, "licensing.reports_on_time"),
  item("licensing", "policies_published", true, "licensing.policies_published"),
  item("licensing", "permit_on_display", false, "licensing.sports_permit"),
  item("people", "background_checks", true, "people.background_check"),
  item("people", "coaching_licences", true, "people.coaching_licence"),
  item("people", "first_aid_certificates", true, "people.first_aid"),
  item("people", "coach_register", true, "people.coach_register"),
  item("people", "head_coach_level", true, "people.head_coach_level"),
  item("people", "staff_records_complete", true, "people.coach_register"),
  item("people", "staff_on_site_match", false, "people.coach_register"),
  item("safeguarding", "lead_named", true, "safeguarding.lead_named"),
  item("safeguarding", "training_in_date", true, "safeguarding.training_coverage"),
  item("safeguarding", "referral_route_written", true, "safeguarding.referrals_on_time"),
  item("safeguarding", "lead_met_on_site", false, "safeguarding.lead_named"),
  item("safeguarding", "policy_on_display", false, "safeguarding.training_coverage"),
  item("safeguarding", "changing_rooms_rule", false, "safeguarding.training_coverage"),
  item("health_safety", "first_aider_every_session", true, "health_safety.first_aider_on_session"),
  item("health_safety", "incidents_signed_off", true, "health_safety.incidents_signed_off"),
  item("health_safety", "equipment_checks", true, "health_safety.equipment_checks"),
  item("health_safety", "ratio_on_site", false, "health_safety.sessions_within_ratio"),
  item("health_safety", "emergency_drill", false, "health_safety.emergency_plan"),
  item("health_safety", "water_and_shade", false, "health_safety.equipment_checks"),
  item("health_safety", "emergency_plan_on_display", false, "health_safety.emergency_plan"),
  item("facilities", "premises_approved", true, "facilities.premises_approved"),
  item("facilities", "surfaces_safe", false, "facilities.last_inspection_result"),
  item("facilities", "fence_no_gap", false, "facilities.last_inspection_result"),
  item("facilities", "first_aid_kit", false, "facilities.last_inspection_result"),
  item("facilities", "fire_exits_clear", false, "facilities.last_inspection_result"),
  item("facilities", "washrooms_clean", false, "facilities.last_inspection_result"),
];

export const packItem = (key: string) => PACK_ITEMS.find((i) => i.key === key)!;

/** The sample of items a follow-up takes beside the open findings it re-checks. */
export const FOLLOW_UP_SAMPLE: readonly string[] = [
  "trade_licence",
  "insurance",
  "background_checks",
  "coaching_licences",
  "lead_met_on_site",
  "policy_on_display",
  "training_in_date",
  "first_aider_every_session",
  "ratio_on_site",
  "emergency_drill",
  "water_and_shade",
  "surfaces_safe",
  "fence_no_gap",
];

/** How long an academy has to reply, by severity (the sample pack). */
export const REPLY_DAYS: Record<FindingSeverity, number> = { critical: 2, major: 14, minor: 30 };
export const SEVERITY_RULES = [
  { severity: "critical", replyHours: 48 },
  { severity: "major", replyDays: 14 },
  { severity: "minor", replyDays: 30 },
] as const;

/** A photo's file name the device's check takes for one with a person in it. */
export const PERSON_IN_PHOTO = /person|people|face|child|kid|selfie|team|group|player/i;

/* ---------------------------------------------------------------- corrective actions */

export interface CorrectiveSeed {
  id: string;
  serial: string;
  academy: AcademyKey;
  /** A key of `OVERSIGHT_TEXT_KEYS.correctiveTitle`, or `item.<checklist item>`. */
  title: string;
  severity: FindingSeverity;
  raisedOn: string;
  replyBy: string;
  status: Exclude<CorrectiveStatus, "accepted">;
  inspector: OfficialKey;
  standard: string;
  fromInspection?: string;
  /** Raised by a step of the academy's case (the serial of ./cases-data.ts). */
  fromCase?: string;
  fromBy?: OfficialKey;
  repliedOn?: string;
  reply?: TextRef;
}

const B = "inspector_b" as const;
const C = "inspector_c" as const;

/** The named academies' open actions: the board's eight rows and the two a follow-up re-checks. */
export const CORRECTIVE_SEEDS: readonly CorrectiveSeed[] = [
  {
    id: "ca_karate_check",
    serial: "2026-0171",
    academy: "karate",
    title: "background_check",
    severity: "critical",
    raisedOn: "2026-10-21",
    replyBy: "2026-10-23",
    status: "overdue",
    inspector: B,
    standard: "people.background_check",
    fromInspection: "ins_2026_0311",
  },
  {
    id: "ca_falcons_ratio",
    serial: "2026-0188",
    academy: "falcons",
    title: "ratio_group_session",
    severity: "major",
    raisedOn: "2026-10-28",
    replyBy: "2026-11-06",
    status: "overdue",
    inspector: C,
    standard: "health_safety.sessions_within_ratio",
    fromCase: "2026-031",
    fromBy: "licensing",
  },
  {
    id: "ca_falcons_plan",
    serial: "2026-0189",
    academy: "falcons",
    title: "emergency_plan_drill",
    severity: "major",
    raisedOn: "2026-10-28",
    replyBy: "2026-11-06",
    status: "overdue",
    inspector: C,
    standard: "health_safety.emergency_plan",
    fromCase: "2026-031",
    fromBy: "licensing",
  },
  {
    id: "ca_tennis_plan",
    serial: "2026-0142",
    academy: "ace_tennis",
    title: "item.emergency_plan_on_display",
    severity: "major",
    raisedOn: "2026-09-29",
    replyBy: "2026-10-13",
    status: "replied",
    inspector: B,
    standard: "health_safety.emergency_plan",
    repliedOn: "2026-10-10",
    reply: { key: "plan_printed" },
  },
  {
    id: "ca_dunes_depth",
    serial: "2026-0214",
    academy: "dunes",
    title: "depth_markings",
    severity: "minor",
    raisedOn: "2026-11-10",
    replyBy: "2026-12-10",
    status: "replied",
    inspector: C,
    standard: "facilities.last_inspection_result",
    fromInspection: "ins_2026_0325",
    repliedOn: "2026-11-12",
    reply: { key: "evidence_sent" },
  },
  {
    id: "ca_karate_policy",
    serial: "2026-0172",
    academy: "karate",
    title: "policy_not_displayed",
    severity: "minor",
    raisedOn: "2026-10-21",
    replyBy: "2026-11-20",
    status: "replied",
    inspector: B,
    standard: "safeguarding.training_coverage",
    fromInspection: "ins_2026_0311",
    repliedOn: "2026-11-02",
    reply: { key: "evidence_sent" },
  },
  {
    id: "ca_tennis_kit",
    serial: "2026-0143",
    academy: "ace_tennis",
    title: "item.first_aid_kit",
    severity: "minor",
    raisedOn: "2026-09-29",
    replyBy: "2026-10-29",
    status: "replied",
    inspector: B,
    standard: "facilities.last_inspection_result",
    repliedOn: "2026-10-06",
    reply: { key: "kit_restocked" },
  },
  {
    id: "ca_trail_insurance",
    serial: "2026-0226",
    academy: "trail",
    title: "insurance_away_sessions",
    severity: "major",
    raisedOn: LOCAL_TODAY,
    replyBy: addDays(LOCAL_TODAY, 14),
    status: "waiting",
    inspector: B,
    standard: "licensing.insurance",
    fromInspection: "ins_today_2",
  },
  {
    id: "ca_gym_mats",
    serial: "2026-0227",
    academy: "gymnastics",
    title: "mats_worn",
    severity: "minor",
    raisedOn: LOCAL_TODAY,
    replyBy: addDays(LOCAL_TODAY, 30),
    status: "waiting",
    inspector: B,
    standard: "facilities.last_inspection_result",
    fromInspection: "ins_today_1",
  },
  {
    id: "ca_gym_exit",
    serial: "2026-0228",
    academy: "gymnastics",
    title: "exit_sign_unlit",
    severity: "minor",
    raisedOn: LOCAL_TODAY,
    replyBy: addDays(LOCAL_TODAY, 30),
    status: "waiting",
    inspector: B,
    standard: "facilities.last_inspection_result",
    fromInspection: "ins_today_1",
  },
];

/** The serial the first action raised in the demo takes. */
const NEXT_CORRECTIVE_SERIAL = 229;

/**
 * How each office's open actions split (they add up to the office's open findings and its
 * overdue actions in ./figures.ts), and the ones accepted this month.
 */
export const CORRECTIVE_SPLIT: Record<OfficeSlot, { replied: number; accepted: number }> = {
  a: { replied: 4, accepted: 7 },
  b: { replied: 6, accepted: 11 },
  c: { replied: 5, accepted: 6 },
};

/* ---------------------------------------------------------------- what the demo keeps */

export interface StoredAnswer {
  answer: ChecklistAnswer;
  note?: string;
  photos?: string[];
  photoFileIds?: string[];
  /**
   * Written (or last edited) through the older call after the evidence and reason rules reached it (ACA-865), so a
   * close holds it to them. An answer without it was recorded before the rule and is never rewritten.
   */
  underRule?: true;
}

export interface StoredFinding {
  id: string;
  itemId: string;
  severity: FindingSeverity;
  what: string;
  photos: string[];
  photoFileIds?: string[];
  /** A finding outside the checklist: `itemId` is made up (`extra_<n>`) and the standard is the inspector's pick. */
  outsideChecklist?: boolean;
  standardKey?: string;
  /** The inspector picked "Other": the supervisor places it. */
  needsPlacing?: boolean;
  severitySource?: "pack" | "raised";
  fixedWhileThere?: boolean;
  academyTold?: boolean;
  space?: { x: number; y: number };
}

/** The standard a finding outside the checklist takes until the supervisor places it. */
export const UNPLACED_STANDARD = "facilities.last_inspection_result";

/** A visit as the demo carried it out. It is laid over the sample world's own state. */
export interface StoredFieldVisit {
  startedAt?: string;
  answers: Record<string, StoredAnswer>;
  findings: StoredFinding[];
  closed?: { at: string; signature: "signed" | "declined"; note?: string };
}

export interface StoredCorrectiveEvent {
  /** `academy_reply`: the academy answered from its side (words and the kinds of its files). */
  kind: "accepted" | "asked_again" | "reopened" | "added_to_case" | "academy_reply";
  /** Absent for an academy's reply. */
  by?: OfficialKey;
  files?: readonly { name: string; kind: "photo" | "document"; fileId?: string }[];
  on: string;
  time: string;
  message?: string;
  caseSerial?: string;
}

/** The part of the demo's state this domain reads and writes. */
export interface FieldState {
  fieldVisits?: Record<string, StoredFieldVisit>;
  correctiveEvents?: Record<string, StoredCorrectiveEvent[]>;
}

/* ---------------------------------------------------------------- a visit's checklist */

export interface VisitItem {
  id: string;
  key: string;
  section: ChecklistSectionKey;
  onFile: boolean;
  standard: string;
  /** The open action a follow-up re-checks with this item. */
  recheck?: CorrectiveSeed;
}

interface VisitLike {
  id: string;
  academy: AcademyKey;
  kind: InspectionKind;
}

/** The items a visit takes: the open findings and a sample for a follow-up, else the whole pack. */
export function visitItems(visit: VisitLike): VisitItem[] {
  if (visit.kind !== "follow_up")
    return PACK_ITEMS.map((i) => ({ ...i, id: i.key, standard: i.standard }));
  const rechecks = CORRECTIVE_SEEDS.filter(
    (c) => c.academy === visit.academy && c.title.startsWith("item."),
  );
  return [
    ...rechecks.map((c) => {
      const key = c.title.slice(5);
      return {
        id: `recheck_${key}`,
        key,
        section: "open_findings" as const,
        onFile: false,
        standard: c.standard,
        recheck: c,
      };
    }),
    ...FOLLOW_UP_SAMPLE.map((key) => ({ ...packItem(key), id: key })),
  ];
}

/** The visit the board shows on site: 14 of its 15 items answered, the fence still to look at. */
const ON_SITE: Record<string, StoredFieldVisit> = {
  ins_today_3: {
    startedAt: "15:32",
    answers: {
      recheck_emergency_plan_on_display: { answer: "met" },
      recheck_first_aid_kit: { answer: "met" },
      lead_met_on_site: { answer: "not_seen" },
      policy_on_display: { answer: "met" },
      ratio_on_site: { answer: "met" },
      emergency_drill: { answer: "not_seen" },
      water_and_shade: { answer: "met" },
      surfaces_safe: { answer: "met" },
    },
    findings: [],
  },
};

/** What a visit of the sample world stands at before the demo touches it. */
export function seededVisit(
  visit: VisitLike & { status: string; time: string; findings?: Record<string, number> },
): StoredFieldVisit {
  const onSite = ON_SITE[visit.id];
  if (onSite) return onSite;
  if (visit.status !== "done") return { answers: {}, findings: [] };
  // A visit made before the demo: everything met but one on-site item per finding it recorded.
  const count = Object.values(visit.findings ?? {}).reduce((a, b) => a + b, 0);
  const onSiteItems = visitItems(visit).filter((i) => !i.onFile);
  const answers: Record<string, StoredAnswer> = {};
  onSiteItems.forEach((i, n) => {
    answers[i.id] = { answer: n >= onSiteItems.length - count ? "not_met" : "met" };
  });
  return {
    startedAt: visit.time,
    answers,
    findings: [],
    closed: { at: endOf(visit.time, visit.id), signature: "signed" },
  };
}

/** When a visit of the sample world ended: the board's times for today's, else 90 minutes. */
const ENDED: Record<string, string> = { ins_today_1: "10:00", ins_today_2: "12:30" };
function endOf(time: string, id: string): string {
  if (ENDED[id]) return ENDED[id]!;
  const m = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 90;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** A visit of the sample world with what its state needs. */
export type FieldVisitLike = VisitLike & {
  status: string;
  time: string;
  findings?: Record<string, number>;
};

/** A visit as it stands now: the sample world's state with the demo's laid over it. */
export function fieldVisit(state: FieldState, visit: FieldVisitLike): StoredFieldVisit {
  const seed = seededVisit(visit);
  const mine = state.fieldVisits?.[visit.id];
  if (!mine) return seed;
  return {
    startedAt: mine.startedAt ?? seed.startedAt,
    answers: { ...seed.answers, ...mine.answers },
    findings: [...seed.findings, ...mine.findings],
    closed: mine.closed ?? seed.closed,
  };
}

/** A visit the demo closed: its report has arrived. */
export const reportSent = (v: StoredFieldVisit | undefined) => Boolean(v?.closed);

/** The answer an item stands at: the inspector's, else "met" for one answered from records. */
export const answerOf = (v: StoredFieldVisit, i: VisitItem): ChecklistAnswer | null =>
  v.answers[i.id]?.answer ?? (i.onFile ? "met" : null);

/* ---------------------------------------------------------------- actions, with the demo's */

export interface CorrectiveStanding extends Omit<CorrectiveSeed, "status"> {
  status: CorrectiveStatus;
  seedStatus: CorrectiveSeed["status"] | null;
  /** What the inspector wrote, for a finding recorded in the demo. */
  what?: string;
  photos: string[];
  events: StoredCorrectiveEvent[];
  /** The visit whose report closed it. */
  closedByVisit?: string;
}

const serialOf = (n: number) =>
  `${LOCAL_TODAY.slice(0, 4)}-${String(NEXT_CORRECTIVE_SERIAL + n).padStart(4, "0")}`;

/**
 * Every action of the named academies: the sample world's, the ones a report sent in the demo
 * raised, each with the decisions made in the demo. `visits` are the sample world's visits.
 */
export function correctiveActions(
  state: FieldState,
  visits: readonly (FieldVisitLike & { inspector: OfficialKey })[],
): CorrectiveStanding[] {
  const sent = visits
    .map((visit) => ({ visit, stored: state.fieldVisits?.[visit.id] }))
    .filter((x) => reportSent(x.stored));
  const raised: CorrectiveStanding[] = [];
  for (const { visit, stored } of sent) {
    const items = visitItems(visit);
    for (const f of stored!.findings) {
      const it = items.find((i) => i.id === f.itemId);
      if (!it && !f.outsideChecklist) continue;
      raised.push({
        id: `ca_${f.id}`,
        serial: serialOf(raised.length),
        academy: visit.academy,
        title: it ? `item.${it.key}` : "outside_checklist",
        severity: f.severity,
        raisedOn: LOCAL_TODAY,
        replyBy: addDays(LOCAL_TODAY, REPLY_DAYS[f.severity]),
        status: "waiting",
        seedStatus: null,
        inspector: visit.inspector,
        standard: it ? it.standard : (f.standardKey ?? UNPLACED_STANDARD),
        fromInspection: visit.id,
        what: f.what,
        photos: f.photos,
        events: [],
      });
    }
  }
  const seeds = CORRECTIVE_SEEDS.map((seed): CorrectiveStanding => {
    // A follow-up whose report was sent closes the findings it found met.
    const closer = sent.find(({ visit }) =>
      visitItems(visit).some(
        (i) => i.recheck?.id === seed.id && answerOf(fieldVisit(state, visit), i) === "met",
      ),
    );
    return {
      ...seed,
      seedStatus: seed.status,
      photos: [],
      events: [],
      closedByVisit: closer?.visit.id,
      status: closer ? "accepted" : seed.status,
    };
  });
  return [...seeds, ...raised].map((a) => {
    const events = state.correctiveEvents?.[a.id] ?? [];
    let status = a.status;
    for (const e of events) {
      if (e.kind === "academy_reply") status = "replied";
      else if (e.kind === "accepted") status = "accepted";
      else if (e.kind === "reopened")
        status = a.repliedOn ? "replied" : a.replyBy < LOCAL_TODAY ? "overdue" : "waiting";
      else if (e.kind === "asked_again") status = a.replyBy < LOCAL_TODAY ? "overdue" : "waiting";
    }
    return { ...a, events, status };
  });
}

/** An academy's open findings now: the sample world's, changed by what the demo did. */
export function openFindingsOf(
  state: FieldState,
  visits: readonly (FieldVisitLike & { inspector: OfficialKey })[],
  academy: AcademyKey,
): Partial<Record<FindingSeverity, number>> {
  const out: Partial<Record<FindingSeverity, number>> = { ...ACADEMY_STANDING[academy].findings };
  for (const a of correctiveActions(state, visits)) {
    if (a.academy !== academy) continue;
    const wasOpen = a.seedStatus !== null;
    const isOpen = a.status !== "accepted";
    if (wasOpen && !isOpen) out[a.severity] = Math.max(0, (out[a.severity] ?? 0) - 1);
    if (!wasOpen && isOpen) out[a.severity] = (out[a.severity] ?? 0) + 1;
  }
  for (const s of ["critical", "major", "minor"] as const) if (!out[s]) delete out[s];
  return out;
}
