/**
 * Assistant — services/academorix/assistant (capabilities, saved prompts, saved conversations) and services/platform/ai (the engine's
 * settings); apps/academorix/docs/src/internal/adr/0007-ai-engine.md. The chat stream is `assistant-chat.ts` (Realtime).
 * Safeguarding / medical kinds are refused server-side too.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const ASSISTANT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  assistantRun: {
    service: "assistant",
    endpoint: "POST /assistant/run",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.assistantRun({
          idempotencyKey: i.idempotencyKey,
          capability: i.capability,
          locale: i.locale,
          ...(i.subjectId !== undefined ? { subjectId: i.subjectId } : {}),
          ...(i.text !== undefined ? { text: i.text } : {}),
          ...(i.targetLocale !== undefined ? { targetLocale: i.targetLocale } : {}),
          ...(i.enrollmentId !== undefined ? { enrollmentId: i.enrollmentId } : {}),
          ...(i.subjectKind !== undefined ? { subjectKind: i.subjectKind } : {}),
        }),
      ),
  },
  assistantAvailability: {
    service: "assistant",
    endpoint: "GET /assistant/availability",
    impl: (c) => () => wire(c.enc.assistant.assistantAvailability()),
  },
  aiSettings: {
    service: "ai",
    endpoint: "GET /ai/settings",
    impl: (c) => () => wire(c.enc.ai.aiSettings()),
  },
  updateAiSettings: {
    service: "ai",
    endpoint: "PUT /ai/settings",
    impl: (c) => (i) => wire(c.enc.ai.updateAiSettings(i)),
  },
  aiQualityModes: {
    service: "ai",
    endpoint: "GET /ai/quality-modes",
    impl: (c) => () => wire(c.enc.ai.aiQualityModes()),
  },
  updateAiQualityModes: {
    service: "ai",
    endpoint: "PUT /ai/quality-modes",
    impl: (c) => (i) => wire(c.enc.ai.updateAiQualityModes(i)),
  },
  myAssistantJobs: {
    service: "assistant",
    endpoint: "GET /assistant/jobs",
    impl: (c) => () => wire(c.enc.assistant.myAssistantJobs()),
  },
  checkAiProvider: {
    service: "ai",
    endpoint: "POST /ai/settings/check",
    impl: (c) => (i) => wire(c.enc.ai.checkAiProvider(i)),
  },
  // Operator-only, tagged operator-system in ai, so it is reachable outside a support session.
  aiProviderHealth: {
    service: "ai",
    endpoint: "GET /ai/operator/providers",
    impl: (c) => () => wire(c.enc.ai.providerHealthLines()),
  },
  myAiCredits: {
    service: "ai",
    endpoint: "GET /ai/credits/me",
    impl: (c) => () => wire(c.enc.ai.myAiCredits()),
  },
  academyAiCredits: {
    service: "ai",
    endpoint: "GET /ai/credits/academy",
    impl: (c) => () => wire(c.enc.ai.academyAiCredits()),
  },
  // ACA-2751: usage by channel and outside assistants; the server checks who may see the academy.
  myAiChannelUsage: {
    service: "ai",
    endpoint: "GET /ai/usage/channels/me",
    impl: (c) => () => wire(c.enc.ai.myAiChannelUsage()),
  },
  academyAiChannelUsage: {
    service: "ai",
    endpoint: "GET /ai/usage/channels/academy",
    impl: (c) => () => wire(c.enc.ai.academyAiChannelUsage()),
  },
  aiAllowances: {
    service: "ai",
    endpoint: "GET /ai/allowances",
    impl: (c) => () => wire(c.enc.ai.aiAllowances()),
  },
  setMemberAiCap: {
    service: "ai",
    endpoint: "PUT /ai/credits/member-caps/:userId",
    impl: (c) => (i) =>
      wire(c.enc.ai.setMemberAiCap(i.userId, { idempotencyKey: i.idempotencyKey, cap: i.cap })),
  },
  // The operator app's AI views are served by support (a tenant service answers an operator
  // not_found outside a support session); the owning services re-check the operator.
  aiOperatorSpend: {
    service: "support",
    endpoint: "GET /support/operator/ai/spend",
    impl: (c) => (q) =>
      wire(c.enc.support.operatorAiSpend(q?.months !== undefined ? { months: q.months } : {})),
  },
  assistantOperatorFeedback: {
    service: "support",
    endpoint: "GET /support/operator/ai/feedback",
    impl: (c) => (q) =>
      wire(c.enc.support.operatorAiFeedback(q?.days !== undefined ? { days: q.days } : {})),
  },
  operatorTicketAiTriage: {
    service: "support",
    endpoint: "POST /support/operator/tickets/:id/ai-triage",
    impl: (c) => (i) => wire(c.enc.support.operatorTicketAiTriage(i.id)),
  },
  operatorAcademyAiHealth: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/ai-health",
    impl: (c) => (i) => wire(c.enc.support.operatorAcademyAiHealth(i.id)),
  },
  operatorAssistant: {
    service: "support",
    endpoint: "POST /support/operator/assistant",
    impl: (c) => (i) =>
      wire(
        c.enc.support.operatorAssistant({
          question: i.question,
          ...(i.academyId !== undefined ? { academyId: i.academyId } : {}),
          ...(i.previous !== undefined
            ? { previous: { question: i.previous.question, reply: i.previous.reply } }
            : {}),
        }),
      ),
  },
  assistantInterest: {
    service: "assistant",
    endpoint: "POST /assistant/interest",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.assistantInterest({
          idempotencyKey: i.idempotencyKey,
          context: {
            route: i.context.route,
            ...(i.context.kind !== undefined ? { kind: i.context.kind } : {}),
            ...(i.context.recordId !== undefined ? { recordId: i.context.recordId } : {}),
          },
          ...(i.prompt !== undefined ? { prompt: i.prompt } : {}),
          ...(i.assistant !== undefined ? { assistant: i.assistant } : {}),
          notify: i.notify,
        }),
      ),
  },
  assistantWaitlist: {
    service: "assistant",
    endpoint: "GET /assistant/waitlist",
    impl: (c) => () => wire(c.enc.assistant.assistantWaitlist()),
  },
  assistantRequests: {
    service: "assistant",
    endpoint: "GET /assistant/requests",
    impl: (c) => async (q) =>
      wire(
        (await c.enc.assistant.assistantRequests(q?.limit !== undefined ? { limit: q.limit } : {}))
          .requests,
      ),
  },
  assistantThreads: {
    service: "assistant",
    endpoint: "GET /assistant/threads",
    impl: (c) => (q) =>
      wire(
        c.enc.assistant.assistantThreads({
          ...(q?.limit !== undefined ? { limit: q.limit } : {}),
          ...(q?.before !== undefined ? { before: q.before } : {}),
        }),
      ),
  },
  assistantThread: {
    service: "assistant",
    endpoint: "GET /assistant/threads/:id",
    impl: (c) => (id) => wire(c.enc.assistant.assistantThread(id)),
  },
  renameAssistantThread: {
    service: "assistant",
    endpoint: "PATCH /assistant/threads/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.renameAssistantThread(i.id, {
          idempotencyKey: i.idempotencyKey,
          title: i.title,
        }),
      ),
  },
  deleteAssistantThread: {
    service: "assistant",
    endpoint: "DELETE /assistant/threads/:id",
    impl: (c) => (i) =>
      wire(c.enc.assistant.deleteAssistantThread(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  assistantWorkflows: {
    service: "assistant",
    endpoint: "GET /assistant/workflows",
    impl: (c) => () => wire(c.enc.assistant.assistantWorkflows()),
  },
  setAssistantWorkflow: {
    service: "assistant",
    endpoint: "PUT /assistant/workflows/:kind",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAssistantWorkflow(i.kind, {
          idempotencyKey: i.idempotencyKey,
          optedIn: i.optedIn,
          ...(i.locale !== undefined ? { locale: i.locale } : {}),
        }),
      ),
  },
  assistantTermDrafts: {
    service: "assistant",
    endpoint: "GET /assistant/term-drafts",
    impl: (c) => (q) =>
      wire(
        c.enc.assistant.assistantTermDrafts({
          ...(q?.athleteId !== undefined ? { athleteId: q.athleteId } : {}),
          ...(q?.termKey !== undefined ? { termKey: q.termKey } : {}),
        }),
      ),
  },
  editAssistantTermDraft: {
    service: "assistant",
    endpoint: "PUT /assistant/term-drafts/:id/text",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.editAssistantTermDraft(i.id, {
          idempotencyKey: i.idempotencyKey,
          text: i.text,
        }),
      ),
  },
  setAssistantTermDraftStatus: {
    service: "assistant",
    endpoint: "PUT /assistant/term-drafts/:id/status",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAssistantTermDraftStatus(i.id, {
          idempotencyKey: i.idempotencyKey,
          status: i.status,
        }),
      ),
  },
  shareAssistantTermDraft: {
    service: "assistant",
    endpoint: "POST /assistant/term-drafts/:id/share",
    impl: (c) => (i) =>
      wire(c.enc.assistant.shareAssistantTermDraft(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  sidekickSettings: {
    service: "assistant",
    endpoint: "GET /assistant/sidekick",
    impl: (c) => () => wire(c.enc.assistant.sidekickSettings()),
  },
  setAiPreferences: {
    service: "assistant",
    endpoint: "PUT /assistant/preferences",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAiPreferences({
          idempotencyKey: i.idempotencyKey,
          ...(i.tone !== undefined ? { tone: i.tone } : {}),
          ...(i.length !== undefined ? { length: i.length } : {}),
          ...(i.language !== undefined ? { language: i.language } : {}),
          ...(i.dictation !== undefined ? { dictation: i.dictation } : {}),
          ...(i.suggestHints !== undefined ? { suggestHints: i.suggestHints } : {}),
        }),
      ),
  },
  aiHints: {
    service: "assistant",
    endpoint: "GET /assistant/hints",
    impl: (c) => () => wire(c.enc.assistant.aiHints()),
  },
  aiHintShown: {
    service: "assistant",
    endpoint: "POST /assistant/hints/:kind/shown",
    impl: (c) => (i) =>
      wire(c.enc.assistant.aiHintShown(i.kind, { idempotencyKey: i.idempotencyKey })),
  },
  aiHintUsed: {
    service: "assistant",
    endpoint: "POST /assistant/hints/:kind/used",
    impl: (c) => (i) =>
      wire(c.enc.assistant.aiHintUsed(i.kind, { idempotencyKey: i.idempotencyKey })),
  },
  aiHintDismissed: {
    service: "assistant",
    endpoint: "POST /assistant/hints/:kind/dismissed",
    impl: (c) => (i) =>
      wire(c.enc.assistant.aiHintDismissed(i.kind, { idempotencyKey: i.idempotencyKey })),
  },
  resetAiHints: {
    service: "assistant",
    endpoint: "POST /assistant/hints/reset",
    impl: (c) => (i) => wire(c.enc.assistant.resetAiHints({ idempotencyKey: i.idempotencyKey })),
  },
  aiPermissions: {
    service: "assistant",
    endpoint: "GET /assistant/permissions",
    impl: (c) => () => wire(c.enc.assistant.aiPermissions()),
  },
  setAiPermissions: {
    service: "assistant",
    endpoint: "PUT /assistant/permissions",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAiPermissions({
          idempotencyKey: i.idempotencyKey,
          preset: i.preset,
          ...(i.custom !== undefined ? { custom: i.custom as Record<string, boolean> } : {}),
        }),
      ),
  },
  academyAiFeatures: {
    service: "assistant",
    endpoint: "GET /assistant/academy-features",
    impl: (c) => () => wire(c.enc.assistant.academyAiFeatures()),
  },
  setAcademyAiFeatures: {
    service: "assistant",
    endpoint: "PUT /assistant/academy-features",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAcademyAiFeatures({
          idempotencyKey: i.idempotencyKey,
          features: i.features,
        }),
      ),
  },
  connectorConsent: {
    service: "assistant",
    endpoint: "GET /assistant/connectors/consent",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.connectorConsent({
          client: i.client,
          ...(i.name !== undefined ? { name: i.name } : {}),
          ...(i.catalogue !== undefined ? { catalogue: i.catalogue } : {}),
        }),
      ),
  },
  createConnectorGrant: {
    service: "assistant",
    endpoint: "POST /assistant/connectors/grants",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.createConnectorGrant({
          idempotencyKey: i.idempotencyKey,
          clientId: i.clientId,
          ...(i.clientName !== undefined ? { clientName: i.clientName } : {}),
          scopes: [...i.scopes],
          ...(i.catalogue !== undefined ? { catalogue: i.catalogue } : {}),
        }),
      ),
  },
  connectorGrants: {
    service: "assistant",
    endpoint: "GET /assistant/connectors/grants",
    impl: (c) => () => wire(c.enc.assistant.connectorGrants()),
  },
  revokeConnectorGrant: {
    service: "assistant",
    endpoint: "DELETE /assistant/connectors/grants/:id",
    impl: (c) => (i) => wire(c.enc.assistant.revokeConnectorGrant(i.id)),
  },
  aiDataFlow: {
    service: "assistant",
    endpoint: "GET /assistant/ai/data-flow",
    impl: (c) => () => wire(c.enc.assistant.aiDataFlowView()),
  },
  recordAiChannelProvider: {
    service: "assistant",
    endpoint: "POST /assistant/ai/channel-providers",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.recordAiChannelProvider({
          idempotencyKey: i.idempotencyKey,
          channel: i.channel,
        }),
      ),
  },
  removeAiChannelProvider: {
    service: "assistant",
    endpoint: "DELETE /assistant/ai/channel-providers/:channel",
    impl: (c) => (i) => wire(c.enc.assistant.removeAiChannelProvider(i.channel)),
  },
  aiPolicy: {
    service: "assistant",
    endpoint: "GET /assistant/ai/policy",
    impl: (c) => () => wire(c.enc.assistant.aiPolicy()),
  },
  setAiPolicy: {
    service: "assistant",
    endpoint: "PUT /assistant/ai/policy",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAiPolicy({
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          policy: i.policy,
        }),
      ),
  },
  aiConnectOptions: {
    service: "assistant",
    endpoint: "GET /assistant/ai/connect-options",
    impl: (c) => () => wire(c.enc.assistant.aiConnectOptions()),
  },
  aiPolicyCeiling: {
    service: "assistant",
    endpoint: "GET /assistant/ai/organizations/:accountId/ceiling",
    impl: (c) => (i) => wire(c.enc.assistant.aiPolicyCeiling(i.accountId)),
  },
  setAiPolicyCeiling: {
    service: "assistant",
    endpoint: "PUT /assistant/ai/organizations/:accountId/ceiling",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAiPolicyCeiling(i.accountId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          ceiling: i.ceiling,
        }),
      ),
  },
  aiChannelConsents: {
    service: "assistant",
    endpoint: "GET /assistant/ai/channel-consents",
    impl: (c) => () => wire(c.enc.assistant.aiChannelConsents()),
  },
  setAiChannelConsent: {
    service: "assistant",
    endpoint: "PUT /assistant/ai/channel-consents/:channel",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.setAiChannelConsent(i.channel, {
          idempotencyKey: i.idempotencyKey,
          on: i.on,
        }),
      ),
  },
  unlinkAiChannel: {
    service: "assistant",
    endpoint: "DELETE /assistant/ai/channel-consents/:channel/link",
    impl: (c) => (i) => wire(c.enc.assistant.unlinkAiChannel(i.channel)),
  },
  connectorStaffSwitch: {
    service: "assistant",
    endpoint: "GET /assistant/connectors/staff-switch",
    impl: (c) => () => wire(c.enc.assistant.connectorStaffSwitch()),
  },
  setConnectorStaffSwitch: {
    service: "assistant",
    endpoint: "PUT /assistant/connectors/staff-switch",
    impl: (c) => (i) =>
      wire(c.enc.assistant.setConnectorStaffSwitch({ idempotencyKey: i.idempotencyKey, on: i.on })),
  },
  outsideApprovals: {
    service: "assistant",
    endpoint: "GET /assistant/approvals/requests",
    impl: (c) => () => wire(c.enc.assistant.outsideApprovals()),
  },
  outsideApproval: {
    service: "assistant",
    endpoint: "GET /assistant/approvals/requests/:id",
    impl: (c) => (i) => wire(c.enc.assistant.outsideApproval(i.id)),
  },
  approveOutsideApproval: {
    service: "assistant",
    endpoint: "POST /assistant/approvals/requests/:id/approve",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.approveOutsideApproval(i.id, {
          previewHash: i.previewHash,
          ...(i.via !== undefined ? { via: i.via } : {}),
        }),
      ),
  },
  declineOutsideApproval: {
    service: "assistant",
    endpoint: "POST /assistant/approvals/requests/:id/decline",
    impl: (c) => (i) =>
      wire(c.enc.assistant.declineOutsideApproval(i.id, i.via !== undefined ? { via: i.via } : {})),
  },
  // Linking a chat and Connected apps (ACA-2718): the token travels in the body, never a path.
  channelLinkRequest: {
    service: "assistant",
    endpoint: "POST /assistant/channel-links/requests/view",
    impl: (c) => (i) => wire(c.enc.assistant.viewChannelLinkRequest({ token: i.token })),
  },
  confirmChannelLinkRequest: {
    service: "assistant",
    endpoint: "POST /assistant/channel-links/requests/confirm",
    impl: (c) => (i) => wire(c.enc.assistant.confirmChannelLinkRequest({ token: i.token })),
  },
  channelLinks: {
    service: "assistant",
    endpoint: "GET /assistant/channel-links",
    impl: (c) => () => wire(c.enc.assistant.channelLinks()),
  },
  revokeChannelLink: {
    service: "assistant",
    endpoint: "DELETE /assistant/channel-links/:id",
    impl: (c) => (i) => wire(c.enc.assistant.revokeChannelLink(i.id)),
  },
  moveChannelLink: {
    service: "assistant",
    endpoint: "POST /assistant/channel-links/move-here/:channel",
    impl: (c) => (i) => wire(c.enc.assistant.moveChannelLink(i.channel)),
  },
  startChannelLink: {
    service: "assistant",
    endpoint: "POST /assistant/channel-links/starts",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.startChannelLink({
          channel: i.channel,
          ...(i.locale === undefined ? {} : { locale: i.locale }),
        }),
      ),
  },
  channelLinkStart: {
    service: "assistant",
    endpoint: "GET /assistant/channel-links/starts/:channel",
    impl: (c) => (i) => wire(c.enc.assistant.channelLinkStart(i.channel)),
  },
  confirmChannelLinkStart: {
    service: "assistant",
    endpoint: "POST /assistant/channel-links/starts/:channel/confirm",
    impl: (c) => (i) => wire(c.enc.assistant.confirmChannelLinkStart(i.channel)),
  },
  channelStepUp: {
    service: "assistant",
    endpoint: "POST /assistant/channel-links/step-up/view",
    impl: (c) => (i) => wire(c.enc.assistant.viewChannelStepUp({ token: i.token })),
  },
  confirmChannelStepUp: {
    service: "assistant",
    endpoint: "POST /assistant/channel-links/step-up/confirm",
    impl: (c) => (i) => wire(c.enc.assistant.confirmChannelStepUp({ token: i.token })),
  },
  savedGuides: {
    service: "assistant",
    endpoint: "GET /assistant/guides",
    impl: (c) => (i) => wire(c.enc.assistant.savedGuides({ app: i.app })),
  },
  saveGuide: {
    service: "assistant",
    endpoint: "POST /assistant/guides",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.saveGuide({
          idempotencyKey: i.idempotencyKey,
          app: i.app,
          guide: {
            title: i.guide.title,
            steps: i.guide.steps.map((s) => ({ ...s })),
          },
        }),
      ),
  },
  platformGuides: {
    service: "assistant",
    endpoint: "GET /assistant/guides/platform",
    impl: (c) => (i) => wire(c.enc.assistant.platformGuides({ app: i.app })),
  },
  operatorPlatformGuides: {
    service: "assistant",
    endpoint: "GET /assistant/operator/guides",
    impl: (c) => () => wire(c.enc.assistant.operatorPlatformGuides()),
  },
  savePlatformGuide: {
    service: "assistant",
    endpoint: "PUT /assistant/operator/guides/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.savePlatformGuide(i.id, {
          idempotencyKey: i.idempotencyKey,
          tour: i.tour,
          reason: i.reason,
        }),
      ),
  },
  resetPlatformGuide: {
    service: "assistant",
    endpoint: "POST /assistant/operator/guides/:id/reset",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.resetPlatformGuide(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  seedPlatformGuides: {
    service: "assistant",
    endpoint: "POST /assistant/operator/guide-seed",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.seedPlatformGuides({
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  operatorAiClientBlocks: {
    service: "assistant",
    endpoint: "GET /assistant/operator/ai-clients/blocks",
    impl: (c) => () => wire(c.enc.assistant.operatorAiClientBlocks()),
  },
  blockAiClient: {
    service: "assistant",
    endpoint: "POST /assistant/operator/ai-clients/block",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.blockAiClient({
          idempotencyKey: i.idempotencyKey,
          clientId: i.clientId,
          reason: i.reason,
        }),
      ),
  },
  unblockAiClient: {
    service: "assistant",
    endpoint: "POST /assistant/operator/ai-clients/unblock",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.unblockAiClient({
          idempotencyKey: i.idempotencyKey,
          clientId: i.clientId,
          reason: i.reason,
        }),
      ),
  },
  assistantDraftFeedback: {
    service: "assistant",
    endpoint: "POST /assistant/drafts/:id/feedback",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.assistantDraftFeedback(i.id, {
          idempotencyKey: i.idempotencyKey,
          verdict: i.verdict,
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },
};
