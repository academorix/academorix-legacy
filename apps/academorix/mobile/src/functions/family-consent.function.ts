import { familyConsentStepMode, type FamilyConsentStatusView } from "@academorix/domain";

/*
 * First-use family consent on the phone (owner decision of 27 Nov 2026, FIG-88). Pure rules for
 * when the app sends a parent or guardian to the consent step (`/family-consent`). The decision is
 * the server's (`GET /safety/family-consent`: `blocking`, `canRecord`), never recomputed here
 * (AGENTS rule 5); these only say which screens the step may cover.
 */

/** The consent step's route. */
export const FAMILY_CONSENT_ROUTE = "/family-consent";

/**
 * Screens the step never covers: the step itself, what must open before it in the first run
 * (choosing the academy and the profile, a required security step, a suspended academy), and the
 * signed-out screens. Everything else waits behind the step.
 */
export const FAMILY_CONSENT_OPEN_ROUTES: readonly string[] = [
  FAMILY_CONSENT_ROUTE,
  "/switch-academy",
  "/switch-profile",
  "/security/required",
  "/security/passkeys",
  "/security/two-factor",
  "/security/backup-codes",
  "/suspended",
  "/sign-in",
  "/welcome",
  "/magic-link",
  "/support/enter",
  "/coming-soon",
];

const isOpen = (pathname: string) =>
  FAMILY_CONSENT_OPEN_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));

/**
 * Should the app send the member to the consent step from `pathname`? Yes while the server says
 * the step blocks (first answer, or a new version), except on the screens above. While the academy
 * is read-only no answer can be recorded: the step explains once per app run, then lets the
 * guardian go on (the gated features stay off on the server). A missing answer (loading, a failed
 * read) never holds anyone: the server keeps the gated features off on its own.
 */
export function needsFamilyConsentStep(
  status: Pick<FamilyConsentStatusView, "state" | "blocking" | "canRecord"> | undefined,
  pathname: string,
  readOnlySeen: boolean,
): boolean {
  if (!status || isOpen(pathname)) return false;
  const mode = familyConsentStepMode(status);
  if (mode === "first" || mode === "again") return true;
  return mode === "read_only" && !readOnlySeen;
}

let readOnlySeenThisRun = false;

/** "Continue for now" on a read-only academy: not asked again until the app starts again. */
export function markFamilyConsentReadOnlySeen(): void {
  readOnlySeenThisRun = true;
}

export const familyConsentReadOnlySeen = (): boolean => readOnlySeenThisRun;
