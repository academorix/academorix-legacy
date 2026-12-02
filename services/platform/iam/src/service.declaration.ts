import { defineService } from "../../service-kit/kit/declaration";

/*
 * The declaration of the iam service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * 35ac9f5f30:tools/scripts/codemods/to-declaration.mjs; 2 of 36 endpoints are generated, 34 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "iam",
  summary: `iam — grants (a role or one permission on a scope path), the grants cache behind the
authHandler, and \`check()\` via @academorix/iam.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "retryAfterHeader",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  // the forwarded client IP the invite-link limits read (ACA-2144)
  edgeProof: true,
  database: {
    name: "iam",
    migrations: "./migrations",
    entities: ["GrantRow", "GrantVersion", "CustomRoleRow"],
  },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `iam's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete every
tenant-owned table — grants, grant versions, staff invites and the team-coach sync state are
the academy's access data. \`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery
deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "grant-changed",
        export: "grantChanged",
        file: "./modules/grants/events/events.event",
      },
      {
        name: "iam-job-requested",
        export: "iamJobRequested",
        file: "./modules/grants/events/events.event",
      },
    ],
  },
  order: ["listCustomRoles", "staffInvites"],
  handWritten: {
    endpoints: [
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "listGrants", file: "./modules/grants/actions/endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "getGrant", file: "./modules/grants/actions/endpoints" },
      // the permission is checked at a scope computed from the session or the request
      { export: "createGrant", file: "./modules/grants/actions/endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "updateGrant", file: "./modules/grants/actions/endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "revokeGrant", file: "./modules/grants/actions/endpoints" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "check", file: "./modules/grants/actions/endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "resolve", file: "./modules/grants/actions/endpoints" },
      // the permission is checked at a scope computed from the session or the request
      { export: "createCustomRole", file: "./modules/custom_roles/actions/custom-roles.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "updateCustomRole", file: "./modules/custom_roles/actions/custom-roles.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "deleteCustomRole", file: "./modules/custom_roles/actions/custom-roles.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "staffLoginUsage", file: "./modules/grants/actions/founder.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "coachInviteCounts", file: "./modules/grants/actions/founder.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "grantFounder", file: "./modules/grants/actions/founder.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "permissionHolders", file: "./modules/grants/actions/holders.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "effectiveHolders", file: "./modules/grants/actions/holders.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "activeStaff", file: "./modules/grants/actions/holders.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "pathHolders", file: "./modules/grants/actions/holders.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "inviteReminderSweep",
        file: "./modules/staff_invites/actions/invite-reminders.action",
      },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "createStaffInvite", file: "./modules/staff_invites/actions/invites.action" },
      // the permission is checked at a scope computed from the session or the request
      { export: "revokeStaffInvite", file: "./modules/staff_invites/actions/invites.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "inviteAcademy", file: "./modules/staff_invites/actions/invites.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "exchangeStaffInvite", file: "./modules/staff_invites/actions/invites.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "pendingStaffInvite", file: "./modules/staff_invites/actions/invites.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "acceptStaffInvite", file: "./modules/staff_invites/actions/invites.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "endMemberAccess", file: "./modules/grants/actions/member-access-end" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncOrganizationGrant", file: "./modules/grants/actions/organization.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "rootOwners", file: "./modules/grants/actions/organization.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "opsStaffRoles", file: "./modules/grants/actions/organization.action" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "ownershipView", file: "./modules/grants/actions/ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "ownershipCandidates", file: "./modules/grants/actions/ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "offerOwnership", file: "./modules/grants/actions/ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "acceptOwnership", file: "./modules/grants/actions/ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "declineOwnership", file: "./modules/grants/actions/ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "cancelOwnership", file: "./modules/grants/actions/ownership-transfer" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "releaseDirectOwnership", file: "./modules/grants/actions/ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "importStaffInvites", file: "./modules/staff_invites/actions/staff-import.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runIamJob", file: "./modules/staff_invites/actions/staff-import.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sweepIamJobInputs", file: "./modules/staff_invites/actions/job-inputs.action" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "academyPrivilegedHolders", file: "./modules/grants/actions/org-guest-grants" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "guestForbiddenAcademyGrants", file: "./modules/grants/actions/org-guest-grants" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "safeguardingLead", file: "./modules/grants/actions/dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "nominateSafeguardingLead", file: "./modules/grants/actions/dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      {
        export: "cancelSafeguardingLeadNomination",
        file: "./modules/grants/actions/dsl-nominations",
      },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "mySafeguardingLeadOffer", file: "./modules/grants/actions/dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "acceptSafeguardingLead", file: "./modules/grants/actions/dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "declineSafeguardingLead", file: "./modules/grants/actions/dsl-nominations" },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      {
        export: "confirmSafeguardingLeadGrant",
        file: "./modules/grants/actions/dsl-confirmations",
      },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      { export: "dslNominationSweep", file: "./modules/grants/actions/dsl-nomination-sweep" },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      {
        export: "opsSafeguardingLeadConfirmations",
        file: "./modules/grants/actions/dsl-ops-confirm",
      },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      {
        export: "opsConfirmSafeguardingLeadGrant",
        file: "./modules/grants/actions/dsl-ops-confirm",
      },
      // internal (expose: false), called by a cron: the grant-changed outbox relay (ACA-2929)
      { export: "relayGrantOutbox", file: "./modules/grants/actions/grant-outbox" },
      // internal (expose: false), called by safety's rota check (ACA-2929) and people's return confirm tier (ACA-2769 k2): the dsl holders in force
      { export: "safeguardingLeadHolders", file: "./modules/grants/actions/dsl-rota-source" },
      // internal (expose: false), called by tenancy's staff-photo leaver check: who may have started or stopped being staff (ACA-2935)
      { export: "staffStandingChanges", file: "./modules/grants/actions/staff-standing-changes" },
    ],
  },
});
