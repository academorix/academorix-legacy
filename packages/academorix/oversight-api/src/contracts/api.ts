import type { AcademiesApi } from "./academies";
import type { CasesApi } from "./cases";
import type { EntitiesApi } from "./entities";
import type { InspectionsApi } from "./inspections";
import type { MapApi } from "./map";
import type { OverviewApi } from "./overview";
import type { OversightDemoApi, SessionApi } from "./session";

/** One switch per domain: `VITE_OVERSIGHT_DATA_<DOMAIN>=fixture|http`. */
export const OVERSIGHT_DOMAINS = [
  "session",
  "overview",
  "map",
  "entities",
  "academies",
  "inspections",
  "cases",
] as const;
export type OversightDomain = (typeof OVERSIGHT_DOMAINS)[number];
export type OversightDataSource = "fixture" | "http";

/** Every read and write of the product. Screens reach it only through the `./react` hooks. */
export interface OversightCalls
  extends SessionApi, OverviewApi, MapApi, EntitiesApi, AcademiesApi, InspectionsApi, CasesApi {}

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
  listCases: "cases",
  getCase: "cases",
  issueCaseStep: "cases",
} as const satisfies Record<keyof OversightCalls, OversightDomain>;

/** Calls that change something: each carries an idempotency key. */
export const OVERSIGHT_WRITES = [
  "startSignIn",
  "signOut",
  "saveLicencePlan",
  "planInspection",
  "issueCaseStep",
] as const satisfies readonly (keyof OversightCalls)[];
