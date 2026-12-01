import { confirmsPaper, type ConsentEntry } from "@academorix/domain";

import type { AuditInput } from "../../../../../../platform/service-kit/audit";

type AuditChanges = NonNullable<AuditInput["changes"]>;

/**
 * The audit details beside the decision itself: the basis a guardian's confirmation replaced (a
 * paper form or a legacy record, ACA-2584), the wording version, the paper form waiting for the
 * guardian (R2) that their "no" dismissed, and the guardian's decision an adult athlete's own first
 * decision superseded (CTO ruling, 28 Nov). Kinds, versions and ids only.
 */
export function consentChangeDetails(
  latest: Pick<ConsentEntry, "basis" | "textVersion" | "granted"> | null,
  textVersion: string | null,
  dismissedPaperFormId: string | null = null,
  supersededDecisionId: string | null = null,
): AuditChanges {
  const out: AuditChanges = [];
  if (supersededDecisionId)
    out.push({
      field: "supersedesGuardianDecision",
      before: null,
      after: supersededDecisionId,
      class: "public",
    });
  if (dismissedPaperFormId)
    out.push({
      field: "paperFormDismissed",
      before: null,
      after: dismissedPaperFormId,
      class: "public",
    });
  if (confirmsPaper(latest))
    out.push({ field: "basis", before: latest?.basis ?? null, after: "person", class: "public" });
  if (textVersion)
    out.push({
      field: "textVersion",
      before: latest?.textVersion ?? null,
      after: textVersion,
      class: "public",
    });
  return out;
}
