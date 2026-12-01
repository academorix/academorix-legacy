import type { EntityManager } from "@mikro-orm/postgresql";
import { newPublicId, tryFromPublicId } from "@academorix/db";
import { error as logError } from "encore.dev/log";
import { settings, support } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { coded } from "../../lib/errors";
import {
  reasonRule,
  requireOperatorStepUp,
  validOperatorReason,
  type ReasonRule,
} from "../../lib/operator-authority";
import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../lib/settings-client";
import {
  OPERATOR_FACTOR_REQUIRED,
  OPERATOR_ENROLMENT_INCOMPLETE,
  OPERATOR_SESSION_EXPIRED,
  OPERATOR_SESSION_LOCKED,
  operatorFactorPresent,
  operatorSessionBlock,
} from "../../lib/support-access";
import { ChangeRow } from "./entities";

/*
 * The one gate of the website's operator endpoints (same rules as support/authority.ts):
 *   READ   every operator (Operator Flag outside a session, a second factor on this sign-in, a live
 *          operator session), like the flag list and the platform banner: reading what the public
 *          site already shows needs no capability.
 *   WRITE  the roster capability `website` (read per call from support; anyone without it gets
 *          `not_found`), and for a write that changes what a visitor sees or the price book a fresh
 *          second factor (`operator_step_up_required`) asked AFTER the capability check.
 */

function requireOperator(a: AuthData): void {
  if (a.operator !== true || a.actingFor) throw coded.notFound("website_not_found", "not found");
  if (!operatorFactorPresent(a))
    throw coded.permissionDenied("operator_factor_not_satisfied", OPERATOR_FACTOR_REQUIRED);
  const block = operatorSessionBlock(a);
  if (block === "idle")
    throw coded.permissionDenied("operator_session_locked", OPERATOR_SESSION_LOCKED);
  if (block === "expired")
    throw coded.permissionDenied("operator_session_expired", OPERATOR_SESSION_EXPIRED);
  if (block === "enrol")
    throw coded.permissionDenied("operator_enrolment_incomplete", OPERATOR_ENROLMENT_INCOMPLETE);
}

export interface Operator {
  auth: AuthData;
  userId: string;
  /** Holds `website` (the editor's buttons show only then). */
  canEdit: boolean;
}

/** Any operator may read; `canEdit` says whether they hold `website`. */
export async function operatorToRead(): Promise<Operator> {
  const a = caller();
  requireOperator(a);
  await refreshReasonRule();
  const { capabilities } = await support.operatorCapabilities({ userId: a.userID });
  return { auth: a, userId: a.userID, canEdit: capabilities.includes("website") };
}

export async function operatorToWrite(opts: { stepUp?: boolean } = {}): Promise<Operator> {
  const o = await operatorToRead();
  if (!o.canEdit) throw coded.notFound("website_not_found", "not found");
  if (opts.stepUp) requireOperatorStepUp(o.auth);
  return o;
}

// The operator's typed reason follows the platform settings `ops.reason.minLength` / `.maxLength`
// (the rule is platform-wide, not per request). `operatorToRead` (every website operator endpoint
// goes through it first) refreshes it; the Settings client caches for a minute and an unreadable
// answer keeps the last rule, or 10 / 500 before the first read.
let ruleClient: Promise<SettingsClient> | null = null;
const getRuleClient = () =>
  (ruleClient ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "platform" }),
    }),
  ));
let liveRule: ReasonRule = reasonRule();

async function refreshReasonRule(): Promise<void> {
  try {
    const c = await getRuleClient();
    liveRule = reasonRule(
      await c.value(null, "ops.reason.minLength"),
      await c.value(null, "ops.reason.maxLength"),
    );
  } catch {
    /* keep the last rule */
  }
}

export const reasonOf = (reason: string | null | undefined): string =>
  validOperatorReason(reason, liveRule);

export interface ChangeRecord {
  subject: "promotion" | "status" | "provider" | "catalogue";
  key: string;
  id?: string | null;
  action: string;
  from?: string | null;
  to?: string | null;
  /** Field NAMES only (never copy, amounts or notes). */
  fields?: string[];
  version?: number | null;
  reason?: string | null;
}

/** The append-only history row, written in the same transaction as the change. */
export function addChange(em: EntityManager, userId: string, c: ChangeRecord): void {
  em.create(ChangeRow, {
    id: newPublicId("websiteChange") as never,
    subject: c.subject,
    subjectKey: c.key,
    // The row keeps the raw uuid; the entity's public id (`wpr_…`, `wcv_…`) is converted back.
    subjectId:
      ((c.id
        ? tryFromPublicId(c.subject === "catalogue" ? "catalogueVersion" : "websitePromotion", c.id)
        : null) as never) ?? null,
    action: c.action,
    fromState: c.from ?? null,
    toState: c.to ?? null,
    fields: c.fields ?? [],
    version: c.version ?? null,
    reason: c.reason ?? null,
    actorUserId: userId as never,
    at: new Date(),
  });
}

/**
 * The operator trail (support) as well: ids, states, field names, version numbers. The change is
 * committed, so a trail failure is logged, never thrown (the operator must not repeat the write).
 */
export async function trail(o: Operator, c: ChangeRecord): Promise<void> {
  const body = [
    `${c.subject} ${c.key}`,
    c.from || c.to ? `${c.from ?? "-"} -> ${c.to ?? "-"}` : null,
    c.version != null ? `version ${c.version}` : null,
    c.fields?.length ? `fields: ${c.fields.slice(0, 20).join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("; ");
  try {
    await support.recordOperatorAction(
      {
        tenantId: null,
        action: `website.${c.subject}_${c.action}`.replace(/[^a-z0-9_.]/g, "_"),
        body: body.slice(0, 1900),
        key: `website.${c.subject}`,
      },
      { authData: o.auth },
    );
  } catch (e) {
    logError("website: change not in the operator trail", {
      subject: c.subject,
      operator: o.userId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}
