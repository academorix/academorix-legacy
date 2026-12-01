/**
 * The 2026-11 redesign's documents, by area. `../../local.ts` merges them over the earlier
 * snapshot: a document here replaces the earlier one of the same type and slug.
 */
import type { AnyDoc } from "../../schema";

import { DOCS as HOME } from "./home";
import { DOCS as PRICING } from "./pricing";
import { DOCS as FOUNDING } from "./founding";
import { DOCS as PLATFORM } from "./platform";
import { DOCS as TOURS_RUN } from "./tours-run";
import { DOCS as TOURS_GROW } from "./tours-grow";
import { DOCS as COACH_STUDIO } from "./coach-studio";
import { DOCS as ROLES } from "./roles";
import { DOCS as ORGS } from "./orgs";
import { DOCS as SPORTS } from "./sports";
import { DOCS as SAFETY } from "./safety";
import { DOCS as TRUST } from "./trust";
import { DOCS as AI } from "./ai";
import { DOCS as WHITE_LABEL } from "./white-label";
import { DOCS as COMPANY } from "./company";
import { DOCS as DEMO } from "./demo";
import { DOCS as APPS } from "./apps";
import { DOCS as LIBRARY } from "./library";
import { DOCS as FLOWS } from "./flows";
import { DOCS as MODULES } from "./modules";
import { DOCS as OVERSIGHT } from "./oversight";
import { DOCS as INTEGRATIONS } from "./integrations";
import { DOCS as ADDONS } from "./addons";
import { DOCS as CERTIFICATE_CHECK } from "./certificate-check";
import { DOCS as VERIFICATION } from "./verification";
import { DOCS as SEARCH } from "./search";
import { DOCS as APPS_STORE } from "./apps-store";
import { CHILD_SAFETY } from "../legal";

export const LAND_DOCS: AnyDoc[] = [
  ...HOME,
  ...PRICING,
  ...FOUNDING,
  ...PLATFORM,
  ...TOURS_RUN,
  ...TOURS_GROW,
  ...COACH_STUDIO,
  ...ROLES,
  ...ORGS,
  ...SPORTS,
  ...SAFETY,
  ...TRUST,
  ...AI,
  ...WHITE_LABEL,
  ...COMPANY,
  ...DEMO,
  ...APPS,
  ...LIBRARY,
  ...FLOWS,
  ...MODULES,
  ...OVERSIGHT,
  ...INTEGRATIONS,
  ...ADDONS,
  ...CERTIFICATE_CHECK,
  ...VERIFICATION,
  ...SEARCH,
  // ACA-2603: the Apps store home (apps.academorix.com), before the dataset has a copy.
  ...APPS_STORE,
  // ACA-971: the child safety standards (a legal draft) are served before the dataset has a copy,
  // so the URL entered in Play Console answers from the first deploy (redesign default 3).
  CHILD_SAFETY,
];
