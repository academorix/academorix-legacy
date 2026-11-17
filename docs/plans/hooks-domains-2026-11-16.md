# Hooks: the domains still hand-written (F15, 2026-11-16)

Status: proposal for the build lane to agree with the app lanes. Every app lane imports these hooks, so each
domain below is agreed with them first, then moved in its own pull request. Two domains are converted (see
"Converted so far"); the rest are not.

## Converted so far

On 17 Nov (F15a, defaulted: the two lowest-risk domains, B1 and B2; F15b, the next two, B3 and B4; F15c, the next two, B5 and B6; F15d, the next two, B7 and B8, and the wearables sessions read; F15e, the next two, C1 and C2; F15f, the next three, C3, C4 and C5; F15g, the next three, C6, C7 and C8; F15h, the next two, C9 and C10; F15j, the leftovers of wave A, A2 and A4) eighteen domains moved, and two partly generated ones were finished as far as the rules allow. The proof for each:
`pnpm gen:hooks` then `pnpm gen:hooks:check` current, the typecheck of `packages/academorix/api` clean (0 errors before
and after), and a TypeScript-compiler listing of every exported name and signature of each hand file, plus the same
names as seen through `src/react/index.tsx`, identical before and after.

- B1 Held invites (`held-invites.tsx`): `useHeldInviteCount(enabled = true)` is now generated. The registry gained
  `people.heldInviteCount` (resource `invites`, `GET /people/invites/held-count`), `hooks.config.json` gained the
  entry in the `invites` domain (name kept, `gate`, `key: ["invites", "held-count"]`), and the hand file re-exports the
  hook from `generated/hooks/invites.ts`. `heldInviteKeys` stays in the hand file with its literal type. One
  difference: the generated read's query key is `["invites", "held-count", {}]` (the runtime appends the params).
  Nothing in `apps` or `packages` matches it exactly; every refresh by the old prefix still reaches it.
- B2 Workflows (`workflows.tsx`): nothing to generate. All three hooks (`useWorkflowRuns`, `useWorkflowRun`,
  `useCancelWorkflowRun`) fan out over the notifications and tenancy services, so none is one registry endpoint. They
  moved unchanged to `src/react/custom/workflows.tsx` (import paths only), and the hand file is
  `export * from "./custom/workflows"`. The six workflow endpoints are not in the registry and stay out until a
  service declares a shared resource for them.
- The action catalogue (`docs/api/actions.json`) was not regenerated: its generator refuses to write while five rows
  have an unread handler file (the encore-gen conversions moved them). The hooks generator falls back to the registry
  for a row without a resource, so `gen:hooks:check` is unaffected. Regenerate the catalogue after the inventory.
- B3 Files and avatars (`files.tsx`, `avatars.tsx`), F15b: nothing to generate, both files moved unchanged to
  `src/react/custom/` (import paths only) and the hand files are `export * from "./custom/..."`.
  `useAvatarSeason` composes the effective settings and the tenant context with the season rules.
  `useFileUpload` (the signed-URL upload flow) and `useLogoUrl` are compositions. The two URL reads,
  `useFileDownloadUrl(fileId, variant?)` and `useEntityDocumentUrl(entityId, fileId)`, take positional arguments
  that a generated hook (one params object) cannot keep, and `filesKeys` is a public key helper with its own
  shape, so they stay hand-written too. `files.downloadUrl` and `tenancy.entityDocumentUrl` are not in the registry.
- B4 Policies (`policies.tsx`), F15b: `usePolicies(enabled = true)`, `usePolicyVersions(kind, enabled = true)`,
  `useSavePolicyDraft`, `useStartPolicyFromStarter` and `usePublishPolicy` are generated. The registry gained
  `tenancy.policies`, `tenancy.policyVersions`, `tenancy.savePolicyDraft`, `tenancy.startPolicyFromStarter` and
  `tenancy.publishPolicy` (resource `policies`, the writes invalidate `policies`), `hooks.config.json` gained the
  `policies` domain (names kept; `legacyInvalidates` `admin` and `audit`, as the old `usePageWrite` did), and the hand
  file re-exports `generated/hooks/policies.ts` (the writes under their old names, as `useSaveScopeNode` does).
  `useDiscardPolicyDraft` stays hand-written (`DELETE /policies/:kind/draft` has no idempotency key; the registry
  rejects such a write). Proof: the three write hooks return a type strictly identical to the old one (a
  type-identity check; the printed form differs only in the spelling of the `WithoutKey` alias). Two keys changed:
  the list is `["policies", "list", {}]` and the versions read `["policies", "get", { kind }]`; both still start with
  `["policies"]`, the only root anything refreshes (`useDiscardPolicyDraft` included).
- B5 Video analysis (`skills.tsx`, `trial-video.tsx`, `video.tsx`), F15c: split between generated and hand-written.
  Generated (registry resources `skills`, `video` and `trial-video`, one domain each in `hooks.config.json`):
  the reads `useSkillTeams(enabled = true)`, `useMyVideoJobs(enabled = true)` and `useTrialVideoSettings(enabled = true)`
  (each keeps its old `[root, name]` key through `key`; the last two keep `retry: false`; `skillTeams` is marked
  `sensitive`, so it is never cached: it lists children's first names), and sixteen writes (create, close, start,
  review and delete of skills; create, track identity, approve, delete, calibration and open-in-Studio of video; create,
  track, assess, delete and save-settings of trial video). The hand files re-export them under the old names
  (`useXMutation as useX`). Roots the old writes also refreshed that are not registry resources go through
  `legacyInvalidates`: `athlete` and `development` (review, delete, approve), `studio` (open in Studio) and `audit`
  (trial video). The trial-video writes declare `trial-video` and `trials`. What stays hand-written, moved unchanged to
  `src/react/custom/{skills,video,trial-video}.tsx`: the reads whose argument may be undefined (`useTeamSkillChallenges`,
  `useSkillChallenge`, `useVideoMatches`, `useVideoMatch`, `useMatchIdentities`, `useVideoSummary`,
  `useMatchCalibration`, `useTrialVideoSlot`, `useTrialistVideo`: a generated read types that argument
  `X | null | undefined`, which is a different signature), `useMatchMoment` (rounds the time), the three signed-upload
  compositions (`useRecordSkillAttempt`, `useUploadMatchVideo`, `useUploadTrialVideo`), `usePlayTrialClip`, and the
  `skillsKeys`, `videoKeys` and `trialVideoKeys` helpers. The upload and play endpoints stay out of the registry.
- B6 Stories and wearables (`stories.tsx`, `wearables.tsx`), F15c: `useCreateStoryDraft`, `useEditStoryDraft`,
  `useApproveStoryDraft` and `useDiscardStoryDraft` are generated (registry resource `storyDrafts`, domain `stories`);
  `useConnectFootbar`, `useConfirmFootbarConnect`, `useDisconnectFootbar` and `useFetchEpts` are generated (resource
  `wearables`, each refreshes `wearables`, as the old helper did; the registry says `idempotent`, the hook adds the
  key as the old helper did, although the service marks it optional or unused). Hand-written, moved
  unchanged to `src/react/custom/`: `useStoryDrafts` (maps its filter defaults, takes `(q = {}, enabled = true)`), all
  wearables reads, `useDecideSuggestion` (the client method composes the decision and the suggestions list, two
  endpoints), `useQuoteEpts` and `wearableKeys`. `useWearableSessions` could not move at the time (it moved in F15d, see below): the generator's type reader
  cuts an alias made of several object members (`SessionMatchWire`, a `{ ... } | { ... }` union written over several
  lines) at the first closing brace, so the fixture for the read fails. Fix the reader in `readTypes`
  (`tools/scripts/hooks-generator.mjs`) first, then add the read with `arg: { optional: false }`, `gate` and
  `key: ["wearables", "sessions"]`, and mark it `sensitive` (health-adjacent performance data, per the wearables
  PII table). The wearables service is converted by the encore-gen lane; the five registry entries use the existing
  paths, so a conversion that keeps the wire keeps them valid.
- Proof for B5 and B6: `pnpm gen:hooks` (12 files written) then `pnpm gen:hooks:check` current (78 files), the typecheck
  of `packages/academorix/api` clean (0 errors before and after), the same 1,345 exported names (five hand files and
  `src/react/index.tsx`) before and after, and a strict type-identity file for all 55 value exports of the five hand
  files (deleted after; a negative control failed as expected). `api-compat --base HEAD`: zero wire differences.
  `docs/api/actions.json` regenerated: 27 rows gained `resource` and `invalidates` (nothing else changed).
- B6 follow-up, `useWearableSessions` (F15d): the reader fix (105c7c3bd) made it possible, and it is now generated:
  `useWearableSessions(q, enabled = true)` keeps its exact type (a strict type-identity check against the old type
  passed; only the parameter's name in the generated file is `params`). The registry gained `wearables.wearableSessions`
  (`GET /wearables/sessions`, resource `wearables`, `sensitive`, so it is never cached: health-adjacent performance
  data, as the wearables PII table says), `hooks.config.json` gained the entry (`key: ["wearables", "sessions"]`,
  `arg: { kind: "object", optional: false }`, `gate`) and `custom/wearables.tsx` lost the hand hook. The query key is
  unchanged (`["wearables", "sessions", q]`). One difference on purpose: gcTime 0, as the plan asked.
- B7 Website (`website.tsx`), F15d: nothing to generate, the file moved unchanged to `src/react/custom/website.tsx`
  (import paths and a header note only) and the hand file is `export * from "./custom/website"`. Why: the save, publish
  and revert writes put their answer in the cache (`setQueryData`) and refresh `marketing` by hand (the generator only
  refreshes declared resources); `useSiteReferences` derives a `Set` with `select`; `useSitePreview`, `useMintPreviewView`
  and `endSitePreviewIfOpen` are a token lifecycle with module state (not one endpoint); `useSiteEditorV2(opts)` and the
  two writes with an optional input (`useRevertSiteV2`, `useUnpublishSite`) have argument shapes a generated hook does not
  have. The seven site endpoints stay out of the registry until the service declares a shared resource for them.
- B8 Reports (`reports.tsx`), F15d: split between generated and hand-written. Generated (registry resource `reports`,
  one domain in `hooks.config.json`, `legacyInvalidates: ["audit"]`): the reads `useReportCatalog`, `useTermReviewAthletes`,
  `useSavedReports`, `useReportSchedules`, `useReportRecipients` and `useOwnerSnapshot` (each `(enabled = true)`; the
  snapshot keeps `staleTime: 60000`), `useAttendanceAnalytics(q, enabled = true)` (keeps the previous result), and the
  writes `useSaveReport`, `useRemoveSavedReport` and `useSaveReportSchedule` (they refresh `reports` and `audit`, as the
  old `useReportsWrite` did). Each read keeps its old `[root, name]` through `key`; the term-review athletes read is
  `["reports", "term-review"]`, so a refresh of every term review still reaches it. Hand-written, moved unchanged to
  `src/react/custom/reports.tsx`: the reads with a positional argument (`useAthleteAttendance`, `useTermReview`,
  `useReportDigestPreview`), `useReport` (a POST that only reads), the five dashboard analytics reads
  (`useAnalyticsOverview`, `useAttendanceStats`, `useFinanceStats`, `useEnrollmentStats`, `useEngagementStats`: they take
  a `branchScopeId`, a target scope, which waits for the owner's scope rule; the registry validator would accept the name,
  but wave E says do not start), `useDevelopmentStats` and `useFrontDeskToday` (other services), the two exports
  (`useExportReport` follows the job in the notification centre, `useExportTermReview` hands the file to the screen) and
  `reportKeys`. Reports hold personal data, so the permission checks stay on the server; the reads are not marked
  `sensitive` because the hand hooks did not (that would change caching), say so if the privacy lane wants it.
- Proof for B7, B8 and the wearables read (F15d): `pnpm gen:hooks` (6 files written) then `pnpm gen:hooks:check` current
  (80 files), the typecheck of `packages/academorix/api` clean (0 errors before and after), the same 1,340 exported names
  for `reports.tsx`, `website.tsx`, `wearables.tsx` and `src/react/index.tsx` before and after (the printed form differs
  only in the spelling of the `WithoutKey` alias and in the order of union members), and a strict type-identity file for
  the five changed hooks (`useAttendanceAnalytics`, `useSaveReport`, `useSaveReportSchedule`, `useRemoveSavedReport`,
  `useWearableSessions`; deleted after; a negative control failed as expected). `api-compat --base HEAD`: zero wire
  differences. `docs/api/actions.json` regenerated: 11 rows gained `resource` (nothing else changed).
- C1 Development (`development.tsx`), F15e: split between generated and hand-written. Generated (registry resources
  `development` and `athleteDevelopment`, one domain `development` in `hooks.config.json`): the reads `useTestBattery`,
  `useTestSession`, `useTeamTestBoard`, `useAthletePerformance`, `useNormTable`, `usePathwayBoard`, `useGrading`,
  `useGradingReadiness` (each takes `Id | null | undefined`, nullable), `usePbSuggestions(q?, enabled)`,
  `useAwards(q?, enabled)`, `useGradings(q?, enabled)`, `useScoutingOverview(enabled)` (keeps `retry: false`),
  `useAwardTemplates(enabled)`, `usePathways()`, and the three reads that sit under the `athlete` root
  (`useAthleteAssessments`, `useAthleteGradings`, `useDevelopmentOverview`); and all nineteen writes (norms, test
  results, pb suggestion decision, pathway save, recommend, promote, scouting note, prospect, watch list and entry,
  invite to trial, award template, issue and revoke award, create, update, record result, complete and cancel
  grading). The hand file re-exports them under the old names (`useXMutation as useX`). Every write declares
  `invalidates: ["development"]`; the extra roots the old `useDevelopmentWrite("...", extra)` carried go through
  `legacyInvalidates` in the same order (`decidePbSuggestion`: admin, athlete, family; `promoteAthlete`: admin;
  `inviteProspectToTrial`: enrollment, admin; `recordGradingResult`: athlete, playerCard, goals). The three reads under
  `athlete` are given their own registry resource `athleteDevelopment` and a `key` with the root `athlete`: if they
  shared the resource `development`, every development write would also start refreshing the whole `athlete` root. This
  way the writes refresh exactly what they refreshed before, and `["athlete"]` still reaches the three reads. Hand-written,
  moved unchanged to `src/react/custom/development.tsx`: `useTestSessions(teamId?)` (the client takes an object, the hook
  an id), `useScoutingNotes(subject | null)` (a union subject; a generated read would also accept undefined),
  `useShareAward` and `useExportCertificatesPdf` (one-shot calls, not cached; the second has no idempotency key) and
  `developmentKeys`, a public helper that stays as it was. None of the reads is marked `sensitive` (the old hooks were
  not); scouting, grading and test results are about children, so say so if the privacy lane wants them never cached.
- C2 Documents (`documents.tsx`), F15e: split between generated and hand-written. Generated (registry resource
  `documents`, one domain in `hooks.config.json`): the reads `useDocumentQueue(q?, enabled)` and
  `useSignatureRequests(q?, enabled)` (both keep the previous result), `useMyDocuments(enabled)`,
  `useSignatureRequest(id | null | undefined)`, and the nine writes (`rejectDocument`, `attachDocumentFile`,
  `replaceDocument` (the people service owns it, the registry key is `people.replaceDocument`), `runExpiryReminders`,
  `saveDocumentTemplate`, `sendForSignature`, `signDocument`, `declineSignature`, `cancelSignatureRequest`). The domain's
  `legacyInvalidates` carry the rest of the old list (athlete, admin, frontDesk, family, audit, notifications), so a write
  refreshes the same seven roots in the same order. `rejectDocument` exists in two services (`documents` and `people`);
  the client calls the documents one (`routes-ops.ts`), and that is the registry entry. Hand-written, moved unchanged to
  `src/react/custom/documents.tsx`: `useDocumentTemplates(includeArchived, enabled)` (a boolean argument, the client
  takes an object), `useDocumentTemplateVersions(id | null)` (a generated read would also accept undefined) and
  `documentsKeys` (the console queue tab builds its own query with `documentsKeys.queue`). The two template endpoints stay
  out of the registry. Signed documents are legal records and the old hooks were not `sensitive`, so none is marked;
  signature requests and the document queue carry names and ID scans, so the privacy lane may want it.
- Proof for C1 and C2 (F15e): `pnpm gen:hooks` (6 files written: 2 hook files, 2 fixture files, the fixture index and the
  query keys) then `pnpm gen:hooks:check` current (84 files), the typecheck of `packages/academorix/api` clean (0 errors
  before and after), the same 1,349 exported names (`development.tsx`, `documents.tsx` and `src/react/index.tsx`) before
  and after, a strict type-identity file for all 57 value exports of the two hand files (deleted after; a negative control
  failed as expected: every signature is identical, including the write inputs), `api-compat --base HEAD`: zero wire
  differences, `endpoint-registry` ok. `docs/api/actions.json` regenerated: 49 rows gained `resource` (and `invalidates`
  for the 28 writes); nothing else changed. Test written (not run, box rule):
  `packages/academorix/api/src/react/development-documents-hooks.test.ts` pins the roots the reads sit under and the roots
  every write refreshes.
- Changed query keys (all still start with the old root, so everything that refreshes by root still reaches them; nothing
  in `apps` builds these keys, except the documents queue tab below): a generated read is `[root, name, input]`, where the
  input is the object of the hook (for example `["development", "battery", { teamId }]`, was `["development", "battery",
  teamId]`; `["athlete", "assessments", { athleteId }]`, was `["athlete", athleteId, "assessments"]`; the queue is
  `["documents", "queue", q]`, was `["documents", "queue", state, expiring, athleteId, uploadedBy]`, so `{}` and
  `{ state: "all" }` are now two cache entries). The console documents queue tab runs its own query on
  `documentsKeys.queue("all", expiring, "")`; it no longer shares a cache entry with `useDocumentQueue`, but a write still
  refreshes both through the `documents` root. No `gcTime` changed (nothing is `sensitive`). The write hooks add the
  idempotency key as before.
- Console and mobile screens the check lane should run for C1 and C2: console development (pathways, gradings, awards and
  certificates, scouting, test sessions and the norms editor, the team test board), the athlete profile performance and
  assessments tabs, the staff view that lists gradings; the console documents screen (queue, templates, signature
  requests, reject and replace) and the athlete and guardian documents tabs; mobile development (`app/development`,
  `gradings`, `app/tests`, development components), mobile documents (`app/documents`, sign, upload, checklist, the
  athlete profile documents section) and the document expiry entry.
- C3 Facilities and bookings (`facilities.tsx`), F15f: split between generated and hand-written. Generated (registry
  resource `facilities`, one domain in `hooks.config.json`, `legacyInvalidates` schedule, admin, commerce, orders and
  audit in the old order): the reads `useFacilityBookings(q)` and `useFacilityUtilisation(q)` (both keep the previous
  result and their old keys), `useBookableFacilities(enabled = true)`, `useMyFacilityBookings()` and `useVenues()`, and
  all sixteen writes (update, subdivide, add and remove block, settings, create and cancel booking, book, cancel my
  booking, create series, skip an occurrence, cancel series, settle deposit, save, publish and restore a venue). The hand
  file re-exports them under the old names (`useXMutation as useX`). Hand-written, moved unchanged to
  `src/react/custom/facilities.tsx`: the reads with a positional argument or options (`useFacilities(branchScopeId?)`,
  `useFacilityDay(date, branchScopeId?)`, `useFacilityAvailability(resourceId | null, date, minutes)`,
  `useFacilityHireSeries(status?)`, `useVenueModel(venueId | null, opts)`, `useVenueVersions(venueId | null)`,
  `useVenueLive` with its 15 s poll and `VENUE_LIVE_POLL_MS`), the two previews (`useFacilityBookingPreview`,
  `useFacilityHireSeriesPreview`: POST calls that only read, with no idempotency key, so the registry would refuse
  them), `useDraftVenueFromText` (saves nothing, so it refreshes nothing, which a registry write may not declare) and
  `facilityKeys`. The deposit write (`settleFacilityDeposit`) moves money only on the server (integer minor units, as
  before); the hook only adds the idempotency key and refreshes the same six roots. The three venue writes have no
  idempotency header on the wire (the service ignores the key); the registry says `idempotent` as it did for the
  wearables writes, and the hook adds the key as the old helper did.
- C4 Notifications (`notifications.tsx`), F15f: split between generated and hand-written. Generated (registry resources
  `notifications` for the member's own and `notificationsAdmin` for the console reads, one domain): the reads
  `useNotifications(q?)` (keeps the previous result and the exact key `["notifications", "inbox", q ?? {}]`),
  `useNotificationPreferences()`, `useAdminNotificationSettings()`, `useAdminAudienceOptions()` (keeps its five minute
  `staleTime`) and `useAdminDeliveryLog(q?)`; and nine writes (retry a background job, act on a notification (also
  refreshes events, event and family), update preferences, register a push device, test a channel, update the defaults,
  send an announcement (admin, notifications, announcements), retry a delivery, save template copy). The admin reads keep
  the root `admin` through `key`, which is why they are a second resource: a write that refreshed only `admin` must not
  also refresh the member's `notifications` root. The three admin-only writes therefore carry the synthetic root
  `notificationsAdmin` next to `admin` (a root no query uses; the refresh of it is a no-op). Hand-written, moved unchanged
  to `src/react/custom/notifications.tsx`: `useMarkNotifications` and `useNotificationCounts` (see the next paragraph),
  `useBackgroundJobs`, `useJob`, `useFollowJobs`, `useJobFileDownload`, `useNotificationTemplateCopy`,
  `useEmailBrandingPreview`, `useAudiencePreview` (a POST that only reads), `useSendEmailBrandingTest` (refreshes
  nothing, and a registry write declares at least one root) and `notificationKeys`. The optimistic path stays as it was:
  `useMarkNotifications` patches `["notifications", "inbox"]` by prefix (the generated inbox key starts with it) and the
  badge with `setQueryData` on the exact key `["notifications", "counts"]`. A generated counts read would key the badge
  `["notifications", "counts", {}]` and the patch would miss it, so `useNotificationCounts` stays hand-written beside it;
  convert both once the patch writes by prefix. The nine generated writes are wrapped in the custom file
  (`keepContextType`) so the result type stays what the old shared helper gave it (its mutation context was typed
  `OptimisticContext`; the generated runtime types it `unknown`, and a check showed the two differ). Three entries of
  `notificationKeys` (`adminSettings`, `audienceOptions`, `deliveryLog`) describe the old admin reads and no longer match
  the generated ones; nothing builds a query from them (a comment says so). `notifications.sendEmailBrandingTest`,
  `announcements`, the SMS endpoints (now in marketing) and the workflow-run endpoints are not generated here.
- C5 Marketing (`marketing.tsx`), F15f: split between generated and hand-written. Generated (registry resource
  `marketing`, one domain): the reads `useCampaigns(q?)`, `useCampaign(id | null | undefined)`, `useAudiences()`,
  `useMarketingAudienceOptions()`, `useMarketingTemplates()`, `useMarketingAutomations()`, `useMarketingReport(q?)`,
  `useMarketingSettings()`, `usePersonMarketingConsent(userId | null | undefined)`, `useMyMarketingConsent()`,
  `useReferrals(q?)`, `useMyReferral()` and `useShortLinks()`; and all twenty-four writes, among them `scheduleCampaign`
  and `approveCampaign` (the generated write adds the idempotency key to every call, as the old helper did, and the registry
  marks both `idempotent`). Every write refreshes the whole `marketing` root, as before. The three SMS provider writes
  (`useUpdateSmsProvider`, `useSetSmsCredentials`, `useVerifySmsProvider`) live in the notifications service; they are
  registry entries `notifications.updateSmsProviderConfig`, `setSmsProviderCredentials` and `verifySmsProviderConfig`
  with resource `marketing` and `call` set to the client's method name (`setSmsProviderCredentials` is `sensitive`). The two
  consent reads are marked `sensitive` in the registry: the old hooks had `gcTime: 0`, which `sensitive` keeps, and
  it now also keeps them out of persistence (`meta.persist: false`). Hand-written, moved unchanged to
  `src/react/custom/marketing.tsx`: `useMarketingOverview(opts)`, `useCampaignResults(id, opts)` (the 30 s poll),
  `useSmsProvider(opts)`, `useSiteEditor(opts)` (the website v2 hooks refresh its exact key), `useShortLinkScans(id, days?)`,
  `useMarketingAudiencePreview` (a POST that only reads), `useMarketingReportCsv` (a background job) and `marketingKeys`.
- Proof for C3, C4 and C5 (F15f): `pnpm gen:hooks` (8 files written: 3 hook files, 3 fixture files, the
  fixture index and the query keys) then `pnpm gen:hooks:check` current (90 files), the typecheck of `packages/academorix/api`
  clean (0 errors before and after), the same 33, 25 and 45 exported names of `facilities.tsx`, `notifications.tsx` and
  `marketing.tsx` before and after, and a strict type-identity file for every export, parameters and result type apart
  (a negative control failed as expected; deleted after). `api-compat --base HEAD`: zero wire differences,
  `endpoint-registry` ok. `docs/api/actions.json` regenerated: 72 rows gained `resource` and 49 writes `invalidates`
  (nothing else changed). Test written (not run, box rule):
  `packages/academorix/api/src/react/facilities-notifications-marketing-hooks.test.ts` pins the roots the reads sit under,
  the roots every write refreshes, the notifications keys the optimistic update relies on and the never-cached consent reads.
- Changed query keys (all still start with the old root; a refresh by root reaches them): `["facilities", "bookable"]`,
  `["facilities", "mine"]` and `["facilities", "venues"]` gained a third element `{}`; `["notifications", "preferences"]`
  too; `["admin", "notifications", "settings"]` is `["admin", "notificationSettings", {}]`, `["admin", "notifications",
  "audienceOptions"]` is `["admin", "audienceOptions", {}]`, `["admin", "notifications", "deliveryLog", q]` is
  `["admin", "deliveryLog", q]`; in marketing `["marketing", "campaign", id]` is `["marketing", "campaign", { campaignId }]`,
  `["marketing", "consent", userId]` is `["marketing", "consent", { userId }]`, and audiences, audience-options, templates,
  automations, settings, my-consent, my-referral and short-links gained `{}`. Unchanged: both facilities lists, the inbox,
  the campaign list, the report and the referrals. `gcTime` changed on nothing; `usePersonMarketingConsent` and
  `useMyMarketingConsent` keep `gcTime: 0` and are now also never persisted. Nothing in `apps` builds these keys.
- Console and mobile screens the check lane should run for C3 to C5: console facilities (the list, bookings and the booking
  drawer with its live preview, utilisation, the day board, recurring hires and deposits), the Venue page and the venue
  editor (save, publish, restore, the assistant draft); the bell and inbox (mark as read: the badge and rows must change at
  once, then settle), the notification preferences and the announcement composer, delivery log and template copy
  editor; the marketing overview, campaigns (create, schedule, approve, cancel, test send, results), audiences, templates,
  automations, referrals, short links, consent, the SMS provider settings and the Settings website editor; mobile facilities
  (book, my bookings, cancel), the mobile inbox and badge, notification settings, the push-device registration, the
  invite-a-friend screen (`useMyReferral`) and the marketing consent switch (`useMyMarketingConsent`).
- C6 Messaging (`messaging.tsx`), F15g: split between generated and hand-written. Generated (registry resource
  `messages`, one domain `messaging` in `hooks.config.json`, `legacyInvalidates` notifications and audit, so a write
  refreshes messages, notifications and audit in the old order): `useStartThread`, `useSendBroadcast`,
  `useStartGroup`, `useSendMessage`, `useReplyPrivately`, `useHideMessage`, `useMuteThread`, `useReactToMessage`,
  `useEditMessage`, `usePinThread` and `useArchiveThread` (the hand file re-exports them as `useXMutation as useX`),
  and the generated `useReportMessageMutation`, which the hand-written `useReportMessage` wraps (it still also
  refreshes `safety`). Every write is marked `sensitive` in the registry (messages are special-category; the flag only
  changes reads, it records the intent). Hand-written, moved unchanged to `src/react/custom/messaging.tsx`: all five
  reads (`useMessageInbox`, `useMessageThread`, `useMessageContacts`, `useThreadPreview`, `useMessageSearch`: the
  inbox and a thread follow `/messaging/stream` and poll only while the socket is down, which a generated read cannot
  express; the others take a positional argument, and `messageInbox` carries a `scope` of `mine` or `oversight`, a
  name the generator refuses), `useMarkDelivered` (advisory, refreshes nothing, which a registry write may not
  declare), `useMessagingStream`, `useThreadPresence`, `useThreadTyping` and `messagingKeys`. Privacy (defaulted, the
  row's risk note): every hand-written read now carries `gcTime: 0` and `meta: { persist: false }`, exactly what a
  `sensitive` generated read gets, so no message list, thread, contact list, preview or search result is kept once
  no screen shows it or written to storage. This changes `gcTime` of five reads (from the query client's default to 0)
  and nothing else; no key changed.
- C7 Staff (`staff.tsx`), F15g: split between generated and hand-written. Generated (registry resource `staff`, one
  domain): the read `useStaffInvites()` (keeps `["admin", "staff-invites"]` through `key`; the resource's read root is
  `admin`, so a write that declares `staff` also refreshes `admin`, as every old staff write did) and six writes:
  `useUpdateStaff` (also `team`), `useSetStaffPhoto`, `useSubmitMyStaffPhoto`, `useReviewStaffPhoto` (each also
  `staffPhoto`: the official photo review flow refreshes the same roots as before), `useRevokeStaffInvite` and
  `useImportStaffInvites` (also `notifications` and `audit`). The synthetic root `staff` is refreshed by every
  write and no query uses it. Hand-written, moved unchanged to `src/react/custom/staff.tsx`: the writes with a
  target scope in their input (`useSaveTeam`, `useImportTeams` (also conditional on `dryRun`), `useSaveBranchNotes`
  and `useCreateStaffInvite`, whose client input carries an optional `scopeId`, a name the generator refuses),
  `useAcceptStaffInvite` (refreshes every query), `useBranchStaff(branchScopeId)` (a target scope), the three official
  photo reads `useStaffPhoto`, `useMyStaffPhoto` and `useStaffPhotoQueue` (keyed by academy, batched links, their own
  4 minute cache and `gcTime`), `staffKeys` and `staffPhotoKeys`. The review flow and its server error codes are
  unchanged: the hand file only re-exports, and the strict type check shows the same input and result for
  `useSetStaffPhoto` and `useReviewStaffPhoto`.
- C8 Studio (`studio.tsx`), F15g: mostly stays hand-written. Generated (registry resource `studio`, one domain, all
  `GET`): ten reads, `useStudioTeams(enabled = true)`, `useStudioProps(enabled = true)`, `useMyRoles(enabled = true)`,
  `useStudioDrills(q?)`, `useStudioCurricula(q?)`, and the nullable ones `useStudioCurriculum`, `useStudioPlan`,
  `useStudioLineup`, `useSessionStudio` and `useAthleteEventMap`. Each keeps its old `[root, name]` through `key` (the
  map read is `["studio", "eventMap"]`, the root of both the team and the athlete maps). Hand-written, moved unchanged to
  `src/react/custom/studio.tsx`: every write, on purpose. A Studio write refetches before the caller's own
  `onSuccess` runs (the save of a board opens the new board only after the lists reloaded), carries a mutation key
  and takes a fresh key per call, and its input type has no optional `idempotencyKey`; a generated write refreshes
  on settle, has no mutation key and accepts the optional key, so the signatures would differ and `studio-save.test.ts`
  would lose its subject (`saveStudioBoardOptions` seeds and reads the exact keys of `useStudioBoard` and
  `useStudioBoards`). Those two reads, `useStudioSquad`, `useStudioPlans`, `useStudioLineups`, `useStudioFormations`,
  `useMyRole`, `useTeamEventMap` (positional or optional second arguments), `studioWriteOptions`,
  `saveStudioBoardOptions` and `studioKeys` stay as they were. `proposeStudioBoardChanges` stays a hand-written
  write (it saves nothing and has no registry entry); as the row asks for it to be treated as sensitive, its mutation
  now has `gcTime: 0`, so the proposal that quotes the board is dropped when the screen lets go of it (a change from
  the default of five minutes; nothing else). The one visible difference of a generated nullable read: it is idle for
  `null` and `undefined` as before, but also runs for an empty string id, where `!!id` did not.
- Proof for C6, C7 and C8 (F15g): `pnpm gen:hooks` (12 + 7 + 10 hooks, 3 hook files, 3 fixture files, the fixture index
  and the query keys written) then `pnpm gen:hooks:check` current (96 files), the typecheck of `packages/academorix/api`
  clean (0 errors before and after), the same 22, 18 and 39 exported names of `messaging.tsx`, `staff.tsx` and
  `studio.tsx` before and after (also through `src/react/index.tsx`), and a strict type-identity file for every value
  export (the one generic function, `studioWriteOptions`, by mutual assignability; negative controls failed as
  expected; the scratch files are deleted). `api-compat --base HEAD`: zero wire differences. `endpoint-registry` ok.
  The query-keys baseline (`ci/scripts/query-keys-baseline.json`) was lowered (`check-query-keys --write`).
  `docs/api/actions.json` was NOT regenerated in this run (the facilities agent owns it): the 29 new registry
  entries still need `pnpm api:catalogue` at the commit step. Tests written, not run
  (box rule): `messaging-hooks.test.ts`, `staff-hooks.test.ts` and `studio-hooks.test.ts` in
  `packages/academorix/api/src/react/`; `studio-save.test.ts` is untouched and must stay green.
- Changed query keys (all still start with the old root): generated reads are `[root, name, input]`; the invite list is
  `["admin", "staff-invites", {}]`; `["studio", "teams"]`, `props`, `myRoles` gained `{}`; `["studio", "drills", q ?? {}]`
  and `["studio", "curricula", q ?? {}]` keep their shape; `["studio", "plan", id]` is `["studio", "plan", { id }]`, and
  likewise `lineup`, `curriculum` and `session` (`{ eventId }`); the athlete map was `["studio", "eventMap", "athlete", id]` and is
  `["studio", "eventMap", { athleteId }]`. Nothing in `apps` builds these keys (`studioKeys` is used only inside the api
  package). `gcTime` changed on: the five messaging reads (now 0, never persisted) and the `proposeStudioBoardChanges`
  mutation (0). Nothing in staff or studio changed `gcTime`.
- Console and mobile screens the check lane should run for C6 to C8: console messages (inbox, a thread, new
  message, group, broadcast, reply privately, mute, pin, archive, react, edit, hide, report a message: the safety queue must refresh;
  contact search and full-text search; an unread badge that stays right when the stream drops), mobile messages (the same,
  and the push-delivered acknowledgement); console staff (the invite list, create, revoke and import of invites, edit a
  staff member, team save and import, branch notes), the staff photo flow (submit one's own photo, withdraw, the review
  queue, approve and reject, set or remove a photo on someone's behalf, avatars showing the approved photo) and mobile
  staff photo; console Coach Studio (teams, boards and the save of a board, drills, plans, curricula, lineups, props,
  the session studio, the AI proposal and the session draft, event maps) and the athlete role cards and event map on mobile.
- C9 Support (`support.tsx`), F15h: split between generated and hand-written; names and signatures are identical
  (defaulted: the operator app imports it most, so no app changes). Generated (registry resource `support`, one
  domain, 16 hooks, 5 reads + 5 gated reads + 6 writes): `useSupportGrants`, `useOperatorLeads`, `useOperatorFlags`,
  `useOperatorAnnouncement`, `useOperatorHealth` (re-exported as they are); `useOperatorTenants`,
  `useOperatorSubscriptions`, `useOperatorGrowth`, `useOperatorPayments`, `useOperatorGrants` (the screens pass
  `{ enabled }`, the generated read takes a boolean, so `custom/support.tsx` wraps them in one line each);
  `useCreateSupportTicket`, `usePostSupportTicketMessage`, `useResolveCountryReview`, `useSetGlobalFlag`,
  `useSetAnnouncement`, `useSetUserFlag` (a generated write also accepts an optional idempotency key, which the old
  hooks did not; the wrapper `narrowInput` keeps the old input type and the compiler checks it still fits). Stays
  hand-written in `react/custom/support.tsx`, moved unchanged: the reads that take an id or a route (session,
  grant activity, help, tickets, ticket, intercom and chat identity, an academy, an academy's payments, user flags,
  health history), the grant writes (`createSupportGrant` carries a target `scope`, which the generator refuses as a
  parameter), `useOperatorChangeHistory` (it filters by `tenantId`, refused for the same reason), the writes that
  take an id as the argument (revoke, enter, close, exit), the two academy writes that pick one of several
  endpoints (suspend or reinstate, the eight academy actions) and `useLockOperatorSession` (an identity endpoint).
  `supportKeys` and `opsWriteRefreshes` are still exported and used by the hand writes.
- C10 Theming and onboarding (`theming.tsx`, `onboarding.tsx`), F15h: theming generates its three reads (resource
  `theming`, key roots unchanged): `useTenantTheme`, `useMyAppearance`, `useThemeDraft`; all their signatures are
  already `(enabled = true)`. The writes stay hand-written in `react/custom/theming.tsx` (they write the answer into
  the cache with `setQueryData`, one is optimistic, one also writes the Member Config), and so do the two brand import
  hooks. `themingKeys` is now built from the generated keys, so the cache write and the read always meet on one key.
  Onboarding is the sign-up path (defaulted: keep every hook whose signature or behaviour would change
  hand-written). Generated (domain `onboarding`, resources `connect` and `businessEntities`, 6 hooks):
  `useConnectStatus`, `useConnectPayouts`, `useConnectBalance`, `useBusinessEntities` (all `(enabled = true)`, the
  three Connect reads with `retry: false`, keys unchanged under "admin") and `useCreateBusinessEntity`,
  `useUpdateBusinessEntity` (their input was already `Omit<..., "idempotencyKey"> & { idempotencyKey?: string }`).
  Stays hand-written in `react/custom/onboarding.tsx`, moved unchanged: `useJourney`, the summary, start and save
  position, the analytics, the sample data (reads and both writes), the Connect writes (`startConnectOAuth` has no
  key), the settings pages. `onboardingKeys` is unchanged.
- Proof for C9 and C10 (F15h): `pnpm gen:hooks` (16 + 3 + 6 hooks, 3 hook files, 3 fixture files, the fixture index
  and the query keys written) then `pnpm gen:hooks:check` current (102 files), the typecheck of
  `packages/academorix/api` clean (0 errors before and after), the same 40, 12 and 25 exported names of
  `support.tsx`, `theming.tsx` and `onboarding.tsx` before and after (also through `src/react/index.tsx`), and a strict
  type-identity file for every export (a copy of the old file next to the new one, `Eq<typeof old.x, typeof new.x>`,
  149 comparisons, each also through the index). All 77 pass except the two key constants `supportKeys` and `themingKeys`, whose literal key types
  changed on purpose (listed below); the negative control (two different hooks compared) failed as expected; the
  scratch files are deleted. `api-compat --base HEAD`: zero wire differences. The query-keys baseline
  (`ci/scripts/query-keys-baseline.json`) was lowered and moved to the `custom/` files (`check-query-keys --write`).
  25 entries were added to `services/endpoints.json` (16 support, 3 theming, 3 connect, 3 invoicing entity). `docs/api/actions.json` was NOT regenerated in this run: `pnpm api:catalogue` is needed at the commit step.
  Tests written, not run (box rule): `support-theming-onboarding-hooks.test.ts` in `packages/academorix/api/src/react/`;
  `ops-refresh.test.ts`, `live.test.ts` and `site-features.test.ts` import `supportKeys` and `themingKeys` and must
  stay green.
- Changed query keys (all still start with the old root, except the one called out): generated reads are
  `[root, name, {}]`. Support: `["support","operator","tenants"]` is `["support","operator-tenants",{}]`, and likewise
  `operator-subscriptions`, `operator-growth`, `operator-payments`, `operator-grants`, `operator-leads`,
  `operator-flags`, `operator-announcement`, `operator-health`; `["support","grants"]` is `["support","grants",{}]`; the
  health history is `["support","operator-health","history",days]` so it stays under the health read's prefix.
  The academy payments key moved from `["support","operator","tenant-payments",id]` to `["supportOperatorPayments",id]`
  on purpose: that read is audited (each fetch is a trail row) and the generated writes refresh the whole "support" root.
  Theming: `["theming","tenant"]`, `["theming","appearance"]` and `["theming","draft"]` gained `{}`. Onboarding:
  `["admin","connect-status"]`, `connect-payouts`, `connect-balance` and `business-entities` gained `{}`. Nothing in
  `apps` builds any of these keys (apps use `themingKeys.tenant` in the sign-in prefetch, which follows). Behaviour
  changes: the six generated support writes refresh the whole "support" root (and the operator trail for the
  global flag, announcement and user flag), where the hand hooks refreshed named keys: more refetches of mounted
  support reads, never fewer; generated writes refresh on settle, not on success (the same change as in the earlier
  domains). No `gcTime` changed; no read is marked sensitive.
- Operator, console and mobile screens the check lane should run for C9 and C10: operator (every screen that lists
  academies, subscriptions, growth, payments or grants; the academy page with its actions, the country review, the
  global flags and the user flags, the announcement and the health page with its history; the academy payments
  panel must fetch only when asked and must not refetch after a flag or announcement write), console (the help
  panel, my requests: create a ticket and post a reply, the grant list and a new grant, the Intercom and chat
  widget, the impersonation banner), mobile (my requests, the same two writes), console and mobile theming (the
  Branding page: load, save, reset; the appearance setting; the website editor's staged brand), the sign-in page
  prefetch of the academy theme, and the onboarding fees step (Stripe Connect status, payouts, balance, the
  invoicing entity create and edit) end to end for a new academy.
- A2 Identity leftovers, security, search, trials, person-links, player-card, medical, verification, F15j: three of the
  hand hooks moved (defaulted: move only what is one registry endpoint with the same input and the same refreshes; each
  of the others was read for why it was kept, and stays). Generated: `useSaveMyAvatar` (`identity.saveMyAvatar`, resource
  `me`, refreshes `me`: the hand version was already a one-endpoint write with the same refresh), `useRecordTrialVideoConsent`
  (`people.recordTrialVideoConsent`, resource `trials`, refreshes `trials`, `trial-video`, `admin`, `audit`, the same
  roots `usePageWrite` refreshed) and `useLinkBusinessVerificationParty` (`verification.linkBusinessParty`, refreshes
  `verification`, `admin`, `audit`). Three registry entries were added to `services/endpoints.json`, one config entry each
  in the `identity` and `verification` domains (the trials write needs none); the hand files re-export the generated
  hooks under the old names. Stays hand-written, with the reason: `useRefreshMySecurity` (a query-client helper, no
  endpoint), `useEntitySearch` (the screen rule: trim and idle below two characters, over the generated read),
  `useLookupAcademorixId` (rate limited and logged, no idempotency key on purpose, never a background query, never
  retried), `useCardPortrait` and `useAthleteAvatarUrl` (compose the generated extras read with the file download
  link), `useMedicalProfile` (the client call takes the athlete and an `{ eventId, reason }` pair, which a generated
  read cannot; it keeps `gcTime: 0` through the registry's `sensitive` flag, no refetch on focus, no retry) and
  `useVerifiedBadge` (answers a boolean from one member's badge; display only). Medical and verification reads are
  exactly as sensitive as before: the profile read and the review case read are `sensitive` (never kept once unused, never
  persisted); the roster, team status, my checks, business case, queue and usage reads were not sensitive before and are not
  now (defaulted: unchanged; the privacy lane can raise them with one registry flag each).
- A4 Assistant (`assistant.tsx`), F15j: 32 hooks before, 14 now generated directly, 7 generated behind a one-line wrapper,
  11 hand-written. Registry resources: `assistant` (the plain reads and the cap, grant and guide writes),
  `assistantThreads`, `assistantDrafts` and `assistantWorkflows` (all four in the `assistant` domain). 21 registry
  entries added. Generated and re-exported as they are: `useAssistantAvailability`, `useMyAiCredits`,
  `useAcademyAiCredits`, `useAiAllowances`, `useSidekickSettings`, `useAiHints`, `useAiPermissions`,
  `useAcademyAiFeatures`, `useConnectorGrants`, `useAssistantWorkflows` (all `(enabled = true)`, the stale times
  kept: 5 minutes for availability and hints, one minute for credits, allowances, Sidekick settings, permissions and the
  academy's features) and `useRenameAssistantThread`, `useDeleteAssistantThread`, `useAssistantDraftFeedback`,
  `useSetAssistantWorkflow`. Generated behind a wrapper in `react/custom/assistant.tsx` that keeps the screens'
  arguments: `useAssistantThreads(opts)`, `useAssistantThread(id, enabled)`, `useAiOperatorFeedback(days, enabled)`,
  `useSavedGuides(app, enabled)`, and `useSetMemberAiCap`, `useCreateConnectorGrant`, `useSaveGuide` (`narrowInput`: the
  old input had no idempotency key, the generated write accepts an optional one). Stays hand-written: the writes that
  put the server's answer into the cache (`useSetAiPreferences`, `useAiHintPress`, `useResetAiHints`,
  `useSetAiPermissions`, `useSetAcademyAiFeatures`), `useConnectorConsent` (two arguments), `useAiOperatorSpend` (an
  internal endpoint: not in the generated client, so not a registry row), the three writes that have no idempotency key
  on the server (`useRevokeConnectorGrant`, `useOperatorTicketAiTriage`, `useOperatorAcademyAiHealth`) and the chat
  socket `useAssistantChat`. Sensitive, as the plan says: the saved conversations (`assistantThreads` list and detail)
  and the draft feedback and rename writes are marked `sensitive` in the registry, as the action catalogue already says.
  For the two reads that means `gcTime: 0` and no persistence, new (the hand reads were cached by default). AI output
  never carries special-category data: that rule stays on the server (every draft is screened there); no hook adds
  or caches anything beyond what the server answered, and the cache keeps no thread once its screen closes. `assistantKeys`
  now holds the generated keys, so the hand writes that call `setQueryData` (preferences, hints, permissions, the
  academy's features) meet the read on one key.
- Skipped in wave A on purpose: A1 (competition, match, highlights: `syncMatchEvents` and `voidMatchEvent` need an idempotency
  key in their service first) and A3 (tenancy and scheduling leftovers: `moveSession` and `cancelSession` carry a `scope`,
  which the rule refuses, and the two previews have no key; they wait for the rule decision).
- Proof for A2 and A4 (F15j): `pnpm gen:hooks` (9 files written: 4 hook files, 4 fixture files, the query keys) then
  `pnpm gen:hooks:check` current (102 files), the typecheck of `packages/academorix/api` clean (0 errors before and
  after), and a strict type-identity file for every export of `identity.tsx` (6), `trials.tsx` (8), `verification.tsx`
  (14) and `assistant.tsx` (38): a copy of the old file next to the new one, `Eq<typeof old.x, typeof new.x>`, each also
  through `src/react/index.tsx`, 132 comparisons: all equal except `assistantKeys` (its key literals changed on purpose,
  listed below); the same export names in every file (nothing missing, nothing extra); the negative control (five pairs
  of different hooks) failed as expected; the scratch files are deleted. `api-compat --base HEAD`: zero wire differences.
  The query-keys baseline needed no change (`check-query-keys --write` wrote the same file: none of the moved code held
  an array-literal key). `docs/api/actions.json` was NOT regenerated in this run (it is read only here): `pnpm api:catalogue`
  is needed at the commit step (24 rows gain `resource` and `invalidates`). Tests written, not run (box rule):
  `identity-trials-verification-assistant-hooks.test.ts` in `packages/academorix/api/src/react/`.
- Changed query keys in A4 (A2 changes none: the three writes have no key). The generated reads are `[root, name, {}]`:
  availability `["assistant","availability"]` is now `["assistant","availability",{}]`; credits
  `["assistant","ai-credits","me"]` is `["assistant","my-ai-credits",{}]`, the academy's
  `["assistant","ai-credits","academy"]` is `["assistant","academy-ai-credits",{}]`, allowances
  `["assistant","ai-credits","allowances"]` is `["assistant","ai-allowances",{}]`; the operator feedback
  `["assistant","ai-operator","feedback",days]` is `["assistant","operator-feedback",{days}]`; Sidekick settings,
  hints, permissions and the academy's features gained a trailing `{}` (`["assistant","sidekick"]`, `hints`,
  `permissions`, `academy-features`); connected apps `["assistant","connectors","grants"]` is
  `["assistant","connector-grants",{}]`; saved guides `["assistant","guides",app]` is `["assistant","saved-guides",{app}]`;
  the thread list `["assistantThreads","list",{limit,before}]` no longer carries `before: null` (it is left out) and the
  thread detail with no id is `{id: ""}` no more (the read is idle). Unchanged: the consent keys, the operator spend, the
  workflows read (`["assistantWorkflows","list",{}]`). Only `assistantKeys` builds them in `apps` (`threads` and
  `aiSettings`, both by prefix), and both still match. Behaviour changes: `gcTime: 0` and no persistence on the two thread
  reads; the cap, grant and guide writes refresh the whole `assistant` root where the hand writes refreshed named keys
  (more refetches of mounted reads, never fewer) and refresh on settle, not on success; no other `gcTime` or
  `staleTime` changed.
- Console, mobile and operator screens the check lane should run for A2 and A4: console and mobile avatar picker (save
  a character, the member header refreshes), the console trial video panel (record a consent, granted and refused; the
  trial board and the clip list refresh), the console people verification checks (link a business party), console assistant panel (a
  chat turn, the saved conversations list, open one, rename, delete, thumbs up and down on an answer; closing the panel and
  opening it again fetches the thread again), the Sidekick settings drawer (every tab: preferences save, permissions
  preset, the academy's features, usage with a member cap, workflows opt in and out), the guide save in an answer,
  the console AI credits and allowances cards, mobile AI (chat with its thread list and a deleted thread, settings, usage,
  permissions, connected apps and a new grant, the tours page with saved guides, the AI hint), and the operator AI
  feedback screen.
- Next in order: wave C and wave A (but A1 and A3) are done. Wave D and E wait; A1 needs the idempotency keys in the competition service first, A3 the rule decision.

## Where we are

- 50 domains are generated (`packages/academorix/api/hooks.config.json`, recount on 17 Nov after F15j): 492 hooks in
  `src/generated/hooks/`, and a hand file that re-exports them under the old names.
- 739 hand-written hooks remain in 60 files under `packages/academorix/api/src/react/` and `custom/` (recounted on 17 Nov
  after F15f, as `export function use...` or `export const use...`; the earlier 928 was counted before wave B). That figure includes the hand hooks left in files whose
  domain is only partly generated (assistant 18, identity 0, medical 1, ops-console 6, scheduling 4, tenancy 2,
  verification 1, competition 12, player-card 2, security 1, search 1, trials 0, person-links 1; after F15j the counts for assistant, identity, trials and verification are 18, 0, 0 and 1; the 739 above predates it).
- The generator needs one registry entry per endpoint (`services/endpoints.json`: `resource`, `invalidates`,
  `idempotent`, `sensitive`). The registry holds 487 endpoints (17 Nov, after F15j); the action catalogue (`docs/api/actions.json`)
  lists 1,241 exposed endpoints. So about 1,008 endpoints have no resource yet. Converting a domain means
  first giving its endpoints a resource and invalidations, then writing the `hooks.config.json` domain.
- The generator now reads `resource` and `invalidates` from the catalogue where a row has them
  (`overlayCatalogue` in `tools/scripts/hooks-generator.mjs`). Today the catalogue copies those two fields from
  the registry, so the overlay changes nothing (`gen:hooks:check` stays green, 0 entries differ). It starts to
  matter once a resource is declared at the endpoint (ADR 0050) instead of in `endpoints.json`.

## How the numbers below were made

Read-only counts from a script over `docs/api/actions.json`, `services/endpoints.json` and the sources in
`apps/*`. They are good enough to order the work, not exact:

- "Endpoints" are the `api.<method>` calls found in the hand file, matched to catalogue rows by method name.
  A name used by two services (for example `availability`) can be counted twice.
- "Importers" are the app files (`.ts` and `.tsx` under `apps/console`, `mobile`, `operator`, `sites`, `web`)
  that mention at least one hook name of the file. Only `console`, `mobile` and `operator` import any of these
  hooks; `sites` and `web` import none.
- "Needs" lists what blocks a plain move: a target scope in the input (the tenant-and-scope rule refuses it as a
  hook parameter), a write without an idempotency key (the generator refuses it), or a sensitive endpoint.

## What every domain needs from the app lanes

1. The list of hook names and signatures that must not change (the hand file becomes a re-export; names and
   argument shapes stay).
2. Which query-key roots their own hand hooks or screens invalidate by hand (they go in `key` and
   `legacyInvalidates` until the last domain moves).
3. A yes to the proof: F2 shows zero wire differences, `gen:hooks:check`, typecheck and tests of console,
   mobile and operator for the domain.

## Recommended order

The order is: finish what is already half done, then small single-service domains that only the console or
only mobile imports, then wider ones, then the domains that touch money, safety and identity, then the domains
that need a rule decision first. Within a wave, one domain per pull request.

### Wave A: finish the partly generated domains (registry already has a resource)

| # | Domain (hand file) | Hand hooks left | Hand hooks that would become generated | Importers | Risk |
| --- | --- | --- | --- | --- | --- |
| A1 | Competition and match (`competition.tsx`, `match.tsx`, `highlights.tsx`) | 12 + 9 + 7 | ladders (10 writes), match events, highlights | console 4 files, mobile 8 | Medium. `syncMatchEvents` and `voidMatchEvent` have no idempotency key, so a key must be added in the service first. Match results are shared with families, so a wrong invalidation shows stale scores. |
| A2 | Identity leftovers, security, search, trials, person-links, player-card, medical, verification (the hand hooks still in files that already re-export) | about 12 | the one or two hooks per file that were left because they compose several calls | console about 10 files, mobile 6 | Done in part (F15j): three moved, the rest stay with their reasons (see "Converted so far"). Low to medium. These were kept hand-written on purpose; each needs a look at why before it moves. Medical and verification carry special-category data: keep `gcTime: 0` and no persistence. |
| A3 | Tenancy and scheduling leftovers (`tenancy.tsx`, `scheduling.tsx`) | 2 + 4 | `setScopeLevels`, schedule previews | tenancy: console 5, mobile 1; scheduling: none found by name | Medium. `moveSession` and `cancelSession` take a `scope` (this one or the series), which the rule refuses; the two previews have no idempotency key. Leave these hand-written until the rule decision (wave E). |
| A4 | Assistant (`assistant.tsx`) | 32 | threads, drafts, connector grants, operator spend, triage | console 11 files, mobile 16, operator 4 | Done in part (F15j): 21 of 32 generated, 11 stay hand-written. Medium. Four endpoints are sensitive (threads, draft feedback), 4 writes lack a key, and AI output must never carry special-category data. Highest fan-out of wave A: do it last in the wave, with the mobile and operator lanes. |

### Wave B: small single-service domains, console only or mobile only

| # | Domain (hand file) | Hand hooks | Endpoints (writes) | Importers | Risk |
| --- | --- | --- | --- | --- | --- |
| B1 | Held invites (`held-invites.tsx`) | 1 | 1 (0) | console 1 | Low |
| B2 | Workflows (`workflows.tsx`) | 3 | 1 (0) | console 1 | Low |
| B3 | Avatars (`avatars.tsx`) and files (`files.tsx`) | 1 + 4 | 1 + 2 (0) | console 17, mobile 20 | Low risk, high fan-out. Reads only. Upload helpers (`putWithProgress`) stay hand-written. |
| B4 | Policies (`policies.tsx`) | 6 | 6 (4, all L3) | console 1 | Low to medium. `discardPolicyDraft` needs a key. Policies decide what families agree to, so a stale read is visible. |
| B5 | Video analysis: skills, trial video, video (`skills.tsx`, `trial-video.tsx`, `video.tsx`) | 9 + 10 + 14 | 10 + 10 + 16 (7 + 7 + 8) | console 5 files, mobile 7 | Medium. Footage of children: mark the endpoints sensitive and keep no persistence. Skills reads poll while an attempt is processing (`pollWhile` exists). |
| B6 | Stories and wearables (`stories.tsx`, `wearables.tsx`) | 5 + 14 | 5 + 13 (4 + 5) | console 10, mobile 7 | Medium. Five wearables endpoints (connect, disconnect, quote, fetch) lack a key. Health readings may be special-category: decide `sensitive` per endpoint with the privacy lane. |
| B7 | Website (`website.tsx`) | 8 | 7 (5) | console 7 | Medium. `mintSitePreview` is sensitive; the two preview calls lack a key. |
| B8 | Reports (`reports.tsx`) | 23 | 23 (6) | console 12, mobile 1 | Low to medium. Mostly reads; `runReport` has no key. Reports contain personal data: keep the permission checks server-side as they are. |

### Wave C: wider domains, both apps import them

| # | Domain (hand file) | Hand hooks | Endpoints (writes) | Importers | Risk |
| --- | --- | --- | --- | --- | --- |
| C1 | Development and skills pathways (`development.tsx`) | 40 | 42 (20) | console 9, mobile 6 | Medium. Gradings and awards are live-updating writes, so invalidation lists are long. `exportCertificatesPdf` has no key. |
| C2 | Documents and signatures (`documents.tsx`) | 15 | 18 (10, mostly L2) | console 4, mobile 8 | Medium. Signed documents are legal records; keep `sensitive` correct on signature reads. |
| C3 | Facilities and bookings (`facilities.tsx`) | 23 | 24 (16, mostly L2) | console 8, mobile 2 | Medium. Booking previews and `availability` have no key (they are reads in effect: mark them `GET` or exempt). Deposits touch money. |
| C4 | Notifications (`notifications.tsx`) | 24 | 26 (11) | console 18, mobile 10 | Medium. There is optimistic code (`notifications-optimistic.ts`) that must keep working; test it. |
| C5 | Marketing (`marketing.tsx`) | 44 | 42 (24, 21 are L3) | console 22, mobile 4 | Medium. Sends to families: a wrong invalidation is only stale, but `scheduleCampaign` and `approveCampaign` must keep their keys. |
| C6 | Messaging (`messaging.tsx`) | 21 | 21 (15) | console 6, mobile 9 | Medium to high. Messages are special-category by the PII table: no persistence, `gcTime: 0`. `messageInbox` takes a scope. |
| C7 | Staff (`staff.tsx`) | 16 | 15 (10) | console 19, mobile 4 | Medium. Official staff photos (`setStaffPhoto`, `reviewStaffPhoto`) must keep their review flow; `createStaffInvite` takes a scope. |
| C8 | Studio (`studio.tsx`) | 36 | 38 (17) | console 13, mobile 12 | Medium. `proposeStudioBoardChanges` is sensitive; `studio-save.test.ts` covers the save path and must stay green. |
| C9 | Support (`support.tsx`) | 36 | 23 (7) | console 13, mobile 6, operator 18 | Medium. Operator imports it most: the Ops lane must agree. |
| C10 | Theming and onboarding (`theming.tsx`, `onboarding.tsx`) | 11 + 19 | 9 + 22 (6 + 14, mostly L3) | console 27, mobile 5 | Medium. Onboarding is the sign-up path: a broken hook blocks new academies. `startConnectOAuth` has no key. |

### Wave D: money, safety, identity and the registration path (highest consequence)

| # | Domain (hand file) | Hand hooks | Endpoints (writes) | Importers | Risk |
| --- | --- | --- | --- | --- | --- |
| D1 | Finance (`finance.tsx`) | 30 | 26 (16; 6 are L4) | console 5, mobile 2 | High. Pay runs and expenses move money (integer minor units stay as they are). A missing invalidation shows a wrong balance. Do after the family billing engine settles. |
| D2 | Commerce (`commerce.tsx`) | 119 | 109 (61; 36 are L3) | console 35, mobile 22 | High. The largest file and the billing day-1 surface. Split into at least four pull requests (invoices, plans and prices, orders and shop, payments and ZATCA). `quoteOrder` and `zatcaSandboxCheck` have no key. |
| D3 | Safety (`safety.tsx`) | 50 | 54 (24; 10 are L3, 1 is L4) | console 11, mobile 28 | High. Safeguarding and pickup data: special-category, never cached, never returned by an AI tool. `adminPickupEvents` takes a scope. Move with the safeguarding owner present. |
| D4 | Front desk (`front-desk.tsx`) | 29 | 30 (16) | console 12, mobile 11 | High. Check-in, day passes and visitors cross seven services; `stationLookup` and `lookup` have no key. |
| D5 | Enrollment (`enrollment.tsx`) | 26 | 23 (17, mostly L2) | console 6, mobile 5 | High. Registration decisions and offers; `submitPublicRegistration` is a public endpoint with a scope field. |
| D6 | Academy admin and signup (`academy-admin.tsx`, `signup.tsx`) | 17 + 20 | 17 + 16 (12 + 10) | console 31, mobile 4, operator 2 | High. API keys and reply-to confirmation are sensitive; sign-up calls (`registerAccount`, `resetPassword`) run before a session exists and are exempt from the session rules by design. Probably stay hand-written. |
| D7 | Community (`community.tsx`) | 35 | 36 (18) | console 12, mobile 24 | High. Live posts, comments, reports and moderation; the feed takes a scope; `livePreflight` and `viewStory` lack a key. |
| D8 | Activity (`activity.tsx`) | 14 | 8 (5) | console 10, mobile 1 | Medium. `appPing`, `recordRefs` and `resolveRecordQr` lack a key. |

### Wave E: blocked on a rule decision (do not start)

These carry a target scope (`scopeId`, `scopePath`, `scope`) or an unkeyed write that the generator's rules
refuse. The owner or the build lane decides the rule first (an exemption list in `hooks.config.json`, or a
key added at the service). Until then they stay hand-written.

| Domain (hand file) | Hand hooks | Why blocked | Importers |
| --- | --- | --- | --- |
| Access (`access.tsx`) | 8 | Target scope on reads and writes; `deleteCustomRole` has no key | console 3 |
| Audit (`audit.tsx`) | 6 | Target scope; `verifyAuditChain` has no key | console 7 |
| Settings framework (`settings-fw.tsx`) | 5 | Scope-keyed settings; no `api.` calls found, so it composes other hooks | console 15, mobile 10 |
| The shared index (`index.tsx`: attendance, seasons, registration windows, guardians, structure, transfers) | 70 | Mixed domains in one file; `upsertRegistrationWindow` and `applyOnboardingStructure` take a scope; 31 live writes | console 58 files, mobile 42 |

### Not candidates

`api-context.tsx`, `endpoint-hooks.ts` (the runtime helpers the generated hooks call), `page-write.ts`,
`optimistic.ts`, `keyed-batch.ts`, `batched-refresh.ts`, `gone.ts`, `dismissals.ts`, `tours.ts`, `tours-device.tsx`,
`live.tsx`, `collaboration.tsx`, `history-import.tsx`, `config.tsx`: they hold local state, runtime
helpers or compositions (no single registry endpoint per hook). `config.tsx` (8 hooks over 2 calls, used by
console 31 and mobile 29 files) and `collaboration.tsx` (7 hooks, no direct `api.` call) are worth a second look
with the app lanes, but they are compositions that belong in `react/custom/`, not generated.

## How a domain move goes

1. Agree the hook names and the importers' list with the app lanes (this document is the start).
2. Add the endpoints to the registry with `resource`, `invalidates`, `idempotent`, `sensitive`, and add the
   domain to `hooks.config.json` with `name`, `key` and `legacyInvalidates` as needed.
3. `pnpm gen:hooks`, then replace the hand file with a re-export under the old names. Compositions go in
   `react/custom/`.
4. Proof (run at the end by the check lane): F2 zero wire differences, `pnpm gen:hooks:check`, typecheck and
   tests of console, mobile and operator.

## Recommendation in one line

Start with A1 and A2 (small, registry already knows them), then B1 to B4 together with the console lane, then B5
to B8 with mobile, and bring wave C and D one domain at a time with the app lanes present. Wave E waits for the
scope-parameter rule.
