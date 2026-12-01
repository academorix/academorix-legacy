import type { ApprovalKind } from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `OPS2_ROUTES` (routes-ops2.ts), like routes-ops.fit.ts: the wire
 * each endpoint returns must serve the contract result — every contract field present, with the
 * same kind of value (the wire widens ids and literal unions to strings). Regenerate the client
 * first: `pnpm academorix gen client`.
 */

type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<S extends keyof Client, M extends keyof Client[S]> = Client[S][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends null | undefined
        ? T
        : T extends readonly (infer U)[]
          ? readonly Widen<U>[]
          : T extends object
            ? string extends keyof T
              ? Record<string, Widen<T[keyof T]>>
              : [keyof T] extends [ApprovalKind]
                ? Record<string, Widen<T[keyof T]>>
                : { [K in keyof T]: Widen<T[K]> }
            : T;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
const fits = <T extends true>(v: T) => v;

type Suggestions = Wire<"development", "wearableSuggestions">["suggestions"];
type Roster = Wire<"people", "teamRosterEntries">["entries"][number]["enrollment"];
type ThreadWire = Wire<"assistant", "assistantThread">;

export const OPS2_ROUTE_SERVES = {
  tenantContext: fits<Serves<Wire<"tenancy", "tenantContext">, Out<"tenantContext">>>(true),
  commerceSettings:
    fits<Serves<Wire<"commerce", "commerceSettings">, Out<"commerceSettings">>>(true),
  updateCommerceSettings:
    fits<Serves<Wire<"commerce", "updateCommerceSettings">, Out<"updateCommerceSettings">>>(true),
  sessionFillForecast:
    fits<Serves<Wire<"scheduling", "sessionFillForecast">, Out<"sessionFillForecast">>>(true),
  fxRates: fits<Serves<Wire<"commerce", "fxRates">, Out<"fxRates">>>(true),
  setFxRate: fits<Serves<Wire<"commerce", "setFxRate">, Out<"setFxRate">>>(true),
  invoicingSettings:
    fits<Serves<Wire<"commerce", "invoicingSettings">, Out<"invoicingSettings">>>(true),
  updateZatcaProfile:
    fits<Serves<Wire<"commerce", "invoicingSettings">, Out<"updateZatcaProfile">>>(true),
  onboardZatca: fits<Serves<Wire<"commerce", "onboardZatca">, Out<"onboardZatca">>>(true),
  zatcaSubmissions:
    fits<Serves<Wire<"commerce", "zatcaSubmissions">["submissions"], Out<"zatcaSubmissions">>>(
      true,
    ),
  zatcaSandboxCheck:
    fits<Serves<Wire<"commerce", "zatcaSandboxCheck">, Out<"zatcaSandboxCheck">>>(true),
  approvals: fits<Serves<Wire<"frontdesk", "approvals">, Out<"approvals">>>(true),
  decideApprovals: fits<Serves<Wire<"frontdesk", "decideApprovals">, Out<"decideApprovals">>>(true),
  ownerSnapshot: fits<Serves<Wire<"reports", "ownerSnapshot">, Out<"ownerSnapshot">>>(true),
  updateAttributes: fits<Serves<Roster, Out<"updateAttributes">>>(true),
  attributeSuggestions: fits<Serves<Suggestions, Out<"attributeSuggestions">>>(true),
  decideSuggestion: fits<Serves<Suggestions[number], Out<"decideSuggestion">>>(true),
  submitPublicRegistration:
    fits<Serves<Wire<"people", "submitPublicRegistration">, Out<"submitPublicRegistration">>>(true),
  archiveAthletes: fits<Serves<Wire<"people", "archiveAthletes">, Out<"archiveRecords">>>(true),
  archiveStructure: fits<Serves<Wire<"tenancy", "archiveStructure">, Out<"archiveRecords">>>(true),
  adminAssignees:
    fits<Serves<Wire<"commerce", "adminAssignees">["assignees"], Out<"adminAssignees">>>(true),
  assignCases: fits<Serves<Wire<"commerce", "assignCases">, Out<"assignCases">>>(true),
  adminDunning: fits<Serves<Wire<"commerce", "adminDunning">["rows"], Out<"adminDunning">>>(true),
  financeOverview: fits<Serves<Wire<"finance", "financeOverview">, Out<"financeOverview">>>(true),
  privateSessions:
    fits<Serves<Wire<"scheduling", "privateSessions">, Out<"privateSessions">>>(true),
  createPrivateBooking:
    fits<Serves<Wire<"scheduling", "createPrivateBooking">, Out<"createPrivateBooking">>>(true),
  cancelPrivateBooking:
    fits<Serves<Wire<"scheduling", "cancelPrivateBooking">, Out<"cancelPrivateBooking">>>(true),
  markPrivateNoShow:
    fits<Serves<Wire<"scheduling", "markPrivateNoShow">, Out<"markPrivateNoShow">>>(true),
  requestPrivateSession:
    fits<Serves<Wire<"scheduling", "requestPrivateSession">, Out<"requestPrivateSession">>>(true),
  proposePrivateSession:
    fits<Serves<Wire<"scheduling", "proposePrivateSession">, Out<"proposePrivateSession">>>(true),
  acceptPrivateSession:
    fits<Serves<Wire<"scheduling", "acceptPrivateSession">, Out<"acceptPrivateSession">>>(true),
  savePrivateCoach:
    fits<Serves<Wire<"scheduling", "savePrivateCoach">, Out<"savePrivateCoach">>>(true),
  savePrivateAvailability:
    fits<Serves<Wire<"scheduling", "savePrivateAvailability">, Out<"savePrivateAvailability">>>(
      true,
    ),
  availabilityExceptions:
    fits<Serves<Wire<"scheduling", "availabilityExceptions">, Out<"availabilityExceptions">>>(true),
  addAvailabilityException:
    fits<Serves<Wire<"scheduling", "addAvailabilityException">, Out<"addAvailabilityException">>>(
      true,
    ),
  removeAvailabilityException:
    fits<
      Serves<Wire<"scheduling", "removeAvailabilityException">, Out<"removeAvailabilityException">>
    >(true),
  assistantRun: fits<Serves<Wire<"assistant", "assistantRun">, Out<"assistantRun">>>(true),
  assistantAvailability:
    fits<Serves<Wire<"assistant", "assistantAvailability">, Out<"assistantAvailability">>>(true),
  aiSettings: fits<Serves<Wire<"ai", "aiSettings">, Out<"aiSettings">>>(true),
  updateAiSettings: fits<Serves<Wire<"ai", "updateAiSettings">, Out<"updateAiSettings">>>(true),
  aiQualityModes: fits<Serves<Wire<"ai", "aiQualityModes">, Out<"aiQualityModes">>>(true),
  updateAiQualityModes:
    fits<Serves<Wire<"ai", "updateAiQualityModes">, Out<"updateAiQualityModes">>>(true),
  checkAiProvider: fits<Serves<Wire<"ai", "checkAiProvider">, Out<"checkAiProvider">>>(true),
  myAssistantJobs: fits<Serves<Wire<"assistant", "myAssistantJobs">, Out<"myAssistantJobs">>>(true),
  aiProviderHealth: fits<Serves<Wire<"ai", "providerHealthLines">, Out<"aiProviderHealth">>>(true),
  myAiCredits: fits<Serves<Wire<"ai", "myAiCredits">, Out<"myAiCredits">>>(true),
  academyAiCredits: fits<Serves<Wire<"ai", "academyAiCredits">, Out<"academyAiCredits">>>(true),
  myAiChannelUsage: fits<Serves<Wire<"ai", "myAiChannelUsage">, Out<"myAiChannelUsage">>>(true),
  academyAiChannelUsage:
    fits<Serves<Wire<"ai", "academyAiChannelUsage">, Out<"academyAiChannelUsage">>>(true),
  aiAllowances: fits<Serves<Wire<"ai", "aiAllowances">, Out<"aiAllowances">>>(true),
  setMemberAiCap: fits<Serves<Wire<"ai", "setMemberAiCap">, Out<"setMemberAiCap">>>(true),
  aiOperatorSpend: fits<Serves<Wire<"support", "operatorAiSpend">, Out<"aiOperatorSpend">>>(true),
  assistantOperatorFeedback:
    fits<Serves<Wire<"support", "operatorAiFeedback">, Out<"assistantOperatorFeedback">>>(true),
  operatorTicketAiTriage:
    fits<Serves<Wire<"support", "operatorTicketAiTriage">, Out<"operatorTicketAiTriage">>>(true),
  operatorAcademyAiHealth:
    fits<Serves<Wire<"support", "operatorAcademyAiHealth">, Out<"operatorAcademyAiHealth">>>(true),
  operatorAssistant:
    fits<Serves<Wire<"support", "operatorAssistant">, Out<"operatorAssistant">>>(true),
  assistantInterest:
    fits<Serves<Wire<"assistant", "assistantInterest">, Out<"assistantInterest">>>(true),
  sidekickSettings:
    fits<Serves<Wire<"assistant", "sidekickSettings">, Out<"sidekickSettings">>>(true),
  setAiPreferences:
    fits<Serves<Wire<"assistant", "setAiPreferences">, Out<"setAiPreferences">>>(true),
  aiHints: fits<Serves<Wire<"assistant", "aiHints">, Out<"aiHints">>>(true),
  aiHintShown: fits<Serves<Wire<"assistant", "aiHintShown">, Out<"aiHintShown">>>(true),
  aiHintUsed: fits<Serves<Wire<"assistant", "aiHintUsed">, Out<"aiHintUsed">>>(true),
  aiHintDismissed: fits<Serves<Wire<"assistant", "aiHintDismissed">, Out<"aiHintDismissed">>>(true),
  resetAiHints: fits<Serves<Wire<"assistant", "resetAiHints">, Out<"resetAiHints">>>(true),
  aiPermissions: fits<Serves<Wire<"assistant", "aiPermissions">, Out<"aiPermissions">>>(true),
  setAiPermissions:
    fits<Serves<Wire<"assistant", "setAiPermissions">, Out<"setAiPermissions">>>(true),
  academyAiFeatures:
    fits<Serves<Wire<"assistant", "academyAiFeatures">, Out<"academyAiFeatures">>>(true),
  setAcademyAiFeatures:
    fits<Serves<Wire<"assistant", "setAcademyAiFeatures">, Out<"setAcademyAiFeatures">>>(true),
  connectorConsent:
    fits<Serves<Wire<"assistant", "connectorConsent">, Out<"connectorConsent">>>(true),
  createConnectorGrant:
    fits<Serves<Wire<"assistant", "createConnectorGrant">, Out<"createConnectorGrant">>>(true),
  connectorGrants: fits<Serves<Wire<"assistant", "connectorGrants">, Out<"connectorGrants">>>(true),
  revokeConnectorGrant:
    fits<Serves<Wire<"assistant", "revokeConnectorGrant">, Out<"revokeConnectorGrant">>>(true),
  aiDataFlow: fits<Serves<Wire<"assistant", "aiDataFlowView">, Out<"aiDataFlow">>>(true),
  recordAiChannelProvider:
    fits<Serves<Wire<"assistant", "recordAiChannelProvider">, Out<"recordAiChannelProvider">>>(
      true,
    ),
  removeAiChannelProvider:
    fits<Serves<Wire<"assistant", "removeAiChannelProvider">, Out<"removeAiChannelProvider">>>(
      true,
    ),
  aiPolicy: fits<Serves<Wire<"assistant", "aiPolicy">, Out<"aiPolicy">>>(true),
  setAiPolicy: fits<Serves<Wire<"assistant", "setAiPolicy">, Out<"setAiPolicy">>>(true),
  aiConnectOptions:
    fits<Serves<Wire<"assistant", "aiConnectOptions">, Out<"aiConnectOptions">>>(true),
  aiPolicyCeiling: fits<Serves<Wire<"assistant", "aiPolicyCeiling">, Out<"aiPolicyCeiling">>>(true),
  setAiPolicyCeiling:
    fits<Serves<Wire<"assistant", "setAiPolicyCeiling">, Out<"setAiPolicyCeiling">>>(true),
  aiChannelConsents:
    fits<Serves<Wire<"assistant", "aiChannelConsents">, Out<"aiChannelConsents">>>(true),
  setAiChannelConsent:
    fits<Serves<Wire<"assistant", "setAiChannelConsent">, Out<"setAiChannelConsent">>>(true),
  unlinkAiChannel: fits<Serves<Wire<"assistant", "unlinkAiChannel">, Out<"unlinkAiChannel">>>(true),
  connectorStaffSwitch:
    fits<Serves<Wire<"assistant", "connectorStaffSwitch">, Out<"connectorStaffSwitch">>>(true),
  setConnectorStaffSwitch:
    fits<Serves<Wire<"assistant", "setConnectorStaffSwitch">, Out<"setConnectorStaffSwitch">>>(
      true,
    ),
  outsideApprovals:
    fits<Serves<Wire<"assistant", "outsideApprovals">, Out<"outsideApprovals">>>(true),
  operatorAiClientBlocks:
    fits<Serves<Wire<"assistant", "operatorAiClientBlocks">, Out<"operatorAiClientBlocks">>>(true),
  blockAiClient: fits<Serves<Wire<"assistant", "blockAiClient">, Out<"blockAiClient">>>(true),
  unblockAiClient: fits<Serves<Wire<"assistant", "unblockAiClient">, Out<"unblockAiClient">>>(true),
  outsideApproval: fits<Serves<Wire<"assistant", "outsideApproval">, Out<"outsideApproval">>>(true),
  approveOutsideApproval:
    fits<Serves<Wire<"assistant", "approveOutsideApproval">, Out<"approveOutsideApproval">>>(true),
  declineOutsideApproval:
    fits<Serves<Wire<"assistant", "declineOutsideApproval">, Out<"declineOutsideApproval">>>(true),
  channelLinkRequest:
    fits<Serves<Wire<"assistant", "viewChannelLinkRequest">, Out<"channelLinkRequest">>>(true),
  confirmChannelLinkRequest:
    fits<Serves<Wire<"assistant", "confirmChannelLinkRequest">, Out<"confirmChannelLinkRequest">>>(
      true,
    ),
  channelLinks: fits<Serves<Wire<"assistant", "channelLinks">, Out<"channelLinks">>>(true),
  revokeChannelLink:
    fits<Serves<Wire<"assistant", "revokeChannelLink">, Out<"revokeChannelLink">>>(true),
  moveChannelLink: fits<Serves<Wire<"assistant", "moveChannelLink">, Out<"moveChannelLink">>>(true),
  startChannelLink:
    fits<Serves<Wire<"assistant", "startChannelLink">, Out<"startChannelLink">>>(true),
  channelLinkStart:
    fits<Serves<Wire<"assistant", "channelLinkStart">, Out<"channelLinkStart">>>(true),
  confirmChannelLinkStart:
    fits<Serves<Wire<"assistant", "confirmChannelLinkStart">, Out<"confirmChannelLinkStart">>>(
      true,
    ),
  channelStepUp: fits<Serves<Wire<"assistant", "viewChannelStepUp">, Out<"channelStepUp">>>(true),
  confirmChannelStepUp:
    fits<Serves<Wire<"assistant", "confirmChannelStepUp">, Out<"confirmChannelStepUp">>>(true),
  // A guide's steps are the wire's flat strings; the contract narrows them to the domain's
  // GuidePlan (route ids, step kinds), so the rest of each saved guide is checked here.
  savedGuides:
    fits<
      Serves<
        readonly Omit<Wire<"assistant", "savedGuides">["guides"][number], "guide">[],
        readonly Omit<Out<"savedGuides">["guides"][number], "guide">[]
      >
    >(true),
  saveGuide:
    fits<
      Serves<
        Omit<Wire<"assistant", "saveGuide">["guide"], "guide">,
        Omit<Out<"saveGuide">["guide"], "guide">
      >
    >(true),
  assistantWaitlist:
    fits<Serves<Wire<"assistant", "assistantWaitlist">, Out<"assistantWaitlist">>>(true),
  assistantRequests:
    fits<Serves<Wire<"assistant", "assistantRequests">["requests"], Out<"assistantRequests">>>(
      true,
    ),
  assistantThreads:
    fits<Serves<Wire<"assistant", "assistantThreads">, Out<"assistantThreads">>>(true),
  // Blocks are the chat `blocks` frame's flat wire (resolved by blocks.ts; the contract narrows
  // `action` to a union), so the rest of the message is checked here.
  assistantThread: fits<
    Serves<
      {
        thread: ThreadWire["thread"];
        messages: readonly Omit<ThreadWire["messages"][number], "blocks">[];
      },
      {
        thread: Out<"assistantThread">["thread"];
        messages: readonly Omit<Out<"assistantThread">["messages"][number], "blocks">[];
      }
    >
  >(true),
  renameAssistantThread:
    fits<Serves<Wire<"assistant", "renameAssistantThread">, Out<"renameAssistantThread">>>(true),
  deleteAssistantThread:
    fits<Serves<Wire<"assistant", "deleteAssistantThread">, Out<"deleteAssistantThread">>>(true),
  assistantDraftFeedback:
    fits<Serves<Wire<"assistant", "assistantDraftFeedback">, Out<"assistantDraftFeedback">>>(true),
  assistantWorkflows:
    fits<Serves<Wire<"assistant", "assistantWorkflows">, Out<"assistantWorkflows">>>(true),
  setAssistantWorkflow:
    fits<Serves<Wire<"assistant", "setAssistantWorkflow">, Out<"setAssistantWorkflow">>>(true),
  assistantTermDrafts:
    fits<Serves<Wire<"assistant", "assistantTermDrafts">, Out<"assistantTermDrafts">>>(true),
  editAssistantTermDraft:
    fits<Serves<Wire<"assistant", "editAssistantTermDraft">, Out<"editAssistantTermDraft">>>(true),
  setAssistantTermDraftStatus:
    fits<
      Serves<Wire<"assistant", "setAssistantTermDraftStatus">, Out<"setAssistantTermDraftStatus">>
    >(true),
  shareAssistantTermDraft:
    fits<Serves<Wire<"assistant", "shareAssistantTermDraft">, Out<"shareAssistantTermDraft">>>(
      true,
    ),
} as const;
