import { TENANT_STATUS_FIELD } from "@academorix/domain";

import { isApiError } from "./errors";

/**
 * Closing an academy and its erasure (docs/policies/tenant-erasure.md) — `platform/tenancy`,
 * `platform/identity` (step-up) and the Operator Console's view (`platform/support`).
 *
 * The owner closes from Settings → Data & privacy with a fresh second factor (`stepUp`, a code
 * from their authenticator app, valid 10 minutes) and the academy's name typed exactly. The
 * academy is then `closing` for 30 days: read-only, exports available, cancellable by whoever
 * started it. After that every service erases its data; financial records are kept anonymised
 * for the statutory period, safeguarding cases sealed, the audit log until its retention.
 */

export type AcademyClosureSource = "owner" | "operator";

export interface AcademyClosureState {
  /** active | setup | suspended | closing */
  status: string;
  closingAt: string | null;
  /** When erasure starts (closingAt + 30 days). */
  eraseAfter: string | null;
  source: AcademyClosureSource | null;
}

export interface AcademyClosure extends AcademyClosureState {
  /** What the owner types to confirm. */
  academyName: string;
  /** The server's answer: the caller may close the academy. */
  canClose: boolean;
  /** The server's answer: the caller may cancel this closure. */
  canCancel: boolean;
  /** Support's reason for an operator closure (owners / admins only). */
  reason: string | null;
}

export interface StepUpResult {
  /** ISO time until which this session counts as freshly verified. */
  freshUntil: string;
}

export interface OperatorErasureStep {
  service: string;
  /** done | kept | blocked */
  status: string;
  deleted: number;
  anonymised: number;
  keptTables: readonly string[];
  retainedTables: readonly string[];
  keptUntil: string | null;
  reportedAt: string;
}

/** A closing / erasing / erased academy in the Operator Console. No person's data. */
export interface OperatorErasure {
  tenantId: string;
  name: string;
  /** closing | erasing | erased */
  status: string;
  source: string | null;
  closingAt: string | null;
  eraseAfter: string | null;
  erasingAt: string | null;
  erasedAt: string | null;
  steps: readonly OperatorErasureStep[];
  waitingFor: readonly string[];
}

export interface DataLifecycleApi {
  /** `GET /tenancy/closure` — the active academy's closure state (any member). */
  academyClosure(): Promise<AcademyClosure>;
  /** `POST /tenancy/close` — the owner, after `stepUp`, with the academy's name typed. */
  closeAcademy(input: { idempotencyKey: string; academyName: string }): Promise<AcademyClosureState>;
  /** `POST /tenancy/close/cancel` — the owner, for a closure the owner started. */
  cancelAcademyClosure(input: { idempotencyKey: string }): Promise<AcademyClosureState>;
  /** `POST /identity/me/step-up` — a code from the member's authenticator app. */
  stepUp(input: { code: string }): Promise<StepUpResult>;
  /** `GET /support/operator/erasures` — Operator Console. */
  operatorErasures(): Promise<readonly OperatorErasure[]>;
  /** `POST /support/operator/tenants/:tenantId/close` — Operator Console, with a reason. */
  operatorCloseAcademy(input: {
    idempotencyKey: string;
    tenantId: string;
    reason: string;
  }): Promise<{ status: string; eraseAfter: string | null }>;
  /** `POST /support/operator/tenants/:tenantId/close/cancel` — Operator Console, with a reason. */
  operatorCancelAcademyClosure(input: {
    idempotencyKey: string;
    tenantId: string;
    reason: string;
  }): Promise<{ status: string; eraseAfter: string | null }>;
}

/** A write refused because the academy is closing (read-only for its grace period). */
export function isAcademyClosingError(e: unknown): boolean {
  return (
    isApiError(e, "failed_precondition") && e.details.some((d) => d.field === TENANT_STATUS_FIELD)
  );
}

/** Closing was refused for want of a fresh second factor: ask for a code, then retry. */
export function isStepUpRequiredError(e: unknown): boolean {
  return isApiError(e, "permission_denied") && e.details.some((d) => d.field === "step_up");
}
