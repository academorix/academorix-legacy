import { withTenant } from "@academorix/db";
import { FAMILY_CONSENT_KIND } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";

import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { AiDraftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * A guardian (or an adult athlete) withdrew Academorix AI for a child (C9, review F9): the stored
 * AI drafts about that athlete are deleted (their feedback goes with them, ON DELETE CASCADE), so
 * the asker can no longer read them back. A draft about a session that names the child cannot be
 * found by child; it goes with the 90-day purge. Nothing already sent to the provider is
 * recalled (DPIA). Idempotent: a redelivery deletes nothing. A withdrawal of the first-use family
 * consent (kind `data_processing`, owner decision of 27 Nov 2026) is a withdrawal of AI too.
 */
export async function onConsentChanged(msg: ConsentChangedV1): Promise<{ drafts: number }> {
  if (msg.version !== 1 || msg.granted) return { drafts: 0 };
  if (msg.kind !== "ai" && msg.kind !== FAMILY_CONSENT_KIND) return { drafts: 0 };
  const drafts = await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
    em.nativeDelete(AiDraftRow, { subjectKind: "athlete", subjectId: msg.athleteId }),
  );
  return { drafts };
}

export const _consentChanged = new Subscription(consentChanged, "assistant-ai-consent-withdrawn", {
  handler: async (msg) => {
    await onConsentChanged(msg);
  },
});
