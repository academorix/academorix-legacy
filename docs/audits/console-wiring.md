# Console wiring audit

TASKLIST 3.12. Which console pages are not wired to a real backend. Audited from code on
`main` at `a2a7253` (2026-10-10), not against staging (no staging sign-in for agents).

## Method

1. **Routes**: every route in `apps/console/src/app/router.tsx`, Settings children included
   (196 rows, overlay drawers included).
2. **Hooks**: the page component's source file plus two levels of its local imports, minus
   shared chrome (`ui`, `nav`, `layout`, `refine/`, assistant, bell, help). Collected:
   `@academorix/api/react` hooks, direct `useApi()` calls, Refine resources (`resource: "…"`,
   `useConsoleList("…")`, the `refine/hooks.ts` wrappers) and `useCustom` URLs
   (`refine/schedule-routes.ts`, `CUSTOM` in `refine/data-provider.ts`). Overlay routes in
   the same file as their parent show "same file as …", because hooks are counted per file.
3. **Endpoint**: hook → `AcademorixClient` method (hook bodies in `packages/academorix/api/src/react`)
   → `HTTP_ROUTES` (`pnpm api:coverage --json`: 538 http, 8 off, 4 session-only).
4. **Exists**: each endpoint matched against the `api()` / `api.raw()` declarations in
   `services/**` (method + path, path params normalised). Every endpoint the console reaches is
   declared.
5. **Stub**: the declaring file was checked for `INTEGRATION(`, `PLACEHOLDER`,
   `settings-stub`, fixtures or demo data, and each hit was read by hand. Most
   `INTEGRATION(042/049)` notes meant "storage moves later" and the endpoint still worked (the
   storage has since moved into the Settings Service: spec 049 task 9, ADR 0026). Only the
   two listed below change what a user sees.
6. **Flags**: `apps/console/src/lib/modules.ts` (route → module key) against `MODULE_FLAGS` in
   `packages/academorix/api/src/flags.ts`. **off** = `pilot: false`, so on staging and production the
   route shows the "Coming soon" page unless `VITE_MODULES_ON` or the tenant's Member Config
   turns it on.

Status: **wired** = every client method the page reaches maps to an http route whose endpoint
is declared in `services/` with no stub marker. **stub** = it reaches a declared endpoint that
is a stand-in. **missing** = the client can't reach a backend. **coming-soon** = the page
renders `ComingSoon` / `PlannedModulePage`.

Result: 192 wired, 1 stub (partial), 1 missing, 2 coming-soon. 98 of 196 routes are behind a
module that is **off** on staging, and every one of those is wired in code.

## Gaps, by priority

1. ~~**Onboarding sample data is a stub**~~ — fixed (front-desk-sample-support):
   `POST /onboarding/sample` now runs `tenancy.seedSampleTenant` / `removeSampleData`, which
   create real rows across services and register them in `sample_records`.
2. **Staff and coaches are wired, but their flags are off and the flag note is stale.**
   `/staff`, `/coaches`, `/staff/invite` and `/coaches/invite` reach `GET /tenancy/staff` and
   `POST /iam/invites`, and both exist. `flags.ts` still says `staff` has "no backend endpoint
   yet". Settings → Users still shows the invite card as a `ComingSoonCard` ("email invites
   arrive in a later release"). Owner decision: turn `staff` / `coaches` on in the pilot. Then
   fix the note and replace the card with a link to the invite flow.
3. **Global ID links have no client path** (`/people/links`). The `services/platform/person-registry`
   endpoints exist, but `person-registry` is not in `DEFAULT_HTTP_SERVICES`, so all five
   methods reject with `NotAvailableError`, even in development. This is blocked on purpose by
   the data-residency decision (N2), and the module is off. Nothing to build until N2 is
   decided.
4. **Operator console usage is partial** (`/operator`). `GET /support/operator/tenants`
   returns `usage.athletes` and `usage.staffLogins` as `null` (`INTEGRATION(PENDING #13)`:
   the counts belong to people and identity). This page is for operators only.
5. **Settings pages that are coming soon by design**: `/settings/billing` (Academorix billing
   is handled offline), `/settings/privacy` (retention, exports, consent policy). Cards inside
   other pages: custom domain (`/settings/domains`), API keys and webhooks
   (`/settings/integrations`), units and ID formats (`/settings/general`).
6. ~~**`/marketing/automations`** renders `<ComingSoon>`~~ — built (TASKLIST S.2): the page and
   `services/comms/marketing` automations API; the `marketing` module flag is still off on staging.
7. **Wired but off on staging** (these need a staging smoke test before a flag flips, not
   code): `bookings`, `staff`, `coaches`, `trials`, `privateSessions`, `attendanceAnalytics`,
   `performance`, `pathways`, `awards`, `wearables`, `studio`, `competition`,
   `medicalRecords` (RTP clearance), `safeguarding`, `credentials`, `accessLog`, `expenses`,
   `payroll`, `financeOps` (finance overview, returns, disputes, cases, wallets, discounts,
   payment plans), `messages`, `marketing`, `reports`, `frontDesk`. Separately, `globalIds` is
   blocked (gap 3).

Not checked: whether handlers return correct data (that needs `encore test` per service or a
staging walk), and runtime-only paths (method names built from strings outside hook bodies).
The help panel's Intercom identity and help settings are `support.*` keys resolved through the
Settings Service (049). That panel is shared chrome, so it is not counted against any route.

## Routes

| Route | Module (staging) | Hooks | Endpoints: service (methods) | Status | Note |
| --- | --- | --- | --- | --- | --- |
| `/sign-in` | — (always) | `useDemoAccounts` | identity (1) | wired | Better Auth (`/auth/*path` raw endpoint) via `@academorix/identity`. |
| `/sign-up` | — (always) | `useCreateAcademy` `useRegisterAccount` `useResendVerification` `useSignupOutbox` `useSignupStatus` `useStartJourney` `useWorkspaceSlugAvailability` | tenancy (2), identity (4), onboarding (1) | wired |  |
| `/forgot-password` | — (always) | `useRequestPasswordReset` | identity (1) | wired |  |
| `/reset-password` | — (always) | `useResetPassword` | identity (1) | wired |  |
| `/session-expired` | — (always) | — | — | wired | Static page, no data. |
| `/signed-out` | — (always) | — | — | wired | Static page, no data. |
| `/onboarding/personal` | — (always) | `useJourney` `useNotificationPreferences` `useUpdateNotificationPreferences` | notifications (3), onboarding (2) | wired |  |
| `/onboarding/academy` | — (always) | `useAcademyPlan` `useAdminSeasons` `useAdminSports` `useAdminStructure` `useBusinessEntities` `useConnectStatus` `useCreateBusinessEntity` `useCreateSeason` `useCreateStaffInvite` `useJourney` `useLoadSampleData` `useSaveSettingsValues` `useSaveTeam` `useSetSportEnabled` `useSettingsValues` `useStartConnectOnboarding` `useUpsertBranch` | tenancy (14), commerce (2), iam (1), onboarding (3) | wired | Sample-data step calls `POST /onboarding/sample`, backed by `tenancy.seedSampleTenant` / `removeSampleData` (real rows, `sample_records` registry). |
| `/` | — (always) | `useAcademyPlan` `useAdminAthletes` `useAdminHouseholds` `useAdminTeams` `useAnalyticsOverview` `useAttendance` `useAttendanceStats` `useCoachToday` `useDevelopmentStats` `useFinanceStats` `useFixtures` `useFrontDeskToday` `useMedicalRoster` `useOnboardingSummary` `useRaiseConcern` `useReceptionBoard` `useSaveAttendance` `useTeam` `useTenantContext` `useTestSessions` | tenancy (5), people (3), reports (3), attendance (2), scheduling (3), development (2), competition (1), frontdesk (2), medical (1), onboarding (1), safety (1) | wired |  |
| `/structure/branches/new` | `structure` (on) | `useAuditLogPages` `useRecordHistory` `useRevealAuditEvent` `useVerifyAuditChain` · refine: `branches` `seasons` | tenancy (6), audit (4) | wired |  |
| `/structure/branches/:id/edit` | `structure` (on) | same file as `/structure/branches/new` | same as `/structure/branches/new` | wired |  |
| `/structure/branches/:id` | `structure` (on) | same file as `/structure/branches/new` | same as `/structure/branches/new` | wired |  |
| `/structure` | `structure` (on) | — | tenancy (1) | wired |  |
| `/seasons/new` | `seasons` (on) | refine: `seasons` `registration-windows` `age-rules` `branches` | tenancy (9) | wired |  |
| `/seasons` | `seasons` (on) | — | tenancy (1) | wired |  |
| `/seasons/:id/windows/new` | `seasons` (on) | refine: `seasons` `registration-windows` `age-rules` `branches` | tenancy (9) | wired |  |
| `/seasons/:id/windows/:windowId` | `seasons` (on) | refine: `seasons` `registration-windows` `age-rules` `branches` | tenancy (9) | wired |  |
| `/seasons/:id/age-rules/new` | `seasons` (on) | refine: `seasons` `registration-windows` `age-rules` `branches` | tenancy (9) | wired |  |
| `/seasons/:id/age-rules/:ruleId` | `seasons` (on) | refine: `seasons` `registration-windows` `age-rules` `branches` | tenancy (9) | wired |  |
| `/seasons/:id` | `seasons` (on) | `useAuditLogPages` `useRecordHistory` `useRevealAuditEvent` `useVerifyAuditChain` · refine: `seasons` `post seasons/rollover` | tenancy (6), audit (4) | wired |  |
| `/settings/organization/entities/new` | — (always) | `useCreateAcademy` · refine: `tenant-settings` `account` `business-entities` `academies` `seasons` `branches` `scope-settings` | tenancy (15) | wired |  |
| `/settings/organization/entities/:entityId` | — (always) | same file as `/settings/organization/entities/new` | same as `/settings/organization/entities/new` | wired |  |
| `/settings/organization/academies/new` | — (always) | same file as `/settings/organization/entities/new` | same as `/settings/organization/entities/new` | wired |  |
| `/settings/organization` | — (always) | same file as `/settings/organization/entities/new` | same as `/settings/organization/entities/new` | wired |  |
| `/settings/general` | — (always) | `useOnboardingSummary` · refine: `scope-settings` `branches` `business-entities` `tenant-settings` | tenancy (7), onboarding (1) | wired | "Units & ID formats" card is a `ComingSoonCard`. |
| `/settings/users` | — (always) | `useAccessGrants` `useChangeAccessGrant` `useGiveAccessGrant` `useRevokeAccessGrant` `useSaveScopeNode` `useSetScopeLevels` · refine: `tenant-settings` `scope-settings` `staff` | iam (4), tenancy (6), identity (1) | wired | Invite card is a `ComingSoonCard` ("email invites arrive in a later release"), although `POST /iam/invites` exists and `/staff/invite` uses it. |
| `/settings/plan` | — (always) | `useAcademyPlan` `useChooseAcademyPlan` · refine: `scope-settings` | tenancy (4) | wired |  |
| `/settings/branding` | — (always) | `useSaveTenantTheme` `useTenantTheme` · refine: `scope-settings` | tenancy (4) | wired | `tenantTheme` / `saveTenantTheme` store the theme as the Settings key `branding.theme` (spec 049, ADR 0026). |
| `/settings/structure` | — (always) | same file as `/settings/users` | same as `/settings/users` | wired |  |
| `/settings/sports/:sportKey` | `sports` (on) | `useGoalSettings` `usePlayerCardSettings` `useSaveGoalSettings` `useSavePlayerCardSettings` · refine: `sports` `seasons` `branches` | tenancy (9), development (4) | wired |  |
| `/settings/sports` | `sports` (on) | `useGoalSettings` `usePlayerCardSettings` `useSaveGoalSettings` `useSavePlayerCardSettings` · refine: `sports` | tenancy (3), development (4) | wired |  |
| `/settings/notifications` | `announcements` (on) | `useAdminNotificationSettings` `useUpdateNotificationDefaults` · refine: `scope-settings` | notifications (2), tenancy (2) | wired |  |
| `/settings/calendar` | — (always) | refine: `post schedule/sync/connect` `post schedule/sync/disconnect` `post schedule/sync/prefs` `scope-settings` `get schedule/board` `get schedule/move-preview` `get schedule/draft-preview` `get schedule/feeds` `post schedule/feeds` `get schedule/sync` `post schedule/feeds/revoke` | scheduling (6), calendar-sync (4), tenancy (2) | wired |  |
| `/settings/safeguarding` | `pickup` (on) | `useAdminPickupEvents` `useSafetySettings` `useSaveAutonomyPolicy` `useSavePickupPolicy` `useSaveRatioRules` · refine: `safety-settings` `scope-settings` | safety (5), tenancy (2) | wired |  |
| `/settings/integrations/footbar` | `wearables` (**off**) | `useEptsTimeline` `useFetchEpts` `useFootbarIntegration` `useQuoteEpts` · refine: `scope-settings` | wearables (8), development (1), tenancy (2) | wired | Wired; hidden on staging by the module flag. |
| `/settings/invoicing` | — (always) | `useAdminOrders` `useInvoicingSettings` `useUpdateZatcaProfile` `useZatcaPreview` · refine: `scope-settings` | commerce (5), tenancy (2) | wired |  |
| `/settings/memberships` | `memberships` (on) | `useCommerceSettings` `useUpdateCommerceSettings` · refine: `scope-settings` | commerce (2), tenancy (2) | wired |  |
| `/settings/audit` | — (always) | `useAuditLogPages` `useRevealAuditEvent` `useVerifyAuditChain` | audit (3) | wired |  |
| `/settings/security` | — (always) | `useEffectiveSettings` `useResetSetting` `useSaveSetting` `useSettingsScopes` · refine: `scope-settings` | settings (4), tenancy (2) | wired | Settings-framework page (spec 049) from generated Form Metadata. |
| `/settings/appearance` | — (always) | same file as `/settings/security` | same as `/settings/security` | wired | Settings-framework page (spec 049) from generated Form Metadata. |
| `/settings/:page/:row` | — (always) | `useLoadedMemberConfig` `useOnboardingSummary` · refine: `scope-settings` `tenant-settings` `seasons` `branches` | tenancy (8), config (1), onboarding (1) | wired | Row drawer of the spec pages above. |
| `/settings/:page` | — (always) | same file as `/settings/:page/:row` | same as `/settings/:page/:row` | wired | Spec pages from `settings/specs.tsx` over `scope-settings` (`GET/PUT` scope settings). `billing`, `privacy` render only a coming-soon card; `domains` (custom domain) and `integrations` (API keys & webhooks) have a coming-soon card. |
| `/settings` | — (always) | — | — | wired | Layout only (`SettingsLayout`); children below. |
| `/athletes/new` | `athletes` (on) | `useAddDocument` `useAdminAthlete` `useAdminAthletes` `useAdminEligibilityPreview` `useAdminInvoices` `useAdminPlans` `useAdminTeams` `useAdminTransferPreview` `useAthleteGoals` `useAttributeSuggestions` `useCompleteTransfer` `useCreateAthlete` `useDecideTransfer` `useEndEnrollment` `useEnrollAthlete` `useFootbarStatus` `useImportAthletes` `useRemoveGuardianLink` `useRequestTransfer` `useSetAthleteStatus` `useSetConsents` `useUpdateAthlete` `useUpdateDocument` `useUpsertGuardianLink` `useVerifyDocument` `useWearableSessions` · refine: `athletes` `documents` `guardians` `transfers` `seasons` `branches` | people (21), commerce (3), tenancy (9), development (2), scheduling (2), wearables (2) | wired |  |
| `/athletes/import` | `athletes` (on) | same file as `/athletes/new` | same as `/athletes/new` | wired |  |
| `/athletes/:id/transfer` | `athletes` (on) | same file as `/athletes/new` | same as `/athletes/new` | wired |  |
| `/athletes/:id` | `athletes` (on) | same file as `/athletes/new` | same as `/athletes/new` | wired |  |
| `/athletes` | `athletes` (on) | `useAdminAthletePage` `useAdminTeams` `useBulkUpdateAthletes` | people (2), tenancy (1) | wired |  |
| `/families/link` | `families` (on) | `useAdminHouseholds` `useAudiences` `useCampaign` `useCreateCampaign` `useMarketingAudiencePreview` `useMarketingSettings` `useMarketingTemplates` `usePersonMarketingConsent` `useRecordMarketingConsent` `useScheduleCampaign` `useStartThread` `useTenantContext` `useTestSendCampaign` `useUpdateCampaign` `useUpsertGuardianLink` · refine: `athletes` `seasons` `branches` | people (5), tenancy (7), marketing (11), messaging (1) | wired |  |
| `/families/:householdId` | `families` (on) | same file as `/families/link` | same as `/families/link` | wired |  |
| `/families` | `families` (on) | same file as `/families/link` | same as `/families/link` | wired |  |
| `/schedule/training` | `schedule` (on) | — | — | wired | Redirect to `/schedule?view=list`. |
| `/schedule/matches/new` | `schedule` (on) | refine: `events` `post schedule/sessions` `get schedule/board` `get schedule/move-preview` `get schedule/draft-preview` `get schedule/feeds` `post schedule/feeds` `get schedule/sync` `post schedule/move` `post schedule/cancel` | scheduling (8), calendar-sync (1) | wired |  |
| `/schedule/matches` | `schedule` (on) | `useAdminEvents` `useAttendanceRegisters` `useFixtures` `useStudioLineups` · refine: `get schedule/board` `get schedule/move-preview` `get schedule/draft-preview` `get schedule/feeds` `post schedule/feeds` `get schedule/sync` `post schedule/move` `post schedule/cancel` | scheduling (8), attendance (1), calendar-sync (1), competition (1), studio (1), tenancy (1) | wired |  |
| `/staff/invite` | `staff` (**off**) | `useAdminTeams` `useCreateStaffInvite` · refine: `users-access` `seasons` `branches` | tenancy (8), iam (1) | wired | Wired; hidden on staging by the module flag. |
| `/staff` | `staff` (**off**) | refine: `staff` | tenancy (1) | wired | Wired (`adminStaff` → `GET /tenancy/staff`; invite → `POST /iam/invites`), but the `staff` flag note in `flags.ts` still says "no backend endpoint yet" — stale. |
| `/development/team-load` | `wearables` (**off**) | `useAdminTeams` `useTeamLoad` | tenancy (2), wearables (1) | wired | Wired; hidden on staging by the module flag. |
| `/development/suggestions` | `wearables` (**off**) | `useAttributeSuggestions` `useDecideSuggestion` | people (1), development (2) | wired | Wired; hidden on staging by the module flag. |
| `/development/performance/record` | `performance` (**off**) | `useAdminTeams` `useAthletePerformance` `useDecidePbSuggestion` `useNormTable` `usePbSuggestions` `useRecordTestResults` `useTeamTestBoard` `useTestSession` `useTestSessions` · refine: `performance-tests` `seasons` `branches` | tenancy (8), people (1), development (8), commerce (1) | wired | Wired; hidden on staging by the module flag. |
| `/development/performance/sessions/:sessionId` | `performance` (**off**) | same file as `/development/performance/record` | same as `/development/performance/record` | wired | Wired; hidden on staging by the module flag. |
| `/development/performance/athletes/:athleteId` | `performance` (**off**) | same file as `/development/performance/record` | same as `/development/performance/record` | wired | Wired; hidden on staging by the module flag. |
| `/development/performance` | `performance` (**off**) | same file as `/development/performance/record` | same as `/development/performance/record` | wired | Wired; hidden on staging by the module flag. |
| `/development/pathways/:pathwayId/promote/:athleteId` | `pathways` (**off**) | `useAddScoutingNote` `useInviteProspectToTrial` `usePathwayBoard` `usePathways` `usePromoteAthlete` `useRecommendForPromotion` `useSaveProspect` `useScoutingNotes` `useScoutingOverview` `useSetWatchListEntry` · refine: `pathways` `scouting` `seasons` `branches` | development (10), tenancy (6), people (1) | wired | Wired; hidden on staging by the module flag. |
| `/development/pathways/prospects/new` | `pathways` (**off**) | same file as `/development/pathways/:pathwayId/promote/:athleteId` | same as `/development/pathways/:pathwayId/promote/:athleteId` | wired | Wired; hidden on staging by the module flag. |
| `/development/pathways/prospects/:prospectId/invite` | `pathways` (**off**) | same file as `/development/pathways/:pathwayId/promote/:athleteId` | same as `/development/pathways/:pathwayId/promote/:athleteId` | wired | Wired; hidden on staging by the module flag. |
| `/development/pathways/notes/new` | `pathways` (**off**) | same file as `/development/pathways/:pathwayId/promote/:athleteId` | same as `/development/pathways/:pathwayId/promote/:athleteId` | wired | Wired; hidden on staging by the module flag. |
| `/development/pathways/subjects/:kind/:id` | `pathways` (**off**) | same file as `/development/pathways/:pathwayId/promote/:athleteId` | same as `/development/pathways/:pathwayId/promote/:athleteId` | wired | Wired; hidden on staging by the module flag. |
| `/development/pathways` | `pathways` (**off**) | same file as `/development/pathways/:pathwayId/promote/:athleteId` | same as `/development/pathways/:pathwayId/promote/:athleteId` | wired | Wired; hidden on staging by the module flag. |
| `/development/awards/issue` | `awards` (**off**) | `useAdminAthletes` `useAwardTemplates` `useAwards` `useIssueAward` `useRevokeAward` `useSaveAwardTemplate` · refine: `awards` `seasons` `branches` | people (2), tenancy (6), development (5) | wired | Wired; hidden on staging by the module flag. |
| `/development/awards/templates/new` | `awards` (**off**) | same file as `/development/awards/issue` | same as `/development/awards/issue` | wired | Wired; hidden on staging by the module flag. |
| `/development/awards/:awardId` | `awards` (**off**) | same file as `/development/awards/issue` | same as `/development/awards/issue` | wired | Wired; hidden on staging by the module flag. |
| `/development/awards` | `awards` (**off**) | same file as `/development/awards/issue` | same as `/development/awards/issue` | wired | Wired; hidden on staging by the module flag. |
| `/development/goals` | `goals` (on) | `useAdminTeams` `useConfirmMilestone` `useDecideGoal` `useDropGoal` `useExtendGoal` `useGoal` `useTeamGoals` | tenancy (2), development (6) | wired |  |
| `/competition/new` | `competition` (**off**) | `useAdminTeams` `useCompetition` `useCompetitions` `useCreateCompetition` `useEnterFixtureResult` `useFixture` `useFixtures` `useSessionStudio` · refine: `fixture-results` `competition-admin` `seasons` `branches` | tenancy (7), competition (6), scheduling (1), studio (1) | wired | Wired; hidden on staging by the module flag. |
| `/competition/:competitionId` | `competition` (**off**) | same file as `/competition/new` | same as `/competition/new` | wired | Wired; hidden on staging by the module flag. |
| `/competition` | `competition` (**off**) | same file as `/competition/new` | same as `/competition/new` | wired | Wired; hidden on staging by the module flag. |
| `/competition/fixtures/:fixtureId` | `competition` (**off**) | same file as `/competition/new` | same as `/competition/new` | wired | Wired; hidden on staging by the module flag. |
| `/competition/fixtures` | `competition` (**off**) | same file as `/competition/new` | same as `/competition/new` | wired | Wired; hidden on staging by the module flag. |
| `/competition/standings` | `competition` (**off**) | same file as `/competition/new` | same as `/competition/new` | wired | Wired; hidden on staging by the module flag. |
| `/coaches/invite` | `coaches` (**off**) | same file as `/staff/invite` | same as `/staff/invite` | wired | Wired; hidden on staging by the module flag. |
| `/coaches` | `coaches` (**off**) | refine: `staff` | tenancy (1) | wired | Same source as `/staff`. |
| `/facilities` | `facilities` (on) | `useAddFacilityBlock` `useFacilities` `useFacilityDay` `useFacilityUtilisation` `useRemoveFacilityBlock` `useSetFacilitySettings` `useSubdivideFacility` `useUpdateFacility` | facilities (8) | wired |  |
| `/schedule/bookings` | `bookings` (**off**) | `useAdminPayers` `useCancelFacilityBooking` `useCreateFacilityBooking` `useFacilities` `useFacilityBookingPreview` `useFacilityBookings` | commerce (1), facilities (5) | wired | Wired; hidden on staging by the module flag. |
| `/people/links` | `globalIds` (**off**) | `useLookupAcademorixId` `usePersonLinks` `useRequestPersonLink` `useSharedPersonRecord` `useWithdrawPersonLink` | person-registry (5) | missing | Endpoints exist in `services/platform/person-registry`, but `person-registry` is not in `DEFAULT_HTTP_SERVICES`, so every call rejects with `NotAvailableError` (data-residency decision N2 pending). |
| `/teams/new` | `teams` (on) | `useAdminSeasons` `useAdminStaff` `useSaveTeam` `useTenantContext` · refine: `branches` `seasons` | tenancy (11) | wired |  |
| `/teams` | `teams` (on) | `useTenantContext` · refine: `teams` | tenancy (3) | wired |  |
| `/teams/rosters/add` | `rosters` (on) | `useAddToRoster` `useAdminAthletes` `useAdminRosters` `useRemoveFromRoster` `useUpdateRosterEntry` · refine: `athletes` `seasons` `branches` | people (6), tenancy (7) | wired |  |
| `/teams/rosters` | `rosters` (on) | same file as `/teams/rosters/add` | same as `/teams/rosters/add` | wired |  |
| `/teams/trials/invite` | `trials` (**off**) | `useConvertTrialCandidate` `useCreateTrialSlot` `useDecideTrialCandidate` `useInviteTrialCandidate` `useRecordTrialAttendance` `useTrialBoard` · refine: `leads` `seasons` `branches` | tenancy (6), people (6) | wired | Wired; hidden on staging by the module flag. |
| `/teams/trials/sessions/new` | `trials` (**off**) | same file as `/teams/trials/invite` | same as `/teams/trials/invite` | wired | Wired; hidden on staging by the module flag. |
| `/teams/trials/:candidateId` | `trials` (**off**) | same file as `/teams/trials/invite` | same as `/teams/trials/invite` | wired | Wired; hidden on staging by the module flag. |
| `/teams/trials` | `trials` (**off**) | same file as `/teams/trials/invite` | same as `/teams/trials/invite` | wired | Wired; hidden on staging by the module flag. |
| `/schedule/private-sessions/new` | `privateSessions` (**off**) | `useAdminAthletes` `useCancelPrivateBooking` `useCreatePrivateBooking` `usePrivateSessions` · refine: `facility-bookings` `seasons` `branches` | people (1), tenancy (6), scheduling (3) | wired | Wired; hidden on staging by the module flag. |
| `/schedule/private-sessions/:bookingId` | `privateSessions` (**off**) | same file as `/schedule/private-sessions/new` | same as `/schedule/private-sessions/new` | wired | Wired; hidden on staging by the module flag. |
| `/schedule/private-sessions` | `privateSessions` (**off**) | same file as `/schedule/private-sessions/new` | same as `/schedule/private-sessions/new` | wired | Wired; hidden on staging by the module flag. |
| `/attendance/registers` | `attendance` (on) | `useAttendance` `useAttendanceRegisters` `useSaveAttendance` `useTeam` | people (1), attendance (3), scheduling (3), tenancy (1) | wired |  |
| `/finance/memberships/:membershipId` | `memberships` (on) | `useAdminMemberships` `useAdminUpdateMembership` | commerce (2) | wired |  |
| `/finance/memberships` | `memberships` (on) | same file as `/finance/memberships/:membershipId` | same as `/finance/memberships/:membershipId` | wired |  |
| `/regions/new` | `regions` (on) | `useAdminRegions` `useArchiveRegion` `useMoveBranchToRegion` `useSaveRegion` `useSetScopeLevels` `useTenancy` · refine: `branches` `seasons` | tenancy (12) | wired |  |
| `/regions/:regionId` | `regions` (on) | same file as `/regions/new` | same as `/regions/new` | wired |  |
| `/regions` | `regions` (on) | same file as `/regions/new` | same as `/regions/new` | wired |  |
| `/schedule/new` | `schedule` (on) | refine: `events` `post schedule/sessions` `get schedule/board` `get schedule/move-preview` `get schedule/draft-preview` `get schedule/feeds` `post schedule/feeds` `get schedule/sync` `post schedule/move` `post schedule/cancel` | scheduling (8), calendar-sync (1) | wired |  |
| `/schedule` | `schedule` (on) | refine: `get schedule/board` `get schedule/move-preview` `get schedule/draft-preview` `get schedule/feeds` `post schedule/feeds` `get schedule/sync` `post schedule/move` `post schedule/cancel` `post schedule/feeds/revoke` | scheduling (8), calendar-sync (1) | wired |  |
| `/finance/new` | `invoices` (on) | `useAdminAthletes` `useIssueInvoice` `useRecordInvoicePayment` `useRemindInvoices` `useVoidInvoices` · refine: `invoices` `seasons` `branches` | people (1), commerce (6), tenancy (6) | wired |  |
| `/finance` | `invoices` (on) | `useAdminAthletes` `useAuditLogPages` `useIssueInvoice` `useRecordHistory` `useRecordInvoicePayment` `useRemindInvoices` `useRevealAuditEvent` `useVerifyAuditChain` `useVoidInvoices` · refine: `invoices` | people (1), commerce (6), audit (4) | wired |  |
| `/finance/expenses/new` | `expenses` (**off**) | `useDecideExpenses` `useExpenses` `useFinanceSetup` `usePayExpenses` `useRecurringExpenses` `useSaveExpenseCategory` `useSaveRecurringExpense` `useSaveVendor` `useSubmitExpense` · refine: `expenses` `seasons` `branches` | finance (9), tenancy (6) | wired | Wired; hidden on staging by the module flag. |
| `/finance/expenses/recurring/new` | `expenses` (**off**) | same file as `/finance/expenses/new` | same as `/finance/expenses/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/expenses/vendors/new` | `expenses` (**off**) | same file as `/finance/expenses/new` | same as `/finance/expenses/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/expenses/categories/new` | `expenses` (**off**) | same file as `/finance/expenses/new` | same as `/finance/expenses/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/expenses/:id` | `expenses` (**off**) | same file as `/finance/expenses/new` | same as `/finance/expenses/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/expenses` | `expenses` (**off**) | same file as `/finance/expenses/new` | same as `/finance/expenses/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/payroll/new` | `payroll` (**off**) | `useAddPayAdjustment` `useApprovePayRun` `useExportPayRun` `useFinanceSetup` `useMarkPayRunPaid` `usePayProfiles` `usePayRun` `usePayRuns` `usePayrollPreview` `usePreparePayRun` `useRemovePayAdjustment` `useSavePayProfile` · refine: `payroll` `seasons` `branches` | finance (12), tenancy (6) | wired | Wired; hidden on staging by the module flag. |
| `/finance/payroll/runs/:id` | `payroll` (**off**) | same file as `/finance/payroll/new` | same as `/finance/payroll/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/payroll/profiles/new` | `payroll` (**off**) | same file as `/finance/payroll/new` | same as `/finance/payroll/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/payroll/profiles/:id` | `payroll` (**off**) | same file as `/finance/payroll/new` | same as `/finance/payroll/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/payroll` | `payroll` (**off**) | same file as `/finance/payroll/new` | same as `/finance/payroll/new` | wired | Wired; hidden on staging by the module flag. |
| `/finance/overview` | `financeOps` (**off**) | `useFinanceOverview` `useFinanceSetup` | finance (2) | wired | Wired; hidden on staging by the module flag. |
| `/attendance/analytics/athletes/:id` | `attendanceAnalytics` (**off**) | `useAthleteAttendance` `useAttendanceAnalytics` `useExportReport` `useReportCatalog` | people (1), reports (4) | wired | Wired; hidden on staging by the module flag. |
| `/attendance/analytics` | `attendanceAnalytics` (**off**) | same file as `/attendance/analytics/athletes/:id` | same as `/attendance/analytics/athletes/:id` | wired | Wired; hidden on staging by the module flag. |
| `/reports/schedules/new` | `reports` (**off**) | `useExportReport` `useRemoveSavedReport` `useReportCatalog` `useReportDigestPreview` `useReportRecipients` `useReportSchedules` `useSaveReportSchedule` `useSavedReports` | reports (8) | wired | Wired; hidden on staging by the module flag. |
| `/reports/schedules/:id` | `reports` (**off**) | same file as `/reports/schedules/new` | same as `/reports/schedules/new` | wired | Wired; hidden on staging by the module flag. |
| `/reports` | `reports` (**off**) | same file as `/reports/schedules/new` | same as `/reports/schedules/new` | wired | Wired; hidden on staging by the module flag. |
| `/reports/:key` | `reports` (**off**) | `useExportReport` `useReport` `useReportCatalog` `useSaveReport` `useSavedReports` | reports (5) | wired | Wired; hidden on staging by the module flag. |
| `/orders/new` | `payments` (on) | `useAdminPayers` `useAdminProducts` `useCreateOrder` `useInvoicingSettings` `useOrderQuote` · refine: `orders` `seasons` `branches` | commerce (5), tenancy (6) | wired |  |
| `/orders/:id` | `payments` (on) | `useAdminOrders` `useAuditLogPages` `useIssueRefund` `useOrder` `useRecordDeskPayment` `useRecordHistory` `useRevealAuditEvent` `useTransitionOrders` `useVerifyAuditChain` · refine: `commerce-refunds` | commerce (5), audit (4) | wired |  |
| `/orders` | `payments` (on) | `useAdminOrders` `useTransitionOrders` | commerce (2) | wired |  |
| `/refunds/new` | `payments` (on) | `useAdminOrders` `useAdminRefunds` `useDecideRefunds` `useIssueRefund` `useOrder` · refine: `commerce-refunds` | commerce (5) | wired |  |
| `/refunds` | `payments` (on) | same file as `/refunds/new` | same as `/refunds/new` | wired |  |
| `/returns` | `financeOps` (**off**) | `useAdminReturns` `useAdvanceReturns` | commerce (2) | wired | Wired; hidden on staging by the module flag. |
| `/disputes/:id` | `financeOps` (**off**) | `useAcceptDisputes` `useAddDisputeEvidence` `useAdminDisputes` `useSubmitDisputeEvidence` | commerce (4) | wired | Wired; hidden on staging by the module flag. |
| `/disputes` | `financeOps` (**off**) | same file as `/disputes/:id` | same as `/disputes/:id` | wired | Wired; hidden on staging by the module flag. |
| `/cases/new` | `financeOps` (**off**) | `useAdminAssignees` `useAdminCases` `useAdminOrders` `useAdminPayers` `useAssignCases` `useCommerceSettings` `useCreateCase` `useResolutionCase` `useUpdateCase` · refine: `cases` `seasons` `branches` | commerce (9), tenancy (6) | wired | Wired; hidden on staging by the module flag. |
| `/cases/:id` | `financeOps` (**off**) | same file as `/cases/new` | same as `/cases/new` | wired | Wired; hidden on staging by the module flag. |
| `/cases` | `financeOps` (**off**) | same file as `/cases/new` | same as `/cases/new` | wired | Wired; hidden on staging by the module flag. |
| `/wallets/adjust` | `financeOps` (**off**) | `useAdjustWallet` `useAdminLedgerSummary` `useAdminPayers` `useAdminWalletActivity` `useAdminWallets` · refine: `wallets` `seasons` `branches` | commerce (5), tenancy (6) | wired | Wired; hidden on staging by the module flag. |
| `/wallets` | `financeOps` (**off**) | same file as `/wallets/adjust` | same as `/wallets/adjust` | wired | Wired; hidden on staging by the module flag. |
| `/discounts/new` | `financeOps` (**off**) | `useAdminDiscounts` `useCommerceSettings` `useSetDiscountsActive` `useUpsertDiscount` · refine: `discounts` `seasons` `branches` | commerce (4), tenancy (6) | wired | Wired; hidden on staging by the module flag. |
| `/discounts/:id` | `financeOps` (**off**) | same file as `/discounts/new` | same as `/discounts/new` | wired | Wired; hidden on staging by the module flag. |
| `/discounts` | `financeOps` (**off**) | same file as `/discounts/new` | same as `/discounts/new` | wired | Wired; hidden on staging by the module flag. |
| `/payment-plans/new` | `financeOps` (**off**) | `useAdminDunning` `useAdminInvoices` `useAdminPaymentPlans` `useCancelPaymentPlans` `useCommerceSettings` `useCreatePaymentPlan` · refine: `payment-plans` `seasons` `branches` | commerce (6), tenancy (6) | wired | Wired; hidden on staging by the module flag. |
| `/payment-plans` | `financeOps` (**off**) | same file as `/payment-plans/new` | same as `/payment-plans/new` | wired | Wired; hidden on staging by the module flag. |
| `/enrollment/leads/new` | `enrollment` (on) | `useAdminLead` `useBookTrial` `useCreateLead` `useLogLeadActivity` `useMoveLead` `useRecordTrial` `useTrialSessions` `useUpdateLead` · refine: `leads` | people (8) | wired |  |
| `/enrollment/leads/:id` | `enrollment` (on) | same file as `/enrollment/leads/new` | same as `/enrollment/leads/new` | wired |  |
| `/enrollment/leads` | `enrollment` (on) | `useAdminLeads` `useEnrollmentStats` `useMe` `useMessageLeads` `useMoveLead` `useUpdateLead` | people (4), reports (1), identity (1) | wired |  |
| `/enrollment/registrations/:id` | `enrollment` (on) | `useAdminRegistration` `useAdminRegistrations` `useDecideRegistration` · refine: `registrations` | people (3) | wired |  |
| `/enrollment/registrations` | `enrollment` (on) | same file as `/enrollment/registrations/:id` | same as `/enrollment/registrations/:id` | wired |  |
| `/enrollment/waitlist` | `enrollment` (on) | `useAdminWaitlist` `useRemoveFromWaitlist` `useRunWaitlist` `useSendOffer` | people (4), tenancy (1) | wired |  |
| `/enrollment/offers` | `enrollment` (on) | `useAdminOffers` `useExtendOffer` `useRespondOffer` `useWithdrawOffer` | people (4) | wired |  |
| `/announcements/new` | `announcements` (on) | `useAdminAudienceOptions` `useAudiencePreview` `useSendAnnouncement` · refine: `announcements` `seasons` `branches` | notifications (5), tenancy (6) | wired |  |
| `/announcements` | `announcements` (on) | `useAnnouncements` · refine: `announcements` | notifications (1) | wired |  |
| `/notifications/log` | `announcements` (on) | `useAdminDeliveryLog` `useRetryDelivery` · refine: `deliveries` | notifications (2) | wired |  |
| `/marketing` | `marketing` (**off**) | — | — | wired | Redirect to `/marketing/campaigns`. |
| `/marketing/campaigns` | `marketing` (**off**) | `useCampaigns` `useMarketingOverview` `useMarketingSettings` | marketing (3) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/campaigns/new` | `marketing` (**off**) | `useAudiences` `useCampaign` `useCampaignResults` `useCreateAudience` `useCreateCampaign` `useMarketingAudienceOptions` `useMarketingAudiencePreview` `useMarketingOverview` `useMarketingSettings` `useMarketingTemplates` `useScheduleCampaign` `useSmsProvider` `useTestSendCampaign` `useUpdateAudience` `useUpdateCampaign` | marketing (14), notifications (1) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/campaigns/:campaignId` | `marketing` (**off**) | `useApproveCampaign` `useCampaign` `useCampaignResults` `useCancelCampaign` `useMarketingSettings` `useMarketingTemplates` | marketing (6) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/campaigns/:campaignId/edit` | `marketing` (**off**) | same file as `/marketing/campaigns/new` | same as `/marketing/campaigns/new` | wired | Wired; hidden on staging by the module flag. |
| `/marketing/automations` | `marketing` (**off**) | `useMarketingAutomations` `useCreateAutomation` `useUpdateAutomation` `useSetAutomationStatus` `useAudiences` `useMarketingTemplates` | marketing (6) | wired | List + editor drawer (`/new`, `/:automationId`); the dispatcher sends. |
| `/marketing/audiences/new` | `marketing` (**off**) | `useAudiences` `useCreateAudience` `useMarketingAudienceOptions` `useMarketingAudiencePreview` `useMarketingSettings` `useUpdateAudience` | marketing (6) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/audiences/:audienceId` | `marketing` (**off**) | same file as `/marketing/audiences/new` | same as `/marketing/audiences/new` | wired | Wired; hidden on staging by the module flag. |
| `/marketing/audiences` | `marketing` (**off**) | `useAudiences` `useMarketingSettings` | marketing (2) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/templates/new` | `marketing` (**off**) | `useCreateMarketingTemplate` `useMarketingSettings` `useMarketingTemplates` `useUpdateMarketingTemplate` | marketing (4) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/templates/:templateId` | `marketing` (**off**) | same file as `/marketing/templates/new` | same as `/marketing/templates/new` | wired | Wired; hidden on staging by the module flag. |
| `/marketing/templates` | `marketing` (**off**) | `useMarketingSettings` `useMarketingTemplates` | marketing (2) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/reports` | `marketing` (**off**) | `useMarketingReport` `useMarketingReportCsv` `useMarketingSettings` | marketing (3) | wired | Wired; hidden on staging by the module flag. |
| `/marketing/settings` | `marketing` (**off**) | `useMarketingSettings` `useSetSmsCredentials` `useSmsProvider` `useUpdateMarketingSettings` `useUpdateSmsProvider` `useVerifySmsProvider` · refine: `scope-settings` | marketing (2), tenancy (2), notifications (4) | wired | Wired; hidden on staging by the module flag. |
| `/messages` | `messages` (**off**) | `useMessageContacts` `useMessageInbox` `useMessageThread` `useReportMessage` `useSendBroadcast` `useSendMessage` `useStartThread` `useThreadPreview` | messaging (8) | wired | Wired; hidden on staging by the module flag. |
| `/documents` | `documents` (on) | `useAdminAthletes` `useCancelSignatureRequest` `useDocumentQueue` `useDocumentTemplates` `useRejectDocument` `useRunExpiryReminders` `useSaveDocumentTemplate` `useSendForSignature` `useSignatureRequest` `useSignatureRequests` `useVerifyDocument` | people (3), documents (9) | wired |  |
| `/health/medical` | `medical` (on) | `useMedicalProfile` `useMedicalRoster` `useRecordClearance` `useRecordInjury` `useUpdateMedicalProfile` | people (1), scheduling (1), medical (5) | wired |  |
| `/health/safeguarding/:caseId` | `safeguarding` (**off**) | `useSafeguardingCase` `useSafeguardingCases` `useSafetySettings` `useUpdateSafeguardingCase` | safety (4) | wired | Wired; hidden on staging by the module flag. |
| `/health/safeguarding` | `safeguarding` (**off**) | same file as `/health/safeguarding/:caseId` | same as `/health/safeguarding/:caseId` | wired | Wired; hidden on staging by the module flag. |
| `/health/incidents/:incidentId/clearance` | `medicalRecords` (**off**) | `useAdminIncidents` `useAdvanceRtp` `useRecordRtpClearance` · refine: `rtp-clearances` `seasons` `branches` | safety (3), tenancy (6) | wired | Wired; hidden on staging by the module flag. |
| `/health/incidents/:incidentId` | `incidents` (on) | same file as `/health/incidents/:incidentId/clearance` | same as `/health/incidents/:incidentId/clearance` | wired |  |
| `/health/incidents` | `incidents` (on) | same file as `/health/incidents/:incidentId/clearance` | same as `/health/incidents/:incidentId/clearance` | wired |  |
| `/health/credentials/new` | `credentials` (**off**) | `useCredentialBoard` `useSaveCredential` · refine: `safety-credentials` `seasons` `branches` | tenancy (6), safety (2) | wired | Wired; hidden on staging by the module flag. |
| `/health/credentials` | `credentials` (**off**) | same file as `/health/credentials/new` | same as `/health/credentials/new` | wired | Wired; hidden on staging by the module flag. |
| `/health/consents` | `consents` (on) | `useConsentReport` | safety (1) | wired |  |
| `/health/access-log` | `accessLog` (**off**) | `useAdminAccessLog` | safety (1) | wired | Wired; hidden on staging by the module flag. |
| `/health/emergency/new` | `emergency` (on) | `useCloseEmergencyBroadcast` `useEmergencyBroadcast` `useEmergencyBroadcasts` `useEmergencyCandidates` `useSendEmergencyBroadcast` · refine: `emergency-broadcasts` `seasons` `branches` | tenancy (6), safety (5), scheduling (3), commerce (1) | wired |  |
| `/health/emergency/:broadcastId` | `emergency` (on) | same file as `/health/emergency/new` | same as `/health/emergency/new` | wired |  |
| `/health/emergency` | `emergency` (on) | same file as `/health/emergency/new` | same as `/health/emergency/new` | wired |  |
| `/ai/:assistant?` | — (always) | — | — | wired | Redirect: opens the assistant panel on the referring page. |
| `/me` | — (always) | `useMyTeams` | tenancy (1) | wired |  |
| `/me/security` | — (always) | — | — | wired | Better Auth client (`identity.*`: 2FA, passkeys, sessions) → `services/platform/identity` `/auth/*path`. |
| `/help/support-access` | — (always) | `useRevokeSupportGrant` `useSupportGrants` | support (2) | wired |  |
| `/operator` | — (always) | `useEnterSupportGrant` `useOperatorGrants` `useOperatorTenants` `useSupportSession` | support (4) | wired | `GET /support/operator/tenants` returns `usage.athletes` / `usage.staffLogins` as `null` (`INTEGRATION(PENDING #13)` in `services/platform/support/operator.ts`). |
| `/studio` | `studio` (**off**) | `useAdminEvents` `useAttachToSession` `useSaveStudioBoard` `useSaveStudioLineup` `useSaveStudioPlan` `useStudioBoard` `useStudioBoards` `useStudioLineups` `useStudioPlans` `useStudioTeams` | scheduling (3), studio (9), tenancy (1) | wired | Wired; hidden on staging by the module flag. |
| `/studio/boards/:id` | `studio` (**off**) | `useAdminEvents` `useAttachToSession` `useLiveBoardsEnabled` `useLiveDoc` `usePresenceRoom` `useSaveStudioBoard` `useStudioBoard` `useStudioSquad` `useStudioTeams` | scheduling (3), studio (5), tenancy (1) | wired | Wired; hidden on staging by the module flag. |
| `/studio/plans/:id` | `studio` (**off**) | `useAdminEvents` `useArchiveStudioItem` `useAttachToSession` `useSaveStudioPlan` `useStudioDrills` `useStudioPlan` `useStudioTeams` | scheduling (3), studio (6), tenancy (1) | wired | Wired; hidden on staging by the module flag. |
| `/studio/lineups/:id` | `studio` (**off**) | `useAdminEvents` `useArchiveStudioItem` `useAttachToSession` `useSaveStudioLineup` `useStudioLineup` `useStudioSquad` | scheduling (3), studio (5), tenancy (1) | wired | Wired; hidden on staging by the module flag. |
| `/studio/drills` | `studio` (**off**) | `useAdminEvents` `useArchiveStudioItem` `useAttachToSession` `useForkStudioDrill` `useSaveStudioBoard` `useSaveStudioDrill` `useStudioBoard` `useStudioDrills` `useStudioTeams` | scheduling (3), studio (8), tenancy (1) | wired | Wired; hidden on staging by the module flag. |
| `/front-desk` | `frontDesk` (**off**) | `useDeskCheckIn` `useDeskVerifyPickup` `useReceptionBoard` `useWalkInLookup` | scheduling (2), frontdesk (4) | wired | Wired; hidden on staging by the module flag. |
| `/front-desk/visitors/new` | `frontDesk` (**off**) | `useAdminPayers` `useAssignVisitorEscort` `useCheckInVisitor` `useCheckOutVisitor` `useDayPassVenues` `useDayPasses` `useRedeemDayPass` `useSellDayPass` `useVisitorLog` · refine: `visitors` `seasons` `branches` | commerce (2), tenancy (6), frontdesk (8) | wired | Wired; hidden on staging by the module flag. |
| `/front-desk/visitors/day-pass` | `frontDesk` (**off**) | same file as `/front-desk/visitors/new` | same as `/front-desk/visitors/new` | wired | Wired; hidden on staging by the module flag. |
| `/front-desk/visitors` | `frontDesk` (**off**) | same file as `/front-desk/visitors/new` | same as `/front-desk/visitors/new` | wired | Wired; hidden on staging by the module flag. |
| `/front-desk/approvals` | `frontDesk` (**off**) | `useDecideApprovals` | frontdesk (2), people (1), commerce (1), tenancy (2) | wired | Wired; hidden on staging by the module flag. |
| `/*` | — (always) | — | — | wired | `NotFoundRoute`: "Page not found" (every nav href has its own route; the planned scaffold is deleted). |

## Appendix: client methods the console reaches

Each method once (423), with its endpoint as `packages/academorix/api/src/http/routes*.ts` documents it and the `services/` file that declares it.

| Client method | Endpoint (per `packages/academorix/api/src/http/routes*.ts`) | Declared in | Check |
| --- | --- | --- | --- |
| `academyPlan` | `GET /tenancy/plan` | `services/platform/tenancy/plans.ts` | wired |
| `acceptDisputes` | `POST /commerce/admin/disputes/accept` | `services/money/commerce/api-admin.ts` | wired |
| `accessGrants` | `GET /iam/grants` | `services/platform/iam/api.ts` | wired |
| `account` | `GET /account` | `services/platform/tenancy/account.ts` | wired |
| `accountAcademies` | `GET /account/academies` | `services/platform/tenancy/account.ts` | wired |
| `addDisputeEvidence` | `POST /commerce/admin/disputes/:id/evidence` | `services/money/commerce/api-admin.ts` | wired |
| `addDocument` | `POST /people/athletes/:athleteId/documents` | `services/academy/people/documents.ts` | wired |
| `addFacilityBlock` | `POST /facilities/blocks` | `services/academy/facilities/api.ts` | wired |
| `addPayAdjustment` | `POST /finance/pay-runs/:id/adjustments` | `services/money/finance/api.ts` | wired |
| `addScoutingNote` | `POST /development/scouting/notes` | `services/coaching/development/api-scouting.ts` | wired |
| `addToRoster` | `POST /people/rosters/entries` | `services/academy/people/rosters.ts` | wired |
| `adjustWallet` | `POST /commerce/admin/wallets/adjust` | `services/money/commerce/api-admin.ts` | wired |
| `adminAccessLog` | `GET /safety/admin/access-log` | `services/care/safety/console.ts` | wired |
| `adminAssignees` | `GET /commerce/admin/assignees` | `services/money/commerce/api-admin.ts` | wired |
| `adminAthlete` | `GET /people/athletes/:id` | `services/academy/people/athletes.ts` | wired |
| `adminAthletePage` | `GET /people/athletes` | `services/academy/people/athletes.ts` | wired |
| `adminAthletes` | `GET /people/athletes (every page)` | `services/academy/people/athletes.ts` | wired |
| `adminAudienceOptions` | `GET /notifications/admin/audience/options` | `services/platform/notifications/api.ts` | wired |
| `adminCases` | `GET /commerce/admin/cases` | `services/money/commerce/api-admin.ts` | wired |
| `adminDeliveryLog` | `GET /notifications/admin/deliveries` | `services/platform/notifications/api.ts` | wired |
| `adminDiscounts` | `GET /commerce/admin/discounts` | `services/money/commerce/api-admin.ts` | wired |
| `adminDisputes` | `GET /commerce/admin/disputes` | `services/money/commerce/api-admin.ts` | wired |
| `adminDunning` | `GET /commerce/admin/dunning` | `services/money/commerce/api-admin.ts` | wired |
| `adminEligibilityPreview` | `POST /people/eligibility-preview` | `services/academy/people/placements.ts` | wired |
| `adminEvents` | `GET /events?view=coach` | `services/academy/scheduling/api.ts` | wired |
| `adminExpenses` | `GET /finance/expenses` | `services/money/finance/api.ts` | wired |
| `adminHouseholds` | `GET /people/households` | `services/academy/people/households.ts` | wired |
| `adminIncidents` | `GET /safety/admin/incidents` | `services/care/safety/console.ts` | wired |
| `adminInvoices` | `GET /commerce/admin/invoices` | `services/money/commerce/api-billing.ts` | wired |
| `adminLead` | `GET /people/leads/:id` | `services/academy/people/crm/leads.ts` | wired |
| `adminLeads` | `GET /people/leads` | `services/academy/people/crm/leads.ts` | wired |
| `adminLedgerSummary` | `GET /commerce/admin/ledger/summary` | `services/money/commerce/api-admin.ts` | wired |
| `adminMemberships` | `GET /commerce/admin/memberships` | `services/money/commerce/api-billing.ts` | wired |
| `adminNotificationSettings` | `GET /notifications/admin/settings` | `services/platform/notifications/api.ts` | wired |
| `adminOffers` | `GET /people/offers` | `services/academy/people/crm/waitlist.ts` | wired |
| `adminOrders` | `GET /commerce/admin/orders` | `services/money/commerce/api-admin.ts` | wired |
| `adminOverview` | `GET /people/athletes + /tenancy/teams + /reports/snapshot + /events` | `services/academy/people/athletes.ts`, `services/platform/tenancy/console.ts`, `services/insights/reports/api.ts`, `services/academy/scheduling/api.ts` | wired |
| `adminPayers` | `GET /commerce/admin/payers` | `services/money/commerce/api-billing.ts` | wired |
| `adminPaymentPlans` | `GET /commerce/admin/payment-plans` | `services/money/commerce/api-admin.ts` | wired |
| `adminPickupEvents` | `GET /safety/admin/pickups` | `services/care/safety/console.ts` | wired |
| `adminPlans` | `GET /commerce/plans` | `services/money/commerce/api-admin.ts` | wired |
| `adminProducts` | `GET /commerce/admin/products` | `services/money/commerce/api-admin.ts` | wired |
| `adminRefunds` | `GET /commerce/admin/refunds` | `services/money/commerce/api-admin.ts` | wired |
| `adminRegions` | `GET /tenancy/regions` | `services/platform/tenancy/console.ts` | wired |
| `adminRegistration` | `GET /people/registrations/:id` | `services/academy/people/crm/registrations.ts` | wired |
| `adminRegistrations` | `GET /people/registrations` | `services/academy/people/crm/registrations.ts` | wired |
| `adminReturns` | `GET /commerce/admin/returns` | `services/money/commerce/api-admin.ts` | wired |
| `adminRolloverPreview` | `GET /tenancy/rollover/preview` | `services/platform/tenancy/seasons-rules.ts` | wired |
| `adminRosters` | `GET /people/rosters` | `services/academy/people/rosters.ts` | wired |
| `adminSeason` | `GET /tenancy/seasons/:id` | `services/platform/tenancy/console.ts` | wired |
| `adminSeasons` | `GET /tenancy/seasons` | `services/platform/tenancy/console.ts` | wired |
| `adminSports` | `GET /tenancy/sports` | `services/platform/tenancy/console.ts` | wired |
| `adminStaff` | `GET /tenancy/staff` | `services/platform/tenancy/console.ts` | wired |
| `adminStructure` | `GET /tenancy/structure` | `services/platform/tenancy/console.ts` | wired |
| `adminTeams` | `GET /tenancy/teams + GET /events` | `services/platform/tenancy/console.ts`, `services/academy/scheduling/api.ts` | wired |
| `adminTransferPreview` | `GET /people/transfer-preview` | `services/academy/people/placements.ts` | wired |
| `adminUpdateMembership` | `PUT /commerce/admin/memberships/:id` | `services/money/commerce/api-billing.ts` | wired |
| `adminWaitlist` | `GET /people/waitlist` | `services/academy/people/crm/waitlist.ts` | wired |
| `adminWalletActivity` | `GET /commerce/admin/wallet-activity` | `services/money/commerce/api-wallets.ts` | wired |
| `adminWallets` | `GET /commerce/admin/wallets` | `services/money/commerce/api-wallets.ts` | wired |
| `advanceReturns` | `POST /commerce/admin/returns/advance` | `services/money/commerce/api-admin.ts` | wired |
| `advanceRtp` | `PUT /safety/incidents/:incidentId/rtp` | `services/care/safety/coach.ts` | wired |
| `analyticsOverview` | `GET /reports/analytics/overview` | `services/insights/reports/analytics.ts` | wired |
| `announcements` | `GET /notifications/announcements` | `services/platform/notifications/api.ts` | wired |
| `approvals` | `GET /front-desk/approvals` | `services/academy/front-desk/approvals.ts` | wired |
| `approveCampaign` | `PUT /marketing/campaigns/:campaignId/approve` | `services/comms/marketing/api-campaigns.ts` | wired |
| `approvePayRun` | `PUT /finance/pay-runs/:id/approve` | `services/money/finance/api.ts` | wired |
| `archiveRegion` | `PUT /tenancy/regions/:regionId/archive` | `services/platform/tenancy/console.ts` | wired |
| `archiveStudioItem` | `PUT /studio/items/:kind/:id/archive` | `services/coaching/studio/sessions.ts` | wired |
| `assignCases` | `POST /commerce/admin/cases/assign` | `services/money/commerce/api-admin.ts` | wired |
| `assignVisitorEscort` | `PUT /front-desk/visitors/:visitorId/escort` | `services/academy/front-desk/visitors.ts` | wired |
| `athlete` | `GET /people/athletes/:id/profile (+ attendance)` | `services/academy/people/athletes.ts` | wired |
| `athleteAttendance` | `GET /reports/athletes/:athleteId/attendance` | `services/insights/reports/api.ts` | wired |
| `athleteGoals` | `GET /development/athletes/:athleteId/goals` | `services/coaching/development/api-goals.ts` | wired |
| `athletePerformance` | `GET /development/athletes/:athleteId/performance` | `services/coaching/development/api-tests.ts` | wired |
| `attachToSession` | `POST /studio/attach` | `services/coaching/studio/sessions.ts` | wired |
| `attendance` | `GET /attendance/:eventId` | `services/academy/attendance/api.ts` | wired |
| `attendanceAnalytics` | `GET /reports/attendance` | `services/insights/reports/api.ts` | wired |
| `attendanceRegisters` | `GET /events + GET /attendance/registers` | `services/academy/scheduling/api.ts`, `services/academy/attendance/api.ts` | wired |
| `attendanceStats` | `GET /reports/analytics/attendance` | `services/insights/reports/analytics.ts` | wired |
| `attributeSuggestions` | `GET /development/wearable-suggestions` | `services/coaching/development/api-tests.ts` | wired |
| `audienceOptions` | `GET /marketing/audience-options` | `services/comms/marketing/api-library.ts` | wired |
| `audiences` | `GET /marketing/audiences` | `services/comms/marketing/api-library.ts` | wired |
| `auditLog` | `GET /audit/log` | `services/platform/audit/api.ts` | wired |
| `awards` | `GET /development/awards` | `services/coaching/development/api-awards.ts` | wired |
| `awardTemplates` | `GET /development/award-templates` | `services/coaching/development/api-awards.ts` | wired |
| `bookTrial` | `POST /people/leads/:id/trial` | `services/academy/people/crm/leads.ts` | wired |
| `bulkUpdateAthletes` | `POST /people/athletes/bulk` | `services/academy/people/athletes.ts` | wired |
| `businessEntities` | `GET /account/entities` | `services/platform/tenancy/account.ts` | wired |
| `calendarFeeds` | `GET /calendar/feeds` | `services/academy/scheduling/feeds.ts` | wired |
| `calendarSync` | `GET /calendar-sync` | `services/academy/calendar-sync/state.ts` | wired |
| `campaign` | `GET /marketing/campaigns/:campaignId` | `services/comms/marketing/api-campaigns.ts` | wired |
| `campaignResults` | `GET /marketing/campaigns/:campaignId/results` | `services/comms/marketing/api-campaigns.ts` | wired |
| `campaigns` | `GET /marketing/campaigns` | `services/comms/marketing/api-campaigns.ts` | wired |
| `cancelCampaign` | `PUT /marketing/campaigns/:campaignId/cancel` | `services/comms/marketing/api-campaigns.ts` | wired |
| `cancelFacilityBooking` | `PUT /facilities/bookings/:bookingId/cancel` | `services/academy/facilities/api.ts` | wired |
| `cancelPaymentPlans` | `POST /commerce/admin/payment-plans/cancel` | `services/money/commerce/api-admin.ts` | wired |
| `cancelPrivateBooking` | `PUT /private-sessions/bookings/:id/cancel` | `services/academy/scheduling/private-sessions.ts` | wired |
| `cancelSession` | `POST /schedule/cancel` | `services/academy/scheduling/api.ts` | wired |
| `cancelSignatureRequest` | `PUT /documents/signature-requests/:requestId/cancel` | `services/care/documents/api.ts` | wired |
| `changeAccessGrant` | `PATCH /iam/grants/:id` | `services/platform/iam/api.ts` | wired |
| `checkInVisitor` | `POST /front-desk/visitors` | `services/academy/front-desk/visitors.ts` | wired |
| `checkOutVisitor` | `PUT /front-desk/visitors/:visitorId/check-out` | `services/academy/front-desk/visitors.ts` | wired |
| `chooseAcademyPlan` | `POST /tenancy/plan/choose` | `services/platform/tenancy/plans.ts` | wired |
| `closeEmergencyBroadcast` | `PUT /safety/emergency-broadcasts/:id/close` | `services/care/safety/console.ts` | wired |
| `coachToday` | `GET /events?view=coach (+ registers)` | `services/academy/scheduling/api.ts` | wired |
| `commerceSettings` | `GET /commerce/admin/settings` | `services/money/commerce/api-admin.ts` | wired |
| `competition` | `GET /competition/competitions/:id` | `services/academy/competition/api.ts` | wired |
| `competitions` | `GET /competition/competitions` | `services/academy/competition/api.ts` | wired |
| `completeTransfer` | `PUT /people/transfers/:transferId/complete` | `services/academy/people/placements.ts` | wired |
| `confirmFootbarConnect` | `POST /wearables/footbar/confirm` | `services/coaching/wearables/connect.ts` | wired |
| `confirmMilestone` | `PUT /development/goals/:goalId/confirm` | `services/coaching/development/api-goals.ts` | wired |
| `connectCalendar` | `POST /calendar-sync/connect` | `services/academy/calendar-sync/api.ts` | wired |
| `connectFootbar` | `POST /wearables/footbar/connect` | `services/coaching/wearables/connect.ts` | wired |
| `connectStatus` | `GET /commerce/admin/connect` | `services/money/commerce/api-connect.ts` | wired |
| `consentReport` | `GET /safety/admin/consents` | `services/care/safety/console.ts` | wired |
| `convertTrialCandidate` | `PUT /people/trials/candidates/:candidateId/convert` | `services/academy/people/trials/trials.ts` | wired |
| `createAcademy` | `POST /signup/academy` | `services/platform/tenancy/signup.ts` | wired |
| `createAthlete` | `POST /people/athletes` | `services/academy/people/athletes.ts` | wired |
| `createAudience` | `POST /marketing/audiences` | `services/comms/marketing/api-library.ts` | wired |
| `createBusinessEntity` | `POST /account/entities` | `services/platform/tenancy/account.ts` | wired |
| `createCalendarFeed` | `POST /calendar/feeds` | `services/academy/scheduling/feeds.ts` | wired |
| `createCampaign` | `POST /marketing/campaigns` | `services/comms/marketing/api-campaigns.ts` | wired |
| `createCase` | `POST /commerce/admin/cases` | `services/money/commerce/api-admin.ts` | wired |
| `createCompetition` | `POST /competition/competitions` | `services/academy/competition/api.ts` | wired |
| `createFacilityBooking` | `POST /facilities/bookings` | `services/academy/facilities/api.ts` | wired |
| `createLead` | `POST /people/leads` | `services/academy/people/crm/leads.ts` | wired |
| `createMarketingTemplate` | `POST /marketing/templates` | `services/comms/marketing/api-library.ts` | wired |
| `createOrder` | `POST /commerce/admin/orders` | `services/money/commerce/api-admin.ts` | wired |
| `createPaymentPlan` | `POST /commerce/admin/payment-plans` | `services/money/commerce/api-admin.ts` | wired |
| `createPrivateBooking` | `POST /private-sessions/bookings` | `services/academy/scheduling/private-sessions.ts` | wired |
| `createSeason` | `POST /tenancy/seasons` | `services/platform/tenancy/console.ts` | wired |
| `createSessions` | `POST /schedule/sessions` | `services/academy/scheduling/api.ts` | wired |
| `createStaffInvite` | `POST /iam/invites` | `services/platform/iam/invites.ts` | wired |
| `createTrialSlot` | `POST /people/trials/slots` | `services/academy/people/trials/trials.ts` | wired |
| `credentialBoard` | `GET /safety/credentials` | `services/care/safety/console.ts` | wired |
| `dayPasses` | `GET /front-desk/day-passes` | `services/academy/front-desk/passes.ts` | wired |
| `dayPassVenues` | `GET /front-desk/day-pass-venues` | `services/academy/front-desk/passes.ts` | wired |
| `decideApprovals` | `POST /front-desk/approvals/decide` | `services/academy/front-desk/approvals.ts` | wired |
| `decideExpenses` | `POST /finance/expenses/decide` | `services/money/finance/api.ts` | wired |
| `decideGoal` | `PUT /development/goals/:goalId/decision` | `services/coaching/development/api-goals.ts` | wired |
| `decidePbSuggestion` | `PUT /development/suggestions/:suggestionId/decision` | `services/coaching/development/api-tests.ts` | wired |
| `decideRefunds` | `POST /commerce/admin/refunds/decide` | `services/money/commerce/api-admin.ts` | wired |
| `decideRegistration` | `PUT /people/registrations/:id/decision` | `services/academy/people/crm/registrations.ts` | wired |
| `decideSuggestion` | `PUT /development/suggestions/:suggestionId/decision + GET /development/wearable-suggestions` | `services/coaching/development/api-tests.ts` | wired |
| `decideTransfer` | `PUT /people/transfers/:transferId/decision` | `services/academy/people/placements.ts` | wired |
| `decideTrialCandidate` | `PUT /people/trials/candidates/:candidateId/decision` | `services/academy/people/trials/trials.ts` | wired |
| `deskCheckIn` | `POST /front-desk/check-in` | `services/academy/front-desk/reception.ts` | wired |
| `deskVerifyPickup` | `POST /front-desk/pickup` | `services/academy/front-desk/reception.ts` | wired |
| `developmentStats` | `GET /development/goals-overview` | `services/coaching/development/api-goals.ts` | wired |
| `disconnectCalendar` | `POST /calendar-sync/disconnect` | `services/academy/calendar-sync/api.ts` | wired |
| `disconnectFootbar` | `POST /wearables/footbar/disconnect` | `services/coaching/wearables/connect.ts` | wired |
| `documentQueue` | `GET /documents/queue` | `services/care/documents/api.ts` | wired |
| `documentTemplates` | `GET /documents/templates` | `services/care/documents/api.ts` | wired |
| `dropGoal` | `PUT /development/goals/:goalId/drop` | `services/coaching/development/api-goals.ts` | wired |
| `effectiveSettings` | `GET /settings/effective` | `services/platform/settings/api.ts` | wired |
| `emergencyBroadcast` | `GET /safety/emergency-broadcasts/:id` | `services/care/safety/coach.ts` | wired |
| `emergencyBroadcasts` | `GET /safety/emergency-broadcasts` | `services/care/safety/console.ts` | wired |
| `emergencyCandidates` | `GET /safety/emergency-candidates` | `services/care/safety/console.ts` | wired |
| `endEnrollment` | `PUT /people/enrollments/:enrollmentId/end` | `services/academy/people/placements.ts` | wired |
| `enrollAthlete` | `POST /people/enrollments` | `services/academy/people/placements.ts` | wired |
| `enrollmentStats` | `GET /reports/analytics/enrollment` | `services/insights/reports/analytics.ts` | wired |
| `enterFixtureResult` | `POST /competition/fixtures/:fixtureId/result` | `services/academy/competition/api.ts` | wired |
| `enterSupportGrant` | `POST /support/grants/:id/enter` | `services/platform/support/operator.ts` | wired |
| `eptsTimeline` | `GET /wearables/epts/timeline/:wearableSessionId` | `services/coaching/wearables/epts.ts` | wired |
| `event` | `GET /events/:id (+ attendance)` | `services/academy/scheduling/api.ts` | wired |
| `events` | `GET /events` | `services/academy/scheduling/api.ts` | wired |
| `exportPayRun` | `POST /finance/pay-runs/:id/export` | `services/money/finance/api.ts` | wired |
| `exportReport` | `POST /reports/export` | `services/insights/reports/api.ts` | wired |
| `extendGoal` | `PUT /development/goals/:goalId/extend` | `services/coaching/development/api-goals.ts` | wired |
| `extendOffer` | `PUT /people/offers/:offerId/extend` | `services/academy/people/crm/waitlist.ts` | wired |
| `facilities` | `GET /facilities` | `services/academy/facilities/api.ts` | wired |
| `facilityBookings` | `GET /facilities/bookings` | `services/academy/facilities/api.ts` | wired |
| `facilityDay` | `GET /facilities/day` | `services/academy/facilities/api.ts` | wired |
| `facilityUtilisation` | `GET /facilities/utilisation` | `services/academy/facilities/api.ts` | wired |
| `family` | `GET /people/family + GET /commerce/family` | `services/academy/people/family.ts`, `services/money/commerce/api-billing.ts` | wired |
| `fetchEpts` | `POST /wearables/epts/fetch` | `services/coaching/wearables/epts.ts` | wired |
| `financeOverview` | `GET /finance/overview` | `services/money/finance/overview.ts` | wired |
| `financeSetup` | `GET /finance/setup` | `services/money/finance/api.ts` | wired |
| `financeStats` | `GET /reports/analytics/finance` | `services/insights/reports/analytics.ts` | wired |
| `fixture` | `GET /competition/fixtures/:id` | `services/academy/competition/api.ts` | wired |
| `fixtures` | `GET /competition/fixtures` | `services/academy/competition/api.ts` | wired |
| `footbarIntegration` | `GET /wearables/footbar-integration` | `services/coaching/wearables/integration.ts` | wired |
| `footbarStatus` | `GET /wearables/footbar/status/:athleteId` | `services/coaching/wearables/connect.ts` | wired |
| `forkStudioDrill` | `POST /studio/drills/:id/fork` | `services/coaching/studio/drills.ts` | wired |
| `frontDeskToday` | `GET /front-desk/today` | `services/academy/front-desk/today.ts` | wired |
| `giveAccessGrant` | `POST /iam/grants` | `services/platform/iam/api.ts` | wired |
| `goal` | `GET /development/goals/:goalId` | `services/coaching/development/api-goals.ts` | wired |
| `goalSettings` | `GET /development/settings/goals` | `services/coaching/development/api-goals.ts` | wired |
| `importAthletes` | `POST /people/athletes/import` | `services/academy/people/athletes.ts` | wired |
| `inviteProspectToTrial` | `POST /development/scouting/prospects/:prospectId/invite` | `services/coaching/development/api-scouting.ts` | wired |
| `inviteTrialCandidate` | `POST /people/trials/candidates` | `services/academy/people/trials/trials.ts` | wired |
| `invoice` | `GET /commerce/family/invoices/:id` | `services/money/commerce/api-billing.ts` | wired |
| `invoices` | `GET /commerce/family/invoices` | `services/money/commerce/api-billing.ts` | wired |
| `invoicingSettings` | `GET /commerce/admin/invoicing` | `services/money/commerce/api-zatca.ts` | wired |
| `issueAward` | `POST /development/awards` | `services/coaching/development/api-awards.ts` | wired |
| `issueInvoice` | `POST /commerce/admin/invoices` | `services/money/commerce/api-billing.ts` | wired |
| `issueRefund` | `POST /commerce/admin/refunds` | `services/money/commerce/api-admin.ts` | wired |
| `loadOnboardingSample` | `POST /onboarding/sample` | `services/platform/onboarding/sample.ts` | wired |
| `logLeadActivity` | `POST /people/leads/:id/activities` | `services/academy/people/crm/leads.ts` | wired |
| `lookupAcademorixId` | `POST /person-registry/lookup` | `services/platform/person-registry/registry.ts` | service off |
| `marketingOverview` | `GET /marketing/overview` | `services/comms/marketing/api-campaigns.ts` | wired |
| `marketingReport` | `GET /marketing/reports` | `services/comms/marketing/api-library.ts` | wired |
| `marketingReportCsv` | `GET /marketing/reports/export` | `services/comms/marketing/api-library.ts` | wired |
| `marketingSettings` | `GET /marketing/settings` | `services/comms/marketing/api-library.ts` | wired |
| `marketingTemplates` | `GET /marketing/templates` | `services/comms/marketing/api-library.ts` | wired |
| `markPayRunPaid` | `PUT /finance/pay-runs/:id/paid` | `services/money/finance/api.ts` | wired |
| `me` | `GET /identity/me` | `services/platform/identity/me.ts` | wired |
| `medicalProfile` | `GET /medical/profiles/:athleteId` | `services/care/medical/api.ts` | wired |
| `medicalRoster` | `GET /medical/roster` | `services/care/medical/api.ts` | wired |
| `messageContacts` | `GET /messages/contacts` | `services/comms/messaging/api.ts` | wired |
| `messageInbox` | `GET /messages` | `services/comms/messaging/api.ts` | wired |
| `messageLeads` | `POST /people/leads/message` | `services/academy/people/crm/leads.ts` | wired |
| `messageThread` | `GET /messages/threads/:threadId` | `services/comms/messaging/api.ts` | wired |
| `moveBranchToRegion` | `PUT /tenancy/regions/move` | `services/platform/tenancy/console.ts` | wired |
| `moveLead` | `PUT /people/leads/:id/stage` | `services/academy/people/crm/leads.ts` | wired |
| `moveSession` | `POST /schedule/move` | `services/academy/scheduling/api.ts` | wired |
| `myConfig` | `GET /me/config` | `services/platform/config/api.ts` | wired |
| `myTeams` | `GET /tenancy/my-teams + GET /events` | `services/platform/tenancy/console.ts`, `services/academy/scheduling/api.ts` | wired |
| `normTable` | `GET /development/norms/:testKey` | `services/coaching/development/api-tests.ts` | wired |
| `notificationPreferences` | `GET /notifications/preferences` | `services/platform/notifications/api.ts` | wired |
| `notifications` | `GET /notifications` | `services/platform/notifications/api.ts` | wired |
| `onboardingSummary` | `GET /onboarding/summary` | `services/platform/onboarding/api.ts` | wired |
| `operatorGrants` | `GET /support/operator/grants` | `services/platform/support/operator.ts` | wired |
| `operatorTenants` | `GET /support/operator/tenants` | `services/platform/support/operator.ts` | wired |
| `order` | `GET /commerce/orders/:id` | `services/money/commerce/api-family.ts` | wired |
| `pathwayBoard` | `GET /development/pathways/:id/board` | `services/coaching/development/api-pathways.ts` | wired |
| `pathways` | `GET /development/pathways` | `services/coaching/development/api-pathways.ts` | wired |
| `payExpenses` | `POST /finance/expenses/pay` | `services/money/finance/api.ts` | wired |
| `payProfiles` | `GET /finance/pay-profiles` | `services/money/finance/api.ts` | wired |
| `payrollPreview` | `GET /finance/payroll/preview` | `services/money/finance/api.ts` | wired |
| `payRun` | `GET /finance/pay-runs/:id` | `services/money/finance/api.ts` | wired |
| `payRuns` | `GET /finance/pay-runs` | `services/money/finance/api.ts` | wired |
| `pbSuggestions` | `GET /development/suggestions` | `services/coaching/development/api-tests.ts` | wired |
| `personLinks` | `GET /person-registry/overview` | `services/platform/person-registry/views.ts` | service off |
| `personMarketingConsent` | `GET /marketing/consent/:userId` | `services/comms/marketing/api-consent.ts` | wired |
| `playerCardSettings` | `GET /development/player-card/settings` | `services/coaching/development/api-player-card.ts` | wired |
| `preparePayRun` | `POST /finance/pay-runs` | `services/money/finance/api.ts` | wired |
| `previewAudience` | `POST /notifications/admin/audience/preview` | `services/platform/notifications/api.ts` | wired |
| `previewFacilityBooking` | `POST /facilities/bookings/preview` | `services/academy/facilities/api.ts` | wired |
| `previewMarketingAudience` | `POST /marketing/audiences/preview` | `services/comms/marketing/api-library.ts` | wired |
| `previewReportDigest` | `GET /reports/schedules/:scheduleId/digest` | `services/insights/reports/api.ts` | wired |
| `previewSessionDraft` | `POST /schedule/sessions/preview` | `services/academy/scheduling/api.ts` | wired |
| `previewSessionMove` | `POST /schedule/move/preview` | `services/academy/scheduling/api.ts` | wired |
| `previewThread` | `POST /messages/preview` | `services/comms/messaging/api.ts` | wired |
| `privateSessions` | `GET /private-sessions` | `services/academy/scheduling/private-sessions.ts` | wired |
| `promoteAthlete` | `POST /development/pathways/:pathwayId/promotions` | `services/coaching/development/api-pathways.ts` | wired |
| `putSetting` | `PUT /settings/values` | `services/platform/settings/api.ts` | wired |
| `quoteEpts` | `POST /wearables/epts/quote` | `services/coaching/wearables/epts.ts` | wired |
| `quoteOrder` | `POST /commerce/admin/orders/quote` | `services/money/commerce/api-admin.ts` | wired |
| `raiseConcern` | `POST /safety/concerns` | `services/care/safety/coach.ts` | wired |
| `receptionBoard` | `GET /front-desk/board` | `services/academy/front-desk/reception.ts` | wired |
| `recommendForPromotion` | `PUT /development/pathways/:pathwayId/recommendations` | `services/coaching/development/api-pathways.ts` | wired |
| `recordClearance` | `POST /medical/clearances` | `services/care/medical/api.ts` | wired |
| `recordDeskPayment` | `POST /commerce/admin/orders/:id/desk-payment` | `services/money/commerce/api-admin.ts` | wired |
| `recordHistory` | `GET /audit/history/:targetType/:targetId` | `services/platform/audit/api.ts` | wired |
| `recordInjury` | `POST /medical/injuries` | `services/care/medical/api.ts` | wired |
| `recordInvoicePayment` | `POST /commerce/admin/invoices/:id/payments` | `services/money/commerce/api-billing.ts` | wired |
| `recordMarketingConsent` | `POST /marketing/consent` | `services/comms/marketing/api-consent.ts` | wired |
| `recordRtpClearance` | `PUT /safety/incidents/:incidentId/clearance` | `services/care/safety/console.ts` | wired |
| `recordTestResults` | `POST /development/test-results` | `services/coaching/development/api-tests.ts` | wired |
| `recordTrial` | `PUT /people/trial-bookings/:bookingId` | `services/academy/people/crm/leads.ts` | wired |
| `recordTrialAttendance` | `PUT /people/trials/candidates/:candidateId/attendance` | `services/academy/people/trials/trials.ts` | wired |
| `recurringExpenses` | `GET /finance/recurring` | `services/money/finance/recurring.ts` | wired |
| `redeemDayPass` | `PUT /front-desk/day-passes/:passId/redeem` | `services/academy/front-desk/passes.ts` | wired |
| `registerAccount` | `POST /signup/account` | `services/platform/identity/signup.ts` | wired |
| `rejectDocument` | `PUT /documents/:documentId/reject` | `services/care/documents/api.ts` | wired |
| `remindInvoices` | `POST /commerce/admin/invoices/remind` | `services/money/commerce/api-billing.ts` | wired |
| `removeFacilityBlock` | `PUT /facilities/blocks/:blockId/remove` | `services/academy/facilities/api.ts` | wired |
| `removeFromRoster` | `PUT /people/rosters/entries/:enrollmentId/end` | `services/academy/people/rosters.ts` | wired |
| `removeFromWaitlist` | `PUT /people/waitlist/:entryId/remove` | `services/academy/people/crm/waitlist.ts` | wired |
| `removeGuardianLink` | `DELETE /people/athletes/:athleteId/guardians/:userId` | `services/academy/people/guardians.ts` | wired |
| `removePayAdjustment` | `POST /finance/pay-runs/:id/adjustments (remove)` | `services/money/finance/api.ts` | wired |
| `removeSavedReport` | `DELETE /reports/saved/:id` | `services/insights/reports/api.ts` | wired |
| `renameAccount` | `PATCH /account` | `services/platform/tenancy/account.ts` | wired |
| `reportCatalog` | `GET /reports/catalog` | `services/insights/reports/api.ts` | wired |
| `reportMessage` | `POST /messages/:messageId/report` | `services/comms/messaging/api.ts` | wired |
| `reportRecipients` | `GET /reports/recipients` | `services/insights/reports/api.ts` | wired |
| `reportSchedules` | `GET /reports/schedules` | `services/insights/reports/api.ts` | wired |
| `requestPasswordReset` | `POST /identity/password/forgot` | `services/platform/identity/password-reset.ts` | wired |
| `requestPersonLink` | `POST /person-registry/link-requests + GET /person-registry/overview` | `services/platform/person-registry/registry.ts`, `services/platform/person-registry/views.ts` | service off |
| `requestTransfer` | `POST /people/transfers` | `services/academy/people/placements.ts` | wired |
| `resendVerification` | `POST /signup/resend` | `services/platform/identity/signup.ts` | wired |
| `resetPassword` | `POST /identity/password/reset` | `services/platform/identity/password-reset.ts` | wired |
| `resetSetting` | `DELETE /settings/values` | `services/platform/settings/api.ts` | wired |
| `resolutionCase` | `GET /commerce/cases/:id` | `services/money/commerce/api-family.ts` | wired |
| `respondOffer` | `PUT /people/offers/:offerId/respond` | `services/academy/people/crm/waitlist.ts` | wired |
| `retryDelivery` | `POST /notifications/admin/deliveries/:id/retry` | `services/platform/notifications/api.ts` | wired |
| `revealAuditEvent` | `POST /audit/reveal` | `services/platform/audit/api.ts` | wired |
| `revokeAccessGrant` | `PUT /iam/grants/:id/revoke` | `services/platform/iam/api.ts` | wired |
| `revokeAward` | `PUT /development/awards/:awardId/revoke` | `services/coaching/development/api-awards.ts` | wired |
| `revokeCalendarFeed` | `PUT /calendar/feeds/:id/revoke` | `services/academy/scheduling/feeds.ts` | wired |
| `revokeSupportGrant` | `PUT /support/grants/:id/revoke` | `services/platform/support/api.ts` | wired |
| `rolloverSeason` | `POST /tenancy/rollover` | `services/platform/tenancy/seasons-rules.ts` | wired |
| `runExpiryReminders` | `POST /documents/reminders/run` | `services/care/documents/api.ts` | wired |
| `runReport` | `POST /reports/run` | `services/insights/reports/api.ts` | wired |
| `runWaitlist` | `POST /people/waitlist/run` | `services/academy/people/crm/waitlist.ts` | wired |
| `safeguardingCase` | `GET /safety/safeguarding/cases/:id` | `services/care/safety/console.ts` | wired |
| `safeguardingCases` | `GET /safety/safeguarding/cases` | `services/care/safety/console.ts` | wired |
| `safetySettings` | `GET /safety/settings` | `services/care/safety/console.ts` | wired |
| `saveAttendance` | `POST /attendance/:eventId` | `services/academy/attendance/api.ts` | wired |
| `saveAutonomyPolicy` | `PUT /safety/settings/autonomy` | `services/care/safety/console.ts` | wired |
| `saveAwardTemplate` | `POST /development/award-templates` | `services/coaching/development/api-awards.ts` | wired |
| `saveCredential` | `POST /safety/credentials` | `services/care/safety/console.ts` | wired |
| `saveDocumentTemplate` | `POST /documents/templates` | `services/care/documents/api.ts` | wired |
| `savedReports` | `GET /reports/saved` | `services/insights/reports/api.ts` | wired |
| `saveExpenseCategory` | `POST /finance/categories` | `services/money/finance/api.ts` | wired |
| `saveGoalSettings` | `PUT /development/settings/goals` | `services/coaching/development/api-goals.ts` | wired |
| `saveOnboardingDraft` | `PATCH /onboarding/runs/:runId/draft` | `services/platform/onboarding/api.ts` | wired |
| `savePayProfile` | `POST /finance/pay-profiles` | `services/money/finance/api.ts` | wired |
| `savePickupPolicy` | `PUT /safety/settings/pickup` | `services/care/safety/console.ts` | wired |
| `savePlayerCardSettings` | `PUT /development/player-card/settings` | `services/coaching/development/api-player-card.ts` | wired |
| `saveProspect` | `POST /development/scouting/prospects` | `services/coaching/development/api-scouting.ts` | wired |
| `saveRatioRules` | `PUT /safety/settings/ratio` | `services/care/safety/console.ts` | wired |
| `saveRecurringExpense` | `POST /finance/recurring` | `services/money/finance/recurring.ts` | wired |
| `saveRegion` | `POST /tenancy/scopes (type region)` | `services/platform/tenancy/api.ts` | wired |
| `saveReport` | `POST /reports/saved` | `services/insights/reports/api.ts` | wired |
| `saveReportSchedule` | `POST /reports/schedules` | `services/insights/reports/api.ts` | wired |
| `saveScopeNode` | `POST /tenancy/scopes` | `services/platform/tenancy/api.ts` | wired |
| `saveScopeSettings` | `PATCH /settings/:key` | `services/platform/tenancy/pages.ts` | wired |
| `saveStudioBoard` | `POST /studio/boards` | `services/coaching/studio/boards.ts` | wired |
| `saveStudioDrill` | `POST /studio/drills` | `services/coaching/studio/drills.ts` | wired |
| `saveStudioLineup` | `POST /studio/lineups` | `services/coaching/studio/lineups.ts` | wired |
| `saveStudioPlan` | `POST /studio/plans` | `services/coaching/studio/plans.ts` | wired |
| `saveTeam` | `POST /tenancy/teams` | `services/platform/tenancy/console.ts` | wired |
| `saveTenantTheme` | `PATCH /tenancy/theme` | `services/platform/tenancy/theme.ts` | wired |
| `saveVendor` | `POST /finance/vendors` | `services/money/finance/api.ts` | wired |
| `scheduleBoard` | `GET /schedule/board` | `services/academy/scheduling/api.ts` | wired |
| `scheduleCampaign` | `PUT /marketing/campaigns/:campaignId/schedule` | `services/comms/marketing/api-campaigns.ts` | wired |
| `scopeSettings` | `GET /settings/:key` | `services/platform/tenancy/pages.ts` | wired |
| `scoutingNotes` | `GET /development/scouting/notes` | `services/coaching/development/api-scouting.ts` | wired |
| `scoutingOverview` | `GET /development/scouting` | `services/coaching/development/api-scouting.ts` | wired |
| `sellDayPass` | `POST /front-desk/day-passes` | `services/academy/front-desk/passes.ts` | wired |
| `sendAnnouncement` | `POST /notifications/admin/announcements` | `services/platform/notifications/api.ts` | wired |
| `sendBroadcast` | `POST /messages/broadcasts` | `services/comms/messaging/api.ts` | wired |
| `sendEmergencyBroadcast` | `POST /safety/emergency-broadcasts` | `services/care/safety/console.ts` | wired |
| `sendForSignature` | `POST /documents/signature-requests` | `services/care/documents/api.ts` | wired |
| `sendMessage` | `POST /messages/threads/:threadId/messages` | `services/comms/messaging/api.ts` | wired |
| `sendOffer` | `POST /people/waitlist/:entryId/offer` | `services/academy/people/crm/waitlist.ts` | wired |
| `sessionStudio` | `GET /studio/sessions/:eventId` | `services/coaching/studio/sessions.ts` | wired |
| `setAthleteStatus` | `PUT /people/athletes/:id/status` | `services/academy/people/athletes.ts` | wired |
| `setCalendarSyncPrefs` | `PUT /calendar-sync/preferences` | `services/academy/calendar-sync/state.ts` | wired |
| `setConsents` | `PUT /people/athletes/:athleteId/consents` | `services/academy/people/guardians.ts` | wired |
| `setDiscountsActive` | `PUT /commerce/admin/discounts/active` | `services/money/commerce/api-admin.ts` | wired |
| `setFacilitySettings` | `PUT /facilities/settings` | `services/academy/facilities/api.ts` | wired |
| `setScopeLevels` | `POST /tenancy/scope-levels` | `services/platform/tenancy/api.ts` | wired |
| `setSmsCredentials` | `PUT /notifications/admin/providers/sms/credentials` | `services/platform/notifications/sms-api.ts` | wired |
| `setSportEnabled` | `PUT /tenancy/sports/:sportKey/enabled` | `services/platform/tenancy/console.ts` | wired |
| `setSportTerminology` | `PUT /tenancy/sports/:sportKey/terminology` | `services/platform/tenancy/console.ts` | wired |
| `settingsScopes` | `GET /settings/scopes` | `services/platform/settings/api.ts` | wired |
| `setWatchListEntry` | `PUT /development/scouting/watch-lists/:watchListId/entries` | `services/coaching/development/api-scouting.ts` | wired |
| `sharedPersonRecord` | `GET /person-registry/link-requests/:id/shared` | `services/platform/person-registry/views.ts` | service off |
| `signatureRequest` | `GET /documents/signature-requests/:id` | `services/care/documents/api.ts` | wired |
| `signatureRequests` | `GET /documents/signature-requests` | `services/care/documents/api.ts` | wired |
| `signupOutbox` | `GET /dev/signup-outbox` | `services/platform/identity/signup.ts` | wired |
| `signupStatus` | `POST /signup/status` | `services/platform/identity/signup.ts` | wired |
| `smsProvider` | `GET /notifications/admin/providers/sms` | `services/platform/notifications/sms-api.ts` | wired |
| `startConnectOnboarding` | `POST /commerce/admin/connect/onboarding` | `services/money/commerce/api-connect.ts` | wired |
| `startOnboardingRun` | `POST /onboarding/runs` | `services/platform/onboarding/api.ts` | wired |
| `startThread` | `POST /messages/threads` | `services/comms/messaging/api.ts` | wired |
| `studioBoard` | `GET /studio/boards/:id` | `services/coaching/studio/boards.ts` | wired |
| `studioBoards` | `GET /studio/boards` | `services/coaching/studio/boards.ts` | wired |
| `studioDrills` | `GET /studio/drills` | `services/coaching/studio/drills.ts` | wired |
| `studioLineup` | `GET /studio/lineups/:id` | `services/coaching/studio/lineups.ts` | wired |
| `studioLineups` | `GET /studio/lineups` | `services/coaching/studio/lineups.ts` | wired |
| `studioPlan` | `GET /studio/plans/:id` | `services/coaching/studio/plans.ts` | wired |
| `studioPlans` | `GET /studio/plans` | `services/coaching/studio/plans.ts` | wired |
| `studioSquad` | `GET /studio/teams/:teamId/squad` | `services/coaching/studio/boards.ts` | wired |
| `studioTeams` | `GET /studio/teams` | `services/coaching/studio/boards.ts` | wired |
| `subdivideFacility` | `POST /facilities/:resourceId/subdivide` | `services/academy/facilities/api.ts` | wired |
| `submitDisputeEvidence` | `POST /commerce/admin/disputes/:id/submit` | `services/money/commerce/api-admin.ts` | wired |
| `submitExpense` | `POST /finance/expenses` | `services/money/finance/api.ts` | wired |
| `supportGrants` | `GET /support/grants` | `services/platform/support/api.ts` | wired |
| `supportSession` | `GET /support/session` | `services/platform/support/api.ts` | wired |
| `team` | `GET /tenancy/teams/:id + GET /people/teams/:id/roster + GET /events` | `services/platform/tenancy/console.ts`, `services/academy/people/rosters.ts`, `services/academy/scheduling/api.ts` | wired |
| `teamGoals` | `GET /development/goals-overview` | `services/coaching/development/api-goals.ts` | wired |
| `teamLoad` | `GET /wearables/teams/:teamId/load + GET /tenancy/teams/:id` | `services/coaching/wearables/sessions.ts`, `services/platform/tenancy/console.ts` | wired |
| `teamTestBoard` | `GET /development/teams/:teamId/test-board` | `services/coaching/development/api-tests.ts` | wired |
| `tenancy` | `GET /tenancy/context` | `services/platform/tenancy/api.ts` | wired |
| `tenantContext` | `GET /tenancy/tenant-context` | `services/platform/tenancy/tenant-context.ts` | wired |
| `tenantTheme` | `GET /tenancy/theme` | `services/platform/tenancy/theme.ts` | wired |
| `testSendCampaign` | `POST /marketing/campaigns/:campaignId/test-send` | `services/comms/marketing/api-campaigns.ts` | wired |
| `testSession` | `GET /development/test-sessions/:id` | `services/coaching/development/api-tests.ts` | wired |
| `testSessions` | `GET /development/test-sessions` | `services/coaching/development/api-tests.ts` | wired |
| `transitionOrders` | `POST /commerce/admin/orders/transition` | `services/money/commerce/api-admin.ts` | wired |
| `trialBoard` | `GET /people/trials` | `services/academy/people/trials/trials.ts` | wired |
| `trialSessions` | `GET /people/trial-sessions` | `services/academy/people/crm/leads.ts` | wired |
| `updateAthlete` | `PATCH /people/athletes/:id` | `services/academy/people/athletes.ts` | wired |
| `updateAudience` | `PATCH /marketing/audiences/:audienceId` | `services/comms/marketing/api-library.ts` | wired |
| `updateBusinessEntity` | `PATCH /account/entities/:id` | `services/platform/tenancy/account.ts` | wired |
| `updateCampaign` | `PATCH /marketing/campaigns/:campaignId` | `services/comms/marketing/api-campaigns.ts` | wired |
| `updateCase` | `PATCH /commerce/admin/cases/:id` | `services/money/commerce/api-admin.ts` | wired |
| `updateCommerceSettings` | `PATCH /commerce/admin/settings` | `services/money/commerce/api-admin.ts` | wired |
| `updateDocument` | `PATCH /people/documents/:documentId` | `services/academy/people/documents.ts` | wired |
| `updateFacility` | `PATCH /facilities/:resourceId` | `services/academy/facilities/api.ts` | wired |
| `updateLead` | `PATCH /people/leads/:id` | `services/academy/people/crm/leads.ts` | wired |
| `updateMarketingSettings` | `PATCH /marketing/settings` | `services/comms/marketing/api-library.ts` | wired |
| `updateMarketingTemplate` | `PATCH /marketing/templates/:templateId` | `services/comms/marketing/api-library.ts` | wired |
| `updateMedicalProfile` | `PUT /medical/profiles/:athleteId` | `services/care/medical/api.ts` | wired |
| `updateNotificationDefaults` | `PATCH /notifications/admin/settings` | `services/platform/notifications/api.ts` | wired |
| `updateNotificationPreferences` | `PATCH /notifications/preferences` | `services/platform/notifications/api.ts` | wired |
| `updateRosterEntry` | `PATCH /people/rosters/entries/:enrollmentId` | `services/academy/people/rosters.ts` | wired |
| `updateSafeguardingCase` | `PATCH /safety/safeguarding/cases/:caseId` | `services/care/safety/console.ts` | wired |
| `updateSeasonStatus` | `PUT /tenancy/seasons/:seasonId/status` | `services/platform/tenancy/console.ts` | wired |
| `updateSmsProvider` | `PUT /notifications/admin/providers/sms` | `services/platform/notifications/sms-api.ts` | wired |
| `updateZatcaProfile` | `PUT /commerce/admin/zatca/profiles/:entityId + GET /commerce/admin/invoicing` | `services/money/commerce/api-zatca.ts` | wired |
| `upsertAgeRule` | `POST /tenancy/seasons/:seasonId/age-rules` | `services/platform/tenancy/seasons-rules.ts` | wired |
| `upsertBranch` | `POST /tenancy/branches` | `services/platform/tenancy/console.ts` | wired |
| `upsertDiscount` | `POST /commerce/admin/discounts` | `services/money/commerce/api-admin.ts` | wired |
| `upsertGuardianLink` | `PUT /people/athletes/:athleteId/guardians` | `services/academy/people/guardians.ts` | wired |
| `upsertRegistrationWindow` | `POST /tenancy/seasons/:seasonId/windows` | `services/platform/tenancy/seasons-rules.ts` | wired |
| `verifyAuditChain` | `POST /audit/verify` | `services/platform/audit/api.ts` | wired |
| `verifyDocument` | `PUT /people/documents/:documentId/verify` | `services/academy/people/documents.ts` | wired |
| `verifySmsProvider` | `POST /notifications/admin/providers/sms/verify` | `services/platform/notifications/sms-api.ts` | wired |
| `visitorLog` | `GET /front-desk/visitors` | `services/academy/front-desk/visitors.ts` | wired |
| `voidInvoices` | `POST /commerce/admin/invoices/void` | `services/money/commerce/api-billing.ts` | wired |
| `walkInLookup` | `GET /front-desk/walk-in` | `services/academy/front-desk/reception.ts` | wired |
| `wearableSession` | `GET /wearables/sessions/:id` | `services/coaching/wearables/sessions.ts` | wired |
| `wearableSessions` | `GET /wearables/sessions` | `services/coaching/wearables/sessions.ts` | wired |
| `withdrawOffer` | `PUT /people/offers/:offerId/withdraw` | `services/academy/people/crm/waitlist.ts` | wired |
| `withdrawPersonLink` | `POST /person-registry/link-requests/:id/end + GET /person-registry/overview` | `services/platform/person-registry/registry.ts`, `services/platform/person-registry/views.ts` | service off |
| `workspaceSlugAvailability` | `GET /signup/slug-availability` | `services/platform/tenancy/signup.ts` | wired |
| `zatcaPreview` | `GET /commerce/admin/zatca/preview` | `services/money/commerce/api-zatca.ts` | wired |
