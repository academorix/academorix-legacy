import { toPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import {
  AiDraftRow,
  AiFeedbackRow,
  AssistantApprovalSetRow,
  AssistantBriefRunRow,
  AssistantBriefScheduleRow,
  AssistantChannelConsentRow,
  AssistantChannelLinkRow,
  AssistantConnectorGrantRow,
  AssistantSavedGuideRow,
  AssistantMessageRow,
  AssistantOutsideApprovalRow,
  AssistantRequestRow,
  AssistantThreadRow,
  AssistantWaitlistRow,
  AssistantWorkflowOptInRow,
  AssistantWorkflowRunRow,
  MatchReportRow,
} from "../../../database/entities/entities";
import { forgetPendingLink } from "../../ai_consent/functions/channels/link-pending";
import { pruneRoutes } from "../../ai_consent/functions/channels/link-routes";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8): delete what they typed or
 * asked for in every academy — saved chat prompts, the assistant waitlist entry, their saved
 * conversations (threads and their messages), their AI drafts and the feedback on them,
 * feedback they gave, their scheduled-workflow opt-ins and run records, and the consents they
 * gave outside assistants (connector grants), their approval controls in chat apps (ACA-2724),
 * their morning brief schedule and run records (ACA-2736), their chat channel links and channel
 * consent records (ACA-2755) with the links' routes and a link they were confirming (ACA-2718),
 * the approvals outside assistants asked them for (ACA-2723), and the
 * match report drafts they made that no coach
 * approved (an approved report is the academy's record families read; it keeps ids only for who
 * made and approved it, and goes with its own retention). Idempotent (a redelivery deletes
 * nothing).
 */
export async function onAccountErased(msg: AccountErasedV1): Promise<{
  prompts: number;
  drafts: number;
  feedback: number;
  waitlist: number;
  threads: number;
  workflows: number;
  connectors: number;
  approvals: number;
  briefs: number;
  channels: number;
}> {
  const orm = await getOrm();
  const tenants = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  const out = {
    prompts: 0,
    drafts: 0,
    feedback: 0,
    waitlist: 0,
    threads: 0,
    workflows: 0,
    connectors: 0,
    approvals: 0,
    briefs: 0,
    channels: 0,
  };
  // A link they were confirming (ACA-2718): the pending code goes before any academy is visited.
  await forgetPendingLink(msg.userId);
  for (const t of tenants) {
    const tenantID = toPublicId("tenant", t.tenant_id);
    try {
      await withTenant(orm, { tenantID }, async (em) => {
        out.prompts += await em.nativeDelete(AssistantRequestRow, { userId: msg.userId });
        out.waitlist += await em.nativeDelete(AssistantWaitlistRow, { userId: msg.userId });
        // Their conversations: messages first, then the threads (messages would cascade anyway).
        await em.nativeDelete(AssistantMessageRow, { userId: msg.userId });
        out.threads += await em.nativeDelete(AssistantThreadRow, { userId: msg.userId });
        out.feedback += await em.nativeDelete(AiFeedbackRow, { actorId: msg.userId });
        // Their workflow opt-ins and run records (nothing runs for them again).
        out.workflows += await em.nativeDelete(AssistantWorkflowOptInRow, { userId: msg.userId });
        await em.nativeDelete(AssistantWorkflowRunRow, { subjectId: msg.userId });
        // Their outside assistant consents (no app keeps a working token).
        out.connectors += await em.nativeDelete(AssistantConnectorGrantRow, { userId: msg.userId });
        // Their approval controls in chat apps (hashes and, while open, a preview).
        out.approvals += await em.nativeDelete(AssistantApprovalSetRow, { userId: msg.userId });
        // Their morning brief: the schedule (nothing runs for them again) and the run records.
        out.briefs += await em.nativeDelete(AssistantBriefScheduleRow, { userId: msg.userId });
        await em.nativeDelete(AssistantBriefRunRow, { userId: msg.userId });
        // Their chat channel links and the consent records of their channel switches (ACA-2755).
        out.channels += await em.nativeDelete(AssistantChannelLinkRow, { userId: msg.userId });
        await em.nativeDelete(AssistantChannelConsentRow, { userId: msg.userId });
        // The approvals they were asked for by outside assistants (ACA-2723).
        await em.nativeDelete(AssistantOutsideApprovalRow, { userId: msg.userId });
        // Their links' routes (ACA-2718): no chat routes to an erased account.
        await pruneRoutes(em, tenantID);
        // Guides they saved stay with the academy (no personal data in them); their name goes.
        await em.nativeUpdate(
          AssistantSavedGuideRow,
          { createdBy: msg.userId },
          { createdBy: null },
        );
        // Their drafts go with the feedback on them (ON DELETE CASCADE).
        out.drafts += await em.nativeDelete(AiDraftRow, { askerId: msg.userId });
        // The match report copies of their drafts that were never approved.
        out.drafts += await em.nativeDelete(MatchReportRow, {
          createdBy: msg.userId,
          status: { $in: ["draft", "discarded"] },
        });
      });
    } catch (e) {
      logError("assistant member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e; // at-least-once: redeliver rather than keep the member's text
    }
  }
  return out;
}

export const _accountErased = new Subscription(accountErased, "assistant-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("assistant-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
