// Academorix file contract:
// Purpose: operator reason function, part of the cases module.
// Boundary: what operator-reason.function declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { settings } from "~encore/clients";

import { coded } from "../../../../../../lib/errors";
import {
  reasonRule,
  validOperatorReason,
  type ReasonRule,
} from "../../../../../../lib/operator-authority";
import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../../../../../lib/settings-client";
import { reasonCarriesReference } from "../../../../requirement-domain";

/*
 * The operator's typed reason on the requirement writes (ACA-2444) follows the platform settings
 * `ops.reason.minLength` / `.maxLength`, like support's `operatorReason` and the website's
 * `reasonOf`. The Settings client caches for a minute; an unreadable answer keeps the last rule,
 * or 10 / 500 before the first read, and `reasonRule` re-applies the bounds (never below 10).
 */
let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "platform" }),
    }),
  ));
let liveRule: ReasonRule = reasonRule();

async function refreshRule(): Promise<ReasonRule> {
  try {
    const c = await getClient();
    liveRule = reasonRule(
      await c.value(null, "ops.reason.minLength"),
      await c.value(null, "ops.reason.maxLength"),
    );
  } catch {
    /* keep the last rule */
  }
  return liveRule;
}

/** The reason, trimmed, or `invalid_argument` (`operator_reason_must_be_characters`). */
export async function operatorReason(reason: string | null | undefined): Promise<string> {
  return validOperatorReason(reason, await refreshRule());
}

/**
 * The operator's reason, unchanged, or `invalid_argument` (`verification_reason_contains_reference`)
 * when it carries the requirement's reference (`reasonCarriesReference`): the reason goes into the
 * audit record and the operator trail, which never hold the value. Call it after the row is read
 * and before anything is written.
 */
export function reasonWithoutReference(
  reason: string,
  reference: string | null | undefined,
): string {
  if (reasonCarriesReference(reason, reference))
    throw coded.invalidArgument(
      "verification_reason_contains_reference",
      "the reason must not contain the reference",
    );
  return reason;
}
