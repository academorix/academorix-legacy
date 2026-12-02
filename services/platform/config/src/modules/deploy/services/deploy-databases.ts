import { SQLDatabase } from "encore.dev/storage/sqldb";

import { db } from "../../../database/database";
import {
  SQL_TABLE_PRESENT,
  SQL_VERSIONS,
  type DeployDatabase,
  type MigrationRow,
  type TablePresent,
} from "../functions/deploy-migrations";

/*
 * Every database of the app, for `GET /internal/deploy/migrations` (ACA-2851, deploy-guard.ts).
 * config reaches the others by name (`SQLDatabase.named`) for ONE purpose: the two constant
 * SELECTs over `public.schema_migrations` (SQL_TABLE_PRESENT, SQL_VERSIONS in
 * deploy-migrations.ts), with no parameters. Nothing else in config may use these handles:
 * `deploy-migrations.test.ts` holds this file to one entry per `new SQLDatabase("…")` under
 * services/ (a new database must be added here, a removed one dropped), to those two statements
 * only, and checks that only deploy-guard.ts imports it.
 *
 * Encore provisions access from the source and accepts a database only as a top-level literal
 * whose methods are called (never a value stored in an object), so every entry is written out,
 * sorted, as two closures.
 */
const activityDb = SQLDatabase.named("activity");
const aiDb = SQLDatabase.named("ai");
const assistantDb = SQLDatabase.named("assistant");
const attendanceDb = SQLDatabase.named("attendance");
const auditDb = SQLDatabase.named("audit");
const calendarSyncDb = SQLDatabase.named("calendar_sync");
const commerceDb = SQLDatabase.named("commerce");
const communityDb = SQLDatabase.named("community");
const competitionDb = SQLDatabase.named("competition");
const developmentDb = SQLDatabase.named("development");
const documentsDb = SQLDatabase.named("documents");
const facilitiesDb = SQLDatabase.named("facilities");
const filesDb = SQLDatabase.named("files");
const financeDb = SQLDatabase.named("finance");
const formsDb = SQLDatabase.named("forms");
const frontdeskDb = SQLDatabase.named("frontdesk");
const handshakeDb = SQLDatabase.named("handshake");
const iamDb = SQLDatabase.named("iam");
const identityDb = SQLDatabase.named("identity");
const marketingDb = SQLDatabase.named("marketing");
const mediadayDb = SQLDatabase.named("mediaday");
const medicalDb = SQLDatabase.named("medical");
const messagingDb = SQLDatabase.named("messaging");
const notificationsDb = SQLDatabase.named("notifications");
const ocrDb = SQLDatabase.named("ocr");
const onboardingDb = SQLDatabase.named("onboarding");
const oversightDb = SQLDatabase.named("oversight");
const payrollDb = SQLDatabase.named("payroll");
const peopleDb = SQLDatabase.named("people");
const personRegistryDb = SQLDatabase.named("person_registry");
const plannerDb = SQLDatabase.named("planner");
const reportsDb = SQLDatabase.named("reports");
const safetyDb = SQLDatabase.named("safety");
const schedulingDb = SQLDatabase.named("scheduling");
const settingsDb = SQLDatabase.named("settings");
const showcaseDb = SQLDatabase.named("showcase");
const structureDb = SQLDatabase.named("structure");
const studioDb = SQLDatabase.named("studio");
const supportDb = SQLDatabase.named("support");
const tenancyDb = SQLDatabase.named("tenancy");
const verificationDb = SQLDatabase.named("verification");
const videoAllowanceDb = SQLDatabase.named("video_allowance");
const videoAnalysisDb = SQLDatabase.named("video_analysis");
const walletDb = SQLDatabase.named("wallet");
const wearablesDb = SQLDatabase.named("wearables");
const webhooksDb = SQLDatabase.named("webhooks");
const websiteDb = SQLDatabase.named("website");
const workforceDb = SQLDatabase.named("workforce");

export const DEPLOY_DATABASES: readonly DeployDatabase[] = [
  {
    name: "activity",
    present: () => activityDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => activityDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "ai",
    present: () => aiDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => aiDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "assistant",
    present: () => assistantDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => assistantDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "attendance",
    present: () => attendanceDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => attendanceDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "audit",
    present: () => auditDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => auditDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "calendar_sync",
    present: () => calendarSyncDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => calendarSyncDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "commerce",
    present: () => commerceDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => commerceDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "community",
    present: () => communityDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => communityDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "competition",
    present: () => competitionDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => competitionDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "config",
    present: () => db.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => db.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "development",
    present: () => developmentDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => developmentDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "documents",
    present: () => documentsDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => documentsDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "facilities",
    present: () => facilitiesDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => facilitiesDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "files",
    present: () => filesDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => filesDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "finance",
    present: () => financeDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => financeDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "forms",
    present: () => formsDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => formsDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "frontdesk",
    present: () => frontdeskDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => frontdeskDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "handshake",
    present: () => handshakeDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => handshakeDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "iam",
    present: () => iamDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => iamDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "identity",
    present: () => identityDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => identityDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "marketing",
    present: () => marketingDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => marketingDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "mediaday",
    present: () => mediadayDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => mediadayDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "medical",
    present: () => medicalDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => medicalDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "messaging",
    present: () => messagingDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => messagingDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "notifications",
    present: () => notificationsDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => notificationsDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "ocr",
    present: () => ocrDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => ocrDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "onboarding",
    present: () => onboardingDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => onboardingDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "oversight",
    present: () => oversightDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => oversightDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "payroll",
    present: () => payrollDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => payrollDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "people",
    present: () => peopleDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => peopleDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "person_registry",
    present: () => personRegistryDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => personRegistryDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "planner",
    present: () => plannerDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => plannerDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "reports",
    present: () => reportsDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => reportsDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "safety",
    present: () => safetyDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => safetyDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "scheduling",
    present: () => schedulingDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => schedulingDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "settings",
    present: () => settingsDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => settingsDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "showcase",
    present: () => showcaseDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => showcaseDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "structure",
    present: () => structureDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => structureDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "studio",
    present: () => studioDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => studioDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "support",
    present: () => supportDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => supportDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "tenancy",
    present: () => tenancyDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => tenancyDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "verification",
    present: () => verificationDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => verificationDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "video_allowance",
    present: () => videoAllowanceDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => videoAllowanceDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "video_analysis",
    present: () => videoAnalysisDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => videoAnalysisDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "wallet",
    present: () => walletDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => walletDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "wearables",
    present: () => wearablesDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => wearablesDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "webhooks",
    present: () => webhooksDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => webhooksDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "website",
    present: () => websiteDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => websiteDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
  {
    name: "workforce",
    present: () => workforceDb.rawQueryRow<TablePresent>(SQL_TABLE_PRESENT),
    rows: () => workforceDb.rawQueryAll<MigrationRow>(SQL_VERSIONS),
  },
];
