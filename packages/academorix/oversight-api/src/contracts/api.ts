import type { AcademiesApi } from "./academies";
import type { AssistantApi } from "./assistant";
import type { CasesApi } from "./cases";
import type { EntitiesApi } from "./entities";
import type { FieldApi } from "./field";
import type { InspectionsApi } from "./inspections";
import type { MapApi } from "./map";
import type { OverviewApi } from "./overview";
import type { PortalApi } from "./portal";
import type { RegisterApi } from "./register";
import type { ReportsApi } from "./reports";
import type { RequestsApi } from "./requests";
import type { SafeguardingApi } from "./safeguarding";
import type { OversightDemoApi, SessionApi } from "./session";
import type { SetupApi } from "./setup";

/** One switch per domain: `VITE_OVERSIGHT_DATA_<DOMAIN>=fixture|http`. */
export const OVERSIGHT_DOMAINS = [
  "session",
  "overview",
  "map",
  "entities",
  "academies",
  "inspections",
  "cases",
  "safeguarding",
  "reports",
  "requests",
  "register",
  "portal",
  "assistant",
  "setup",
] as const;
export type OversightDomain = (typeof OVERSIGHT_DOMAINS)[number];
export type OversightDataSource = "fixture" | "http";

/** Every read and write of the product. Screens reach it only through the `./react` hooks. */
export interface OversightCalls
  extends
    SessionApi,
    OverviewApi,
    MapApi,
    EntitiesApi,
    AcademiesApi,
    InspectionsApi,
    FieldApi,
    CasesApi,
    SafeguardingApi,
    ReportsApi,
    RequestsApi,
    RegisterApi,
    PortalApi,
    AssistantApi,
    SetupApi {}

export interface OversightApi extends OversightCalls {
  /** The demo extension. `null` on a real server. */
  readonly demo: OversightDemoApi | null;
}

/** The domain each call belongs to (which switch moves it to the real API). */
export const OVERSIGHT_METHOD_DOMAINS = {
  getSignInContext: "session",
  getSession: "session",
  startSignIn: "session",
  signOut: "session",
  getWall: "overview",
  getOverview: "overview",
  getMapAcademies: "map",
  listMapAreaAcademies: "map",
  getHeatmap: "map",
  getCoverage: "map",
  getCoverageArea: "map",
  saveLicencePlan: "map",
  getEntity: "entities",
  listAcademies: "academies",
  getRegisterSummary: "academies",
  getAcademy: "academies",
  getScorecard: "academies",
  listAcademyStaff: "academies",
  listInspections: "inspections",
  getInspectionPlanOptions: "inspections",
  planInspection: "inspections",
  getRiskList: "inspections",
  getInspectionRoute: "inspections",
  sendRouteToPhone: "inspections",
  getInspectorHome: "inspections",
  getVisitChecklist: "inspections",
  startVisit: "inspections",
  answerChecklistItem: "inspections",
  checkVisitPhoto: "inspections",
  recordFinding: "inspections",
  closeVisit: "inspections",
  setInspectorDeviceOffline: "inspections",
  listCorrectiveActions: "inspections",
  getCorrectiveAction: "inspections",
  decideCorrectiveAction: "inspections",
  addCorrectiveActionToCase: "inspections",
  listCases: "cases",
  getCase: "cases",
  issueCaseStep: "cases",
  getSafeguarding: "safeguarding",
  requestSafeguardingLead: "safeguarding",
  listReports: "reports",
  getMinisterReport: "reports",
  recordReportExport: "reports",
  listReportExports: "reports",
  setReportStarred: "reports",
  listRequests: "requests",
  getRequestOptions: "requests",
  createRequest: "requests",
  approveRequest: "requests",
  declineRequest: "requests",
  getRequestView: "requests",
  listRequestOpenings: "requests",
  searchRegister: "register",
  getRegisterEntry: "register",
  getRegisterContext: "register",
  getPortalHome: "portal",
  getPortalReportForm: "portal",
  submitPortalReport: "portal",
  getAssistant: "assistant",
  askAssistant: "assistant",
  sendAssistantDraft: "assistant",
  getFirstRun: "setup",
  remindWaitingAcademies: "setup",
} as const satisfies Record<keyof OversightCalls, OversightDomain>;

/** Calls that change something: each carries an idempotency key. */
export const OVERSIGHT_WRITES = [
  "startSignIn",
  "signOut",
  "saveLicencePlan",
  "planInspection",
  "sendRouteToPhone",
  "startVisit",
  "answerChecklistItem",
  "checkVisitPhoto",
  "recordFinding",
  "closeVisit",
  "setInspectorDeviceOffline",
  "decideCorrectiveAction",
  "addCorrectiveActionToCase",
  "issueCaseStep",
  "requestSafeguardingLead",
  "recordReportExport",
  "setReportStarred",
  "createRequest",
  "approveRequest",
  "declineRequest",
  "submitPortalReport",
  "askAssistant",
  "sendAssistantDraft",
  "remindWaitingAcademies",
] as const satisfies readonly (keyof OversightCalls)[];
