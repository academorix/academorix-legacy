import type { Me } from "@academorix/domain";
import {
  CONSOLE_RESOURCE_POLICIES,
  createConsoleAccessControl,
  type AcademorixPermission,
} from "@academorix/access";
import type { ResourcePolicy } from "@academorix/iam/refine";
import type { AccessControlProvider, CanParams, CanReturnType } from "@refinedev/core";

import { availableIn, type ModuleId } from "../nav";

/*
 * The console's `can()` — @academorix/iam's Refine adapter over the session's grants
 * (`Me.grants` plus the console role). The resource → permission map lives in
 * `@academorix/iam` (CONSOLE_RESOURCE_POLICIES); its parity test pins every decision the
 * old hand-written role matrix made. It only mirrors what the server enforces so buttons
 * can gate themselves; every write is still authorised by the API (`permission_denied`).
 *
 * Reads: any console role (tenant settings: owners and admins). Writes: per resource. A
 * resource whose write API hasn't shipped answers `can: false` with "Available in M#".
 */

const moduleLater = (m: string) => availableIn(m as ModuleId);

export function policyFor(
  resource: string | undefined,
): ResourcePolicy<AcademorixPermission> | undefined {
  return resource ? CONSOLE_RESOURCE_POLICIES[resource] : undefined;
}

/** One decision, synchronously (tests and non-Refine callers). */
export function decide(
  me: Pick<Me, "user" | "grants" | "consoleRole"> | null,
  params: CanParams,
): CanReturnType {
  return createConsoleAccessControl({ getMe: () => me, moduleLater }).decide(params);
}

export function createAccessControlProvider(getMe: () => Me | null): AccessControlProvider {
  const ac = createConsoleAccessControl({ getMe, moduleLater });
  return { can: (params) => ac.can(params), options: ac.options };
}
