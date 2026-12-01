import type { TextRef } from "../../contracts/common";
import type { RecordKind, RequestStatus } from "../../contracts/requests";
import { LOCAL_NOW, type AcademyKey, type OfficialKey } from "./base";
import type { World } from "./world";

/*
 * The named record requests of the sample world (boards CcRequests, CcRequestNew, CcRequestView,
 * CcAcademyShared). Eleven this year: two open, one shared and readable, one refused, seven
 * closed. No request, and no record shared under one, holds a child's name: a child is a
 * reference such as "ATH-•••• 7731", at every scope.
 */

export interface RequestSeed {
  serial: string;
  academy: AcademyKey;
  kind: RecordKind;
  scope: {
    kind: "record" | "date";
    text?: (world: World) => TextRef;
    recordRef?: string;
    date?: string;
  };
  basis: string;
  reasonText?: (world: World) => TextRef;
  reason?: string;
  askedBy: OfficialKey;
  askedAt: string;
  approver: OfficialKey;
  approvedAt?: string;
  status: RequestStatus;
  days: number;
  includeIdentity: boolean;
  answerBy?: string;
  shared?: { at: string; familyTold: boolean };
  refusal?: { at: string; reasonKey: string; note?: string };
  endedAt?: string;
  /** Openings before the demo began, oldest first. */
  openings?: readonly { by: OfficialKey; at: string }[];
  /** The case the request serves (its serial). */
  caseSerial?: string;
}

/** A request made in the demo. Its number follows the sample world's last. */
export interface StoredRequest {
  serial: string;
  academy: string;
  kind: RecordKind;
  scope: { kind: "record" | "date"; recordRef?: string; date?: string };
  basis: string;
  reason: string;
  askedBy: string;
  askedAt: string;
  approver: string;
  days: number;
  includeIdentity: boolean;
}

export interface StoredRequestDecision {
  decision: "approved" | "declined";
  by: string;
  at: string;
  note?: string;
}

export interface StoredOpening {
  by: string;
  at: string;
}

const closed = (
  serial: string,
  academy: AcademyKey,
  kind: RecordKind,
  scope: RequestSeed["scope"],
  reasonKey: string,
  asked: string,
  opened: string,
  ended: string,
  more: Partial<RequestSeed> = {},
): RequestSeed => ({
  serial,
  academy,
  kind,
  scope,
  basis: "records",
  reasonText: () => ({ key: reasonKey }),
  askedBy: "licensing",
  askedAt: `${asked}T09:00:00`,
  approver: "chair",
  approvedAt: `${asked}T09:40:00`,
  status: "closed",
  days: 7,
  includeIdentity: false,
  shared: { at: `${asked}T15:00:00`, familyTold: kind !== "staff_credential" },
  endedAt: `${ended}T10:15:00`,
  openings: [{ by: "licensing", at: `${opened}T11:15:00` }],
  ...more,
});

/** Newest first, as the list shows them. */
export const REQUEST_SEEDS: readonly RequestSeed[] = [
  {
    serial: "2026-0115",
    academy: "karate",
    kind: "staff_credential",
    scope: {
      kind: "record",
      text: (world) => ({
        key: "coach_background_check_in_inspection",
        params: { inspection: `${world.def.refs.inspection}-2026-0311` },
      }),
    },
    basis: "records",
    reasonText: (world) => ({
      key: "appeal_committee_needs_dates",
      params: { caseId: `${world.def.refs.case}-2026-027`, date: "2026-12-06" },
    }),
    askedBy: "licensing",
    askedAt: "2026-11-14T15:52:00",
    approver: "chair",
    status: "awaiting_approval",
    days: 7,
    includeIdentity: false,
    caseSerial: "2026-027",
  },
  {
    serial: "2026-0114",
    academy: "falcons",
    kind: "session_register",
    scope: {
      kind: "date",
      date: "2026-11-09",
      text: () => ({ key: "session_of_group_on", params: { group: "U12", time: "16:00" } }),
    },
    basis: "records",
    reasonText: () => ({ key: "check_ratio_on_session", params: { date: "2026-11-09" } }),
    askedBy: "inspector_c",
    askedAt: "2026-11-12T10:05:00",
    approver: "licensing",
    approvedAt: "2026-11-12T11:30:00",
    status: "awaiting_academy",
    days: 7,
    includeIdentity: false,
    answerBy: "2026-11-19",
  },
  {
    serial: "2026-0113",
    academy: "elite",
    kind: "incident_report",
    scope: {
      kind: "record",
      date: "2026-11-06",
      text: () => ({ key: "incident_on_at_branch", params: { date: "2026-11-06", branch: 0 } }),
    },
    basis: "records",
    reasonText: () => ({
      key: "check_serious_injury_ratio_first_aid",
      params: { date: "2026-11-06" },
    }),
    askedBy: "licensing",
    askedAt: "2026-11-12T09:20:00",
    approver: "chair",
    approvedAt: "2026-11-12T10:02:00",
    status: "shared",
    days: 7,
    includeIdentity: false,
    shared: { at: "2026-11-13T15:05:00", familyTold: true },
    // The board is drawn at the first opening: the seven days run from the sample world's "now".
    openings: [{ by: "licensing", at: LOCAL_NOW }],
  },
  {
    serial: "2026-0109",
    academy: "ace_tennis",
    kind: "session_register",
    scope: {
      kind: "date",
      date: "2026-10-18",
      text: () => ({ key: "session_of_group_on", params: { group: "U10" } }),
    },
    basis: "records",
    reasonText: () => ({
      key: "check_attendance_complaint_day",
      params: { group: "U10", date: "2026-10-18" },
    }),
    askedBy: "licensing",
    askedAt: "2026-10-20T14:10:00",
    approver: "chair",
    approvedAt: "2026-10-20T15:00:00",
    status: "refused",
    days: 7,
    includeIdentity: false,
    refusal: { at: "2026-10-23T14:20:00", reasonKey: "not_covered_by_standard" },
  },
  {
    serial: "2026-0108",
    academy: "gymnastics",
    kind: "complaint_file",
    scope: {
      kind: "record",
      text: (world) => ({
        key: "complaint_number",
        params: { complaint: `${world.def.refs.complaint}-2026-0318` },
      }),
    },
    basis: "records",
    reasonText: () => ({ key: "check_complaint_answered" }),
    askedBy: "licensing",
    askedAt: "2026-10-21T09:00:00",
    approver: "chair",
    approvedAt: "2026-10-21T09:40:00",
    status: "ended",
    days: 7,
    includeIdentity: false,
    shared: { at: "2026-10-22T16:30:00", familyTold: true },
    endedAt: "2026-10-30T10:15:00",
    openings: [
      { by: "licensing", at: "2026-10-23T10:15:00" },
      { by: "licensing", at: "2026-10-26T09:40:00" },
      { by: "licensing", at: "2026-10-28T11:15:00" },
    ],
  },
  // The fixture's own closed requests of the year (the board draws two of the seven).
  closed(
    "2026-0097",
    "football_portal",
    "staff_credential",
    { kind: "record", text: () => ({ key: "coach_credential_self_declared" }) },
    "verify_self_declared_credential",
    "2026-09-22",
    "2026-09-23",
    "2026-09-30",
  ),
  closed(
    "2026-0088",
    "volleyball",
    "complaint_file",
    {
      kind: "record",
      text: (world) => ({
        key: "complaint_number",
        params: { complaint: `${world.def.refs.complaint}-2026-0271` },
      }),
    },
    "check_complaint_answered",
    "2026-09-02",
    "2026-09-03",
    "2026-09-10",
  ),
  closed(
    "2026-0071",
    "dunes",
    "incident_report",
    {
      kind: "record",
      date: "2026-08-02",
      text: () => ({ key: "incident_on_at_branch", params: { date: "2026-08-02", branch: 0 } }),
    },
    "check_serious_injury_ratio_first_aid",
    "2026-08-04",
    "2026-08-05",
    "2026-08-12",
    // Identity was in this request's scope: approved by the chairman as senior approver.
    { includeIdentity: true },
  ),
  closed(
    "2026-0063",
    "trail",
    "session_register",
    {
      kind: "date",
      date: "2026-06-14",
      text: () => ({ key: "session_of_group_on", params: { group: "U14" } }),
    },
    "check_ratio_on_session",
    "2026-06-16",
    "2026-06-17",
    "2026-06-24",
  ),
  closed(
    "2026-0055",
    "swim_new",
    "staff_credential",
    { kind: "record", text: () => ({ key: "coach_credential_self_declared" }) },
    "verify_self_declared_credential",
    "2026-05-11",
    "2026-05-12",
    "2026-05-19",
  ),
  closed(
    "2026-0042",
    "elite",
    "session_register",
    {
      kind: "date",
      date: "2026-03-03",
      text: () => ({ key: "session_of_group_on", params: { group: "U12" } }),
    },
    "check_attendance_complaint_day",
    "2026-03-02",
    "2026-03-03",
    "2026-03-10",
  ),
];

/** The serial a request made in the demo receives. */
export const nextRequestSerial = (state: { requests: readonly unknown[] }) =>
  `2026-${String(116 + state.requests.length).padStart(4, "0")}`;
