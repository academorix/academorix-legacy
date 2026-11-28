import { confirmsPaper, type ConsentEntry } from "@academorix/domain";

import type { AuditInput } from "../../lib/audit";

type AuditChanges = NonNullable<AuditInput["changes"]>;

/**
 * The audit details beside the decision itself: the basis a guardian's confirmation replaced (a
 * paper form or a legacy record, ACA-2584) and the wording version. Kinds and versions only.
 */
export function consentChangeDetails(
  latest: Pick<ConsentEntry, "basis" | "textVersion" | "granted"> | null,
  textVersion: string | null,
): AuditChanges {
  const out: AuditChanges = [];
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
