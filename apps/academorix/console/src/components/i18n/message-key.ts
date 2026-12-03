/**
 * The keys the console's `t()` takes (ADR 0084 section 10, ACA-3070).
 *
 * The shared catalogue's keys (`AcademorixMessageKey`), plus the words console modules moved into their own
 * locale namespaces (`src/modules/<m>/<id>.locale.ts`, `assets/lang/<locale>/<id>.json`), still read by their
 * old dotted keys: each namespace's English file under its declaration's `movedFrom` prefix. The console's
 * catalogue loader adds them back under the same keys (src/build/catalog-modules.plugin.ts). When a namespace
 * moves, its line here moves with it; the console wave replaces this with gen's typed `<namespace>::<path>` tree.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type enAccount from "../../../assets/lang/en/account.json";
import type enAssistant from "../../../assets/lang/en/assistant.json";
import type enBilling from "../../../assets/lang/en/billing.json";
import type enCareMedical from "../../../assets/lang/en/care.medical.json";
import type enCareSafety from "../../../assets/lang/en/care.safety.json";
import type enDocuments from "../../../assets/lang/en/documents.json";
import type enPeople from "../../../assets/lang/en/people.json";
import type enVideo from "../../../assets/lang/en/video.json";
import type enCommunity from "../../../assets/lang/en/community.json";
import type enOrganizationSso from "../../../assets/lang/en/organization.sso.json";
import type enSecurityConfirm from "../../../assets/lang/en/security.confirm.json";
import type enReportsExport from "../../../assets/lang/en/reports.export.json";
import type enMedicalReason from "../../../assets/lang/en/medical.reason.json";
import type enCareSuspended from "../../../assets/lang/en/care.suspended.json";
import type enAthletesList from "../../../assets/lang/en/athletes.list.json";
import type enShellDrawer from "../../../assets/lang/en/shell.drawer.json";
import type enMediaday from "../../../assets/lang/en/mediaday.json";
import type enDevelopmentAssessment from "../../../assets/lang/en/development.assessment.json";
import type enListsRows from "../../../assets/lang/en/lists.rows.json";
import type enHelpShell from "../../../assets/lang/en/help.shell.json";
import type enSupportOperator from "../../../assets/lang/en/support.operator.json";
import type enPaletteShell from "../../../assets/lang/en/palette.shell.json";

/** The dotted leaf paths of a namespace file nested by path, each under `P.`. */
export type NamespaceKeys<T, P extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${P}.${K}` : NamespaceKeys<T[K], `${P}.${K}`>;
}[keyof T & string];

/** Every key the console's `t()` accepts: the shared catalogue's and the moved module namespaces'. */
export type ConsoleMessageKey =
  | AcademorixMessageKey
  | NamespaceKeys<typeof enAccount, "auth.account">
  | NamespaceKeys<typeof enAssistant, "console.assistant">
  | NamespaceKeys<typeof enBilling, "console.billing">
  | NamespaceKeys<typeof enCareMedical, "console.care.medicalAccess">
  | NamespaceKeys<typeof enCareSafety, "console.care.safetyMap">
  | NamespaceKeys<typeof enDocuments, "console.documents">
  | NamespaceKeys<typeof enPeople, "console.people">
  | NamespaceKeys<typeof enVideo, "console.video">
  | NamespaceKeys<typeof enCommunity, "console.community">
  | NamespaceKeys<typeof enOrganizationSso, "console.settings.organization.ssoSetup">
  | NamespaceKeys<typeof enSecurityConfirm, "console.settings.stepUp">
  | NamespaceKeys<typeof enReportsExport, "console.reportsExport">
  | NamespaceKeys<typeof enMedicalReason, "console.medicalReason">
  | NamespaceKeys<typeof enCareSuspended, "console.care.suspended">
  | NamespaceKeys<typeof enAthletesList, "console.athletes.list">
  | NamespaceKeys<typeof enShellDrawer, "console.drawer.shell">
  | NamespaceKeys<typeof enMediaday, "console.mediaday">
  | NamespaceKeys<typeof enDevelopmentAssessment, "console.development.assessment">
  | NamespaceKeys<typeof enListsRows, "console.lists.rows">
  | NamespaceKeys<typeof enHelpShell, "console.helpShell">
  | NamespaceKeys<typeof enSupportOperator, "support.operator.continueSession">
  | NamespaceKeys<typeof enPaletteShell, "console.palette.shell">;
