/*
 * Which screen the root layout renders in place of the stack (ACA-2928 wave 3, from `_layout.tsx`).
 *
 * The app's answer to an API that is down or in maintenance is always a FULL screen, never a blank
 * page, an error toast on every tab or the sign-in screen:
 *
 *   notConfigured   a staging / production build with no backend (CONFIG_ERROR)
 *   launch          fonts or the cold-start session read still loading: the launch screen stays up
 *   unreachable     the cold-start session read got no answer (no connection, a timeout, a 5xx, the
 *                   edge's 503 outage page; session-boot.function.ts): <SessionUnreachable>, Try
 *                   again, the token kept (ACA-2949)
 *   update          a build below the force-update version (spec 042, Requirement 1.4)
 *   maintenance     the remote config says maintenance (spec 042), or the edge's status file says
 *                   maintenance is under way (ACA-2938): <MaintenanceScreen>
 *   app             the stack
 *
 * The order is the root layout's, unchanged. Pure (no React or native import): unit-tested in node
 * (`root-screen.test.ts`); `src/app/_layout.tsx` renders it.
 */

import type { UpdateDecision } from "@academorix/api";

import type { Status } from "@/src/components/session/session";

import type { StatusView } from "./status-file.function";

/** What the root layout renders in place of the stack, or the stack itself (`app`). */
export type RootScreen =
  | { readonly kind: "notConfigured" }
  | { readonly kind: "launch" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "update" }
  | {
      readonly kind: "maintenance";
      /** The operator's message from the remote config; null shows the shared words. */
      readonly message: string | null;
      /** When maintenance is due to end (ISO), when the config or the status file says. */
      readonly until: string | null;
    }
  | { readonly kind: "app" };

/** What the root layout knows when it decides (the hooks' answers, nothing else). */
export interface RootScreenInput {
  /** Fonts loaded (or failed) and the session read settled. */
  readonly ready: boolean;
  /** The build has no backend configured (CONFIG_ERROR set). */
  readonly configError: boolean;
  /** The session provider's status. */
  readonly session: Status;
  /** `useConfigGate()`: the force-update decision and the remote config's maintenance. */
  readonly gate: {
    readonly decision: UpdateDecision;
    readonly maintenance: { readonly message: string | null; readonly until: string | null } | null;
  };
  /** `useStatusFile()`: what the edge's status file says to show. */
  readonly statusView: StatusView;
}

/** The screen the root renders (see the file header for the order). */
export function rootScreen(input: RootScreenInput): RootScreen {
  if (input.configError && input.ready) return { kind: "notConfigured" };
  if (!input.ready) return { kind: "launch" };
  if (input.session === "unreachable") return { kind: "unreachable" };
  if (input.gate.decision === "force") return { kind: "update" };
  if (input.gate.maintenance)
    return {
      kind: "maintenance",
      message: input.gate.maintenance.message,
      until: input.gate.maintenance.until,
    };
  if (input.statusView.kind === "maintenance")
    return { kind: "maintenance", message: null, until: input.statusView.until };
  return { kind: "app" };
}
