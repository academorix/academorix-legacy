/**
 * The registry of hand-written hooks in `src/react` (ACA-183, CTO ruling 30 Nov).
 *
 * Every read and write that is one registry endpoint is a generated hook (`src/generated/hooks`).
 * What stays hand-written is listed here, one entry per site: a top-level declaration in a
 * `src/react` file that calls TanStack's `useQuery`, `useMutation`, `useInfiniteQuery` or
 * `useQueries` itself. Each entry names its file, its hook, its group and a one-line reason.
 *
 * Two kinds of group:
 *   - permanent exceptions: G1 (target-scope parameters), G3 (writes the server takes no
 *     idempotency key for), G5 (composite client methods), and the runtime helpers every other hook
 *     calls into;
 *   - pending a generator option (Window C): G2 (POST reads, STA-2942), G4 (reads of two client
 *     arguments, STA-2943), G6 (runtime options a generated hook lacks, STA-2944). They stay
 *     hand-written until that option lands, then move and leave this list.
 *
 * A few entries (`via: "runtime"`) are hooks over the runtime helpers with a spec of their own
 * (`useEndpointQuery`, `useEndpointMutation`) or over the shared idempotent write
 * (`useIdempotentWrite`, `usePageWrite`), listed because their group names them.
 *
 * `hand-written-hooks.registry.test.ts` holds the list to the code both ways: a hand-written site
 * missing from it fails, and an entry with no matching site fails. Add an entry only with the
 * reason the generator cannot make the hook; a hook the generator covers is generated instead.
 */

/** The group of a hand-written hook: why the generator does not make it. */
export type HandWrittenHookGroup = "G1" | "G2" | "G3" | "G4" | "G5" | "G6" | "runtime";

/** Whether a group stays hand-written for good, or until a generator option lands. */
export type HandWrittenHookStatus = "permanent exception" | "pending generator option (Window C)";

/** What a group is, how long it stays, and the Window C issue that retires a pending group. */
export interface HandWrittenHookGroupInfo {
  /** The group in a few words. */
  title: string;
  /** Permanent, or pending a generator option. */
  status: HandWrittenHookStatus;
  /** The Window C issue for the generator option (pending groups only). */
  issue?: string;
  /** A note every entry of the group carries. */
  note?: string;
}

/**
 * The note every G1 entry carries: a target scope is what a staff screen acts on, never the
 * caller's own academy or scope, which still come from the session (AGENTS.md rule 10).
 */
export const TARGET_SCOPE_NOTE =
  "target parameter for a staff screen (grants, audit, settings), not the caller's own tenant or scope; rule 10 holds";

/** The groups of the registry, by key. */
export const HAND_WRITTEN_HOOK_GROUPS: Readonly<
  Record<HandWrittenHookGroup, HandWrittenHookGroupInfo>
> = {
  G1: { title: "target-scope parameters", status: "permanent exception", note: TARGET_SCOPE_NOTE },
  G2: {
    title: "POST reads",
    status: "pending generator option (Window C)",
    issue: "STA-2942",
  },
  G3: { title: "writes the server takes no idempotency key for", status: "permanent exception" },
  G4: {
    title: "reads of two client arguments",
    status: "pending generator option (Window C)",
    issue: "STA-2943",
  },
  G5: { title: "composite client methods", status: "permanent exception" },
  G6: {
    title: "runtime options a generated hook lacks",
    status: "pending generator option (Window C)",
    issue: "STA-2944",
  },
  runtime: {
    title: "runtime helpers the other hooks call into (not endpoint hooks)",
    status: "permanent exception",
  },
};

/** One hand-written site: a top-level hook (or the write helper under several hooks) in `src/react`. */
export interface HandWrittenHook {
  /** The file under `src/react`, e.g. `access.tsx`. */
  file: string;
  /** The top-level declaration that holds the call. */
  hook: string;
  /** Why the generator does not make it. */
  group: HandWrittenHookGroup;
  /** The site's own reason, one line. */
  reason: string;
  /** The group's status, copied onto the entry. */
  status: HandWrittenHookStatus;
  /** The Window C issue of a pending group. */
  issue?: string;
  /** The group's note (G1: `TARGET_SCOPE_NOTE`). */
  note?: string;
  /**
   * `"runtime"`: the hook calls a runtime helper (`useEndpointQuery`, `useEndpointMutation`,
   * `useIdempotentWrite`, `usePageWrite`) instead of TanStack directly. Omitted: it calls TanStack
   * itself.
   */
  via?: "runtime";
}

/** An entry, with its group's status, issue and note copied on. */
function site(
  group: HandWrittenHookGroup,
  file: string,
  hook: string,
  reason: string,
  via?: "runtime",
): HandWrittenHook {
  const { status, issue, note } = HAND_WRITTEN_HOOK_GROUPS[group];
  return {
    file,
    hook,
    group,
    reason,
    status,
    ...(issue ? { issue } : {}),
    ...(note ? { note } : {}),
    ...(via ? { via } : {}),
  };
}

/** Every hand-written hook site in `src/react`, by file. */
export const HAND_WRITTEN_HOOKS: readonly HandWrittenHook[] = [
  // academy-admin.tsx
  site(
    "G1",
    "academy-admin.tsx",
    "useCreateApiKey",
    "a key may be limited to one scope (`scopePath`)",
  ),

  // access.tsx
  site("G1", "access.tsx", "useAccessGrants", "the grants list filters by `scopePath`"),
  site(
    "G1",
    "access.tsx",
    "useAccessWrite",
    "the write under `useGiveAccessGrant`: a new grant names the node it applies to (`scopeId`)",
  ),
  site(
    "G3",
    "access.tsx",
    "useRevokeAccessGrant",
    "a bare id with no idempotency key, repeated safely",
  ),
  site(
    "G3",
    "access.tsx",
    "useDeleteCustomRole",
    "a bare id with no idempotency key, repeated safely",
  ),

  // activity.tsx
  site(
    "G6",
    "activity.tsx",
    "useRecordRef",
    "batches every display id asked for in one tick into one request (chunks of 100)",
  ),
  site(
    "G5",
    "activity.tsx",
    "useResolveRecord",
    "one press resolves a display id or a QR token: two endpoints",
  ),
  site(
    "G6",
    "activity.tsx",
    "useRecordActivity",
    "a cursor list that is never retried and waits for a record id",
  ),
  site(
    "G6",
    "activity.tsx",
    "useActivityMentionable",
    "an optional record whose two fields go together, which an all-optional argument cannot say",
  ),

  // assistant.tsx
  site(
    "G3",
    "assistant.tsx",
    "useOperatorTicketAiTriage",
    "a model call on the operator's press; the server takes no idempotency key",
  ),
  site(
    "G3",
    "assistant.tsx",
    "useOperatorAcademyAiHealth",
    "a model call on the operator's press; the server takes no idempotency key",
  ),
  site(
    "G3",
    "assistant.tsx",
    "useOperatorAssistant",
    "an operator question answered by a model on a press; the server takes no idempotency key",
  ),
  site(
    "G5",
    "assistant.tsx",
    "useAiHintPress",
    "one hook over three endpoints (shown, used, dismissed) that put the answer into the hints read",
  ),
  site(
    "G3",
    "assistant.tsx",
    "useRevokeConnectorGrant",
    "the server takes no idempotency key for the revoke",
  ),
  site(
    "G3",
    "assistant.tsx",
    "useApproveOutsideApproval",
    "approves exactly the card shown; a second press answers the fixed words, so no idempotency key",
  ),
  site(
    "G3",
    "assistant.tsx",
    "useDeclineOutsideApproval",
    "drops the assistant's confirmation; the server takes no idempotency key",
  ),
  site(
    "G3",
    "assistant.tsx",
    "useRemoveAiChannelProvider",
    "the server takes no idempotency key for removing a channel's provider record",
  ),
  site(
    "G3",
    "assistant.tsx",
    "useUnlinkAiChannel",
    "the server takes no idempotency key for the unlink (never refused)",
  ),

  // audit.tsx
  site("G1", "audit.tsx", "useAuditLog", "the log filter carries `scopePath` (one branch's log)"),
  site("G1", "audit.tsx", "useAuditLogPages", "the paged log filter carries `scopePath`"),
  site(
    "G4",
    "audit.tsx",
    "useRecordHistory",
    "the client method takes the target type and the id as two arguments",
  ),
  site(
    "G3",
    "audit.tsx",
    "useVerifyAuditChain",
    "a POST that only re-reads the chain and takes no idempotency key",
  ),

  // commerce.tsx
  site(
    "G6",
    "commerce.tsx",
    "useCommerceWrite",
    "every money write refreshes the reports once the projection caught up (`refreshReportsAfterMoney`)",
    "runtime",
  ),
  site("G2", "commerce.tsx", "useOrderQuote", "a POST read: the order draft is the body"),
  site(
    "G6",
    "commerce.tsx",
    "useSessionReportCsv",
    "an audited export taken on a press (a GET as a mutation), never cached",
  ),
  site(
    "G6",
    "commerce.tsx",
    "useInvoicePdf",
    "a PDF asked on a press (a GET as a mutation), never cached",
  ),
  site(
    "G6",
    "commerce.tsx",
    "useCreditNotePdf",
    "a PDF asked on a press (a GET as a mutation), never cached",
  ),
  site(
    "G3",
    "commerce.tsx",
    "useZatcaSandboxCheck",
    "a non-production check that changes nothing: no idempotency key, no refresh",
  ),

  // community.tsx
  site("G1", "community.tsx", "useCommunityFeed", "the feed's audience is a `scopePath`"),
  site(
    "G1",
    "community.tsx",
    "useCommunityTaggable",
    "who may be tagged depends on the audience (`scopePath`)",
  ),
  site(
    "G1",
    "community.tsx",
    "useCreatePost",
    "a post names its audience (`scopePath`)",
    "runtime",
  ),
  site(
    "G1",
    "community.tsx",
    "useSetFollow",
    "a follow names the audience it follows (`scopePath`)",
    "runtime",
  ),
  site(
    "G1",
    "community.tsx",
    "useStartLiveSession",
    "a live session names its audience (`scopePath`)",
    "runtime",
  ),
  site(
    "G3",
    "community.tsx",
    "useViewStory",
    "the server takes no idempotency key (a repeat view is ignored)",
  ),
  site("G1", "community.tsx", "useLivePreflight", "the preflight checks an audience (`scopePath`)"),

  // config.tsx
  site(
    "G6",
    "config.tsx",
    "useBootstrapConfig",
    "seeded from the app's cached config (`initialData`), retried every 30 s while nothing shows",
  ),
  site(
    "G6",
    "config.tsx",
    "useMyConfig",
    "seeded from the app's cached member config (`initialData`)",
  ),
  site(
    "G6",
    "config.tsx",
    "useLoadedMemberConfig",
    "a passive subscriber to the member config read that never fetches (`enabled: false`)",
  ),

  // development.tsx
  site(
    "G6",
    "development.tsx",
    "useShareAward",
    "the share text is read on a press (a GET as a mutation), never cached",
  ),
  site(
    "G6",
    "development.tsx",
    "useExportCertificatesPdf",
    "a PDF built on a press (a GET as a mutation), never cached",
  ),

  // documents.tsx
  site(
    "G5",
    "documents.tsx",
    "useDocumentsWrite",
    "the write under `useAttachDocumentFile`: the file endpoint is the whole upload flow",
    "runtime",
  ),
  site(
    "G6",
    "documents.tsx",
    "useOpenDocument",
    "a child's document opened on a press, reason first (a GET as a mutation): each call is an access-log line, never cached or refetched",
  ),

  // endpoint-hooks.ts
  site(
    "runtime",
    "endpoint-hooks.ts",
    "useEndpointQuery",
    "the read every generated hook calls into (key, special-category gcTime, read options)",
  ),
  site(
    "runtime",
    "endpoint-hooks.ts",
    "useEndpointInfiniteQuery",
    "the cursor-list read every generated paged hook calls into",
  ),
  site(
    "runtime",
    "endpoint-hooks.ts",
    "useEndpointMutation",
    "the write every generated hook calls into (idempotency key, declared refreshes)",
  ),

  // enrollment.tsx
  site(
    "G1",
    "enrollment.tsx",
    "useEnrollmentWrite",
    "under `useCreateLead` (`branchScopeId`) and `useSubmitPublicRegistration` (academy id in a public path)",
    "runtime",
  ),

  // facilities.tsx
  site(
    "G2",
    "facilities.tsx",
    "useFacilityBookingPreview",
    "a POST read: the booking draft is the body",
  ),
  site(
    "G2",
    "facilities.tsx",
    "useFacilityHireSeriesPreview",
    "a POST read: the hire series draft is the body",
  ),
  site(
    "G6",
    "facilities.tsx",
    "useVenueImagery",
    "never kept once unused (`gcTime: 0`, the address holds a key) on a read outside the registry",
  ),
  site(
    "G6",
    "facilities.tsx",
    "useVenueLive",
    'polls every 5 s, keeps the last state and runs offline (`networkMode: "always"` on a read)',
  ),

  // files.tsx
  site(
    "G4",
    "files.tsx",
    "useFileDownloadUrl",
    "the client method takes the file id and a variant as two arguments",
  ),
  site(
    "G6",
    "files.tsx",
    "useFileStatus",
    "its own fetcher (`fileStatusVia`) and a poll decided by the caller's predicate",
  ),
  site(
    "G6",
    "files.tsx",
    "useEntityDocumentUrl",
    "a signed link from any academy of the account, which needs a files domain in the registry",
  ),
  site(
    "G6",
    "files.tsx",
    "useMediaLibrary",
    "a cursor list re-read every 4 minutes, never retried and never kept",
  ),

  // finance.tsx
  site(
    "G5",
    "finance.tsx",
    "useFinanceMutation",
    "the write under `useRemovePayAdjustment`: a second client method on the one adjust endpoint",
  ),
  site(
    "G6",
    "finance.tsx",
    "useExportLedgerJournal",
    "a GET (`/finance/ledger/export`) taken on a press, so a mutation with no key",
  ),

  // front-desk.tsx
  site(
    "G6",
    "front-desk.tsx",
    "useDeskWrite",
    "check-in, pickup verify and till payment: `gcTime: 0` and the reports refreshed in onSettled",
  ),
  site(
    "G2",
    "front-desk.tsx",
    "useStationLookup",
    "a POST read whose answer names children (`gcTime: 0`)",
  ),

  // highlights.tsx
  site(
    "G3",
    "highlights.tsx",
    "usePlayHighlight",
    "signs a link per press; the endpoint takes no idempotency key",
  ),

  // idempotent-write.ts
  site(
    "runtime",
    "idempotent-write.ts",
    "useIdempotentWrite",
    "the shared idempotent write the per-domain write hooks call into",
  ),

  // index.tsx
  site(
    "G3",
    "index.tsx",
    "useDemoAccounts",
    "the dev sign-in list, a test-environment call outside the contract",
    "runtime",
  ),
  site(
    "G3",
    "index.tsx",
    "useDevSeedSignIn",
    "a dev sign-in in test environments: each call is its own sign-in, no idempotency key",
  ),
  site(
    "G3",
    "index.tsx",
    "useMarkAnnouncementRead",
    "a read receipt is first-read-wins; the server takes no idempotency key",
  ),
  site(
    "G5",
    "index.tsx",
    "useMyTeams",
    "a client method that composes several endpoints",
    "runtime",
  ),
  site("G5", "index.tsx", "useTeam", "a client method that composes several endpoints", "runtime"),
  site(
    "G5",
    "index.tsx",
    "useFamily",
    "a client method that composes several endpoints",
    "runtime",
  ),
  site(
    "G5",
    "index.tsx",
    "useCancelEvent",
    "a client method that composes several endpoints",
    "runtime",
  ),
  site(
    "G5",
    "index.tsx",
    "useUpdateAttributes",
    "a client method that composes several endpoints",
    "runtime",
  ),
  site(
    "G1",
    "index.tsx",
    "useUpsertBranch",
    "the input names the node it applies to (`scopeId`)",
    "runtime",
  ),
  site(
    "G1",
    "index.tsx",
    "useUpsertRegistrationWindow",
    "the input names the node it applies to (`scope`)",
    "runtime",
  ),
  site(
    "G5",
    "index.tsx",
    "useAdminOverview",
    "a client method that composes several endpoints",
    "runtime",
  ),
  site(
    "G5",
    "index.tsx",
    "useAdminTeams",
    "a client method that composes several endpoints",
    "runtime",
  ),
  site(
    "G2",
    "index.tsx",
    "useAdminEligibilityPreview",
    "a POST that reads (the create flow's eligibility preview)",
    "runtime",
  ),

  // marketing.tsx
  site(
    "G2",
    "marketing.tsx",
    "useMarketingAudiencePreview",
    "a POST read: the audience filters are the body",
  ),
  site(
    "G4",
    "marketing.tsx",
    "useShortLinkScans",
    "the client method takes an id and a day count as two arguments",
  ),
  site(
    "G6",
    "marketing.tsx",
    "useMarketingReportCsv",
    "an export taken on a press (a GET as a mutation) that also follows its job",
  ),

  // medical.tsx
  site(
    "G4",
    "medical.tsx",
    "useMedicalProfile",
    "`medicalProfile(athleteId, { eventId, reasonKind })`: the duty session and read reason are a second argument",
  ),

  // messaging.tsx
  site(
    "G1",
    "messaging.tsx",
    "useMessageInbox",
    'the list filters by `scope` ("mine" or "oversight"), a view filter',
  ),
  site("G2", "messaging.tsx", "useThreadPreview", "a POST read: who will be in the thread"),
  site("G3", "messaging.tsx", "useMarkDelivered", "advisory, and takes no idempotency key"),

  // notifications.tsx
  site(
    "G6",
    "notifications.tsx",
    "useJobFileDownload",
    "a signed link asked on a press (a GET as a mutation)",
  ),
  site("G2", "notifications.tsx", "useAudiencePreview", "a POST read: the audience is the body"),

  // onboarding.tsx
  site(
    "G2",
    "onboarding.tsx",
    "useJourney",
    "the journey's run read is a POST that reads, over a spec of its own",
    "runtime",
  ),
  site(
    "G6",
    "onboarding.tsx",
    "useConnectPayoutsCsv",
    "an audited export taken on a press (a GET as a mutation, `gcTime: 0`)",
  ),
  site(
    "G3",
    "onboarding.tsx",
    "useStartConnectOAuth",
    "a one-time link; the server takes no idempotency key",
  ),

  // ops-console.tsx
  site(
    "G3",
    "ops-console.tsx",
    "useAcademyInviteWrite",
    "issue / revoke invite and release a founding place: no idempotency key, the code never kept",
  ),
  site(
    "G6",
    "ops-console.tsx",
    "useOperatorErasureConfirmation",
    "a signed link asked on a press (each ask on the trail): a GET as a mutation, `gcTime: 0`",
  ),
  site(
    "G6",
    "ops-console.tsx",
    "useOperatorRequestedFile",
    "a signed link asked on a press (each ask on the trail): a GET as a mutation, `gcTime: 0`",
  ),

  // ops-website.tsx
  site(
    "G5",
    "ops-website.tsx",
    "useOpsImportSiteWords",
    "one write per phrase, a few at a time, one refresh at the end",
  ),
  site(
    "G6",
    "ops-website.tsx",
    "useOpsExportSiteTemplate",
    "a read run on a press (the screen saves the file): a GET as a mutation",
  ),

  // page-write.ts
  site(
    "runtime",
    "page-write.ts",
    "usePageWrite",
    "the shared write of the console-page areas (fresh key, the area's roots, admin and audit)",
    "runtime",
  ),

  // person-links.tsx
  site(
    "G3",
    "person-links.tsx",
    "useLookupAcademorixId",
    "rate limited and logged, answers `{ found }`: no idempotency key, never retried",
  ),

  // reports.tsx
  site(
    "G4",
    "reports.tsx",
    "useAthleteAttendance",
    "the client method takes an id and a query as two arguments",
  ),
  site("G2", "reports.tsx", "useReport", "a POST read: the report definition is the body"),
  site(
    "G4",
    "reports.tsx",
    "useTermReview",
    "the client method takes an id and a query as two arguments",
  ),
  site(
    "G4",
    "reports.tsx",
    "useReportDigestPreview",
    "the endpoint takes the schedule id and a query as two arguments",
  ),
  site(
    "G5",
    "reports.tsx",
    "useDevelopmentStats",
    "another domain's endpoint (development stats) under the reports key",
  ),
  site(
    "G6",
    "reports.tsx",
    "useExportTermReview",
    "an audited export taken on a press that answers the file at once",
  ),

  // safety.tsx
  site(
    "G4",
    "safety.tsx",
    "useMedicalCard",
    "the client method takes (athleteId, query); polled each minute, never cached",
  ),
  site(
    "G6",
    "safety.tsx",
    "useCaseEvidenceUrl",
    "its poll is decided from the query's state (an unreadable link is never retried on a timer)",
  ),
  site(
    "G1",
    "safety.tsx",
    "useAdminPickupEvents",
    "a `scopePath` filter (the console's scope filter)",
  ),
  site(
    "G6",
    "safety.tsx",
    "useFamilyConsentWrite",
    "giving or withdrawing the family consent refreshes every read, not the roots a write names",
    "runtime",
  ),

  // saved-clips.tsx
  site(
    "G6",
    "saved-clips.tsx",
    "useSavedClips",
    "its endpoints are not served yet (the adapter answers `NotAvailableError`)",
  ),

  // scheduling.tsx
  site(
    "G2",
    "scheduling.tsx",
    "useSessionMovePreview",
    "a POST read: the move's conflict check, never retried",
  ),
  site(
    "G2",
    "scheduling.tsx",
    "useSessionDraftPreview",
    "a POST read: the draft's conflict check, never retried",
  ),
  site(
    "G1",
    "scheduling.tsx",
    "useSessionWrite",
    "moving and cancelling send `scope` (this session or the series), a name the scope rule refuses",
    "runtime",
  ),

  // session-lock.tsx
  site(
    "G3",
    "session-lock.tsx",
    "usePasskeyStepUpOptions",
    "a single-use challenge from a POST that takes no idempotency key",
  ),

  // settings-fw.tsx
  site(
    "G1",
    "settings-fw.tsx",
    "useEffectiveSettings",
    "every value at a named scope; tours, the desk's branch and the kiosk sign-out read through it",
  ),
  site("G1", "settings-fw.tsx", "useSettingHistory", "a key's history at a named scope"),
  site("G1", "settings-fw.tsx", "useSaveSetting", "writes one key at a named scope"),
  site("G1", "settings-fw.tsx", "useResetSetting", "resets one key at a named scope to inherited"),

  // signup.tsx
  site(
    "G3",
    "signup.tsx",
    "useRegisterAccount",
    "before there is a session; the server takes no idempotency key",
  ),
  site(
    "G3",
    "signup.tsx",
    "useResendVerification",
    "before there is a session; the server takes no idempotency key",
  ),
  site(
    "G3",
    "signup.tsx",
    "useRequestPasswordReset",
    "before there is a session; the server takes no idempotency key",
  ),
  site(
    "G3",
    "signup.tsx",
    "useResetPassword",
    "before there is a session; the server takes no idempotency key",
  ),
  site(
    "G2",
    "signup.tsx",
    "useSignupStatus",
    "a POST read with its own poll, no cache and a claim kept out of the key",
  ),
  site(
    "G3",
    "signup.tsx",
    "useVerifyAccount",
    "before there is a session; the server takes no idempotency key",
  ),
  site(
    "G3",
    "signup.tsx",
    "useAcademyBillingPortal",
    "a one-time portal link; the server takes no idempotency key",
  ),

  // staff.tsx
  site(
    "G6",
    "staff.tsx",
    "useImportTeams",
    "a dry run refreshes nothing and a commit does: the refresh is decided by the answer",
  ),
  site(
    "G6",
    "staff.tsx",
    "useStaffPhoto",
    "batched per screen, keyed by the active academy from the tenancy read, kept 4 minutes",
  ),
  site(
    "G6",
    "staff.tsx",
    "useMyStaffPhoto",
    "keyed by the active academy from the tenancy read, kept 4 minutes",
  ),
  site(
    "G6",
    "staff.tsx",
    "useStaffPhotoQueue",
    "keyed by the active academy from the tenancy read, kept 4 minutes",
  ),
  site(
    "G1",
    "staff.tsx",
    "useCreateStaffInvite",
    "the invite names the node it applies to (`scopeId`)",
  ),
  site(
    "G3",
    "staff.tsx",
    "useExchangeStaffInvite",
    "single use by design, with no idempotency key and no retry",
  ),

  // studio.tsx
  site(
    "G6",
    "studio.tsx",
    "useSaveStudioBoard",
    "a predicate refresh (the lists and that board only) after the saved board is put in the cache",
  ),
  site(
    "G6",
    "studio.tsx",
    "useRecordStudioBoardBatches",
    "retried twice with one key per call (a WeakMap over the variables); refreshes nothing",
  ),

  // support.tsx
  site("G1", "support.tsx", "useCreateSupportGrant", "a grant names its target (`scope`)"),
  site(
    "G5",
    "support.tsx",
    "useSetAcademySuspended",
    "one hook over suspend and reinstate, with the ops refresh list",
  ),
  site(
    "G1",
    "support.tsx",
    "useOperatorTenantPayments",
    "an operator read of a named academy (`tenantId`), audited per fetch and never kept",
  ),
  site(
    "G5",
    "support.tsx",
    "useOperatorTenantAction",
    "one hook over the academy actions (trial, founding offer, note), each its own endpoint",
  ),
  site(
    "G1",
    "support.tsx",
    "useOperatorChangeHistory",
    "an ops filter by academy (`tenantId`) and scope",
  ),
  site(
    "G6",
    "support.tsx",
    "useLockOperatorSession",
    "`mutate()` or a bare reason mapped into the input; refreshes only the session read",
  ),
  site(
    "G3",
    "support.tsx",
    "useExitSupportSession",
    "`mutate` takes a bare id and the server takes no idempotency key",
  ),

  // tenancy.tsx
  site(
    "G6",
    "tenancy.tsx",
    "useSetScopeLevels",
    "refreshed only when applied: a dry run refreshes nothing (the answer decides)",
  ),

  // tours-device.tsx
  site(
    "G6",
    "tours-device.tsx",
    "useDeviceTours",
    "merges a device-local store with the person's settings read",
  ),
  site(
    "G6",
    "tours-device.tsx",
    "useMarkStorySeen",
    "writes the device store first, then a read-merge-write of the setting retried once on conflict",
  ),
  site(
    "G6",
    "tours-device.tsx",
    "useResetTours",
    "clears the device store, then a read-merge-write of the setting retried once on conflict",
  ),
  site(
    "G5",
    "tours-device.tsx",
    "useSetToursAutoplay",
    "reads the setting's row version, then writes it: two calls",
  ),

  // trial-video.tsx
  site(
    "G5",
    "trial-video.tsx",
    "useUploadTrialVideo",
    "asks for the upload, sends signed parts with progress, then starts the analysis",
    "runtime",
  ),
  site(
    "G3",
    "trial-video.tsx",
    "usePlayTrialClip",
    "signs a five-minute link per press with a POST that takes no idempotency key",
  ),

  // wearables.tsx
  site(
    "G5",
    "wearables.tsx",
    "useTeamLoad",
    "combines the team load and the team it belongs to: two endpoints",
  ),
  site(
    "G5",
    "wearables.tsx",
    "useEventLoad",
    "combines the event load and the event: two endpoints",
  ),
  site(
    "G5",
    "wearables.tsx",
    "useWearableWrite",
    "the write under `useDecideSuggestion`: the development domain's endpoint",
  ),
  site(
    "G6",
    "wearables.tsx",
    "useQuoteEpts",
    "a fresh cost quote each time the confirmation opens, taken on a press",
  ),

  // website-pictures-search.tsx
  site(
    "G4",
    "website-pictures-search.tsx",
    "useSitePictureThumb",
    "the client takes the key and a width as two arguments; renewed every 4 minutes",
  ),

  // website-revamp.tsx
  site(
    "G3",
    "website-revamp.tsx",
    "useSaveSiteFormSettings",
    "a settings PUT the server takes no idempotency key for",
  ),
  site(
    "G3",
    "website-revamp.tsx",
    "useCheckWidgetPage",
    "a page check the server takes no idempotency key for",
  ),
  site(
    "G2",
    "website-revamp.tsx",
    "useWidgetConnectPreview",
    "a POST that reads (the approval page's question), not cached",
    "runtime",
  ),
  site(
    "G4",
    "website-revamp.tsx",
    "useSiteImagePreviewUrl",
    "the client takes the key and a width as two arguments",
    "runtime",
  ),
  site(
    "G3",
    "website-revamp.tsx",
    "useMintSitePreviewDocument",
    "a preview handle the server takes no idempotency key for",
  ),

  // workflows.tsx
  site(
    "G5",
    "workflows.tsx",
    "useWorkflowRuns",
    "asks every adopting service for its runs and merges them",
  ),
  site(
    "G5",
    "workflows.tsx",
    "useCancelWorkflowRun",
    "cancels on the run's own service: one hook over each service's cancel endpoint",
  ),
];
