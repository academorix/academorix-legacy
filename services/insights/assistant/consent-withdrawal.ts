import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { consentChanged, type ConsentChangedV1 } from "../../care/safety/events";
import { AiDraftRow } from "./entities";
import { getOrm } from "./orm";

/*
 * A guardian (or an adult athlete) withdrew Academorix AI for a child (C9, review F9): the stored
 * AI drafts about that athlete are deleted (their feedback goes with them, ON DELETE CASCADE), so
 * the asker can no longer read them back. A draft about a session that names the child cannot be
 * found by child; it goes with the 90-day purge. Nothing already sent to the provider is
 * recalled (DPIA). Idempotent: a redelivery deletes nothing.
 */
export async function onConsentChanged(msg: ConsentChangedV1): Promise<{ drafts: number }> {
  if (msg.version !== 1 || msg.kind !== "ai" || msg.granted) return { drafts: 0 };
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
