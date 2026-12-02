/**
 * The 2026-11 redesign's documents, by area. `../../local.constant.ts` merges them over the earlier
 * snapshot: a document here replaces the earlier one of the same type and slug.
 */
import type { AnyDoc } from "../../schema";

import { DOCS as HOME } from "./home.constant";
import { DOCS as PRICING } from "./pricing.constant";
import { DOCS as FOUNDING } from "./founding.constant";
import { DOCS as PLATFORM } from "./platform.constant";
import { DOCS as TOURS_RUN } from "./tours-run.constant";
import { DOCS as TOURS_GROW } from "./tours-grow.constant";
import { DOCS as COACH_STUDIO } from "./coach-studio.constant";
import { DOCS as ROLES } from "./roles.constant";
import { DOCS as ORGS } from "./orgs.constant";
import { DOCS as SPORTS } from "./sports.constant";
import { DOCS as SAFETY } from "./safety.constant";
import { DOCS as TRUST } from "./trust.constant";
import { DOCS as AI } from "./ai.constant";
import { DOCS as WHITE_LABEL } from "./white-label.constant";
import { DOCS as COMPANY } from "./company.constant";
import { DOCS as DEMO } from "./demo.constant";
import { DOCS as APPS } from "./apps.constant";
import { DOCS as LIBRARY } from "./library.constant";
import { DOCS as FLOWS } from "./flows.constant";
import { DOCS as MODULES } from "./modules.constant";
import { DOCS as OVERSIGHT } from "./oversight.constant";
import { DOCS as INTEGRATIONS } from "./integrations.constant";
import { DOCS as ADDONS } from "./addons.constant";
import { DOCS as CERTIFICATE_CHECK } from "./certificate-check.constant";
import { DOCS as VERIFICATION } from "./verification.constant";
import { DOCS as SEARCH } from "./search.constant";
import { DOCS as APPS_STORE } from "./apps-store.constant";
import { CHILD_SAFETY } from "../legal.constant";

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
