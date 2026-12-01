import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the iam service: what tools/scripts/gen-service.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * tools/scripts/codemods/to-declaration.mjs; 2 of 36 endpoints are generated, 34 stay by hand.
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
    summary: `iam's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete every
tenant-owned table — grants, grant versions, staff invites and the team-coach sync state are
the academy's access data. \`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery
deletes zero rows.`,
  },
  resources: {
    topics: [
      { name: "grant-changed", export: "grantChanged", file: "./events" },
      { name: "iam-job-requested", export: "iamJobRequested", file: "./events" },
    ],
  },
  order: ["listCustomRoles", "staffInvites"],
  handWritten: {
    endpoints: [
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "listGrants", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "getGrant", file: "./endpoints" },
      // the permission is checked at a scope computed from the session or the request
      { export: "createGrant", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "updateGrant", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withScope
      { export: "revokeGrant", file: "./endpoints" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "check", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "resolve", file: "./endpoints" },
      // the permission is checked at a scope computed from the session or the request
      { export: "createCustomRole", file: "./custom-roles" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "updateCustomRole", file: "./custom-roles" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "deleteCustomRole", file: "./custom-roles" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./demo-data" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "staffLoginUsage", file: "./founder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "coachInviteCounts", file: "./founder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "grantFounder", file: "./founder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "permissionHolders", file: "./holders" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "effectiveHolders", file: "./holders" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "activeStaff", file: "./holders" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "pathHolders", file: "./holders" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "inviteReminderSweep", file: "./invite-reminders" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "createStaffInvite", file: "./invites" },
      // the permission is checked at a scope computed from the session or the request
      { export: "revokeStaffInvite", file: "./invites" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "inviteAcademy", file: "./invites" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "exchangeStaffInvite", file: "./invites" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "pendingStaffInvite", file: "./invites" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "acceptStaffInvite", file: "./invites" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "endMemberAccess", file: "./member-access-end" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncOrganizationGrant", file: "./organization" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "rootOwners", file: "./organization" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "opsStaffRoles", file: "./organization" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "ownershipView", file: "./ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "ownershipCandidates", file: "./ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "offerOwnership", file: "./ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "acceptOwnership", file: "./ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "declineOwnership", file: "./ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "cancelOwnership", file: "./ownership-transfer" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "releaseDirectOwnership", file: "./ownership-transfer" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "importStaffInvites", file: "./staff-import" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runIamJob", file: "./staff-import" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sweepIamJobInputs", file: "./job-inputs" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "academyPrivilegedHolders", file: "./org-guest-grants" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "guestForbiddenAcademyGrants", file: "./org-guest-grants" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "safeguardingLead", file: "./dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "nominateSafeguardingLead", file: "./dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "cancelSafeguardingLeadNomination", file: "./dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "mySafeguardingLeadOffer", file: "./dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "acceptSafeguardingLead", file: "./dsl-nominations" },
      // hand-written on the DSL dev3b branch (ACA-2881) that landed in chain-a862 after this service was declared
      { export: "declineSafeguardingLead", file: "./dsl-nominations" },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      { export: "confirmSafeguardingLeadGrant", file: "./dsl-confirmations" },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      { export: "dslNominationSweep", file: "./dsl-nomination-sweep" },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      { export: "opsSafeguardingLeadConfirmations", file: "./dsl-ops-confirm" },
      // hand-written on the DSL stack branch (ACA-2885/2886/2894) that landed in chain-a862 after this service was declared
      { export: "opsConfirmSafeguardingLeadGrant", file: "./dsl-ops-confirm" },
      // internal (expose: false), called by a cron: the grant-changed outbox relay (ACA-2929)
      { export: "relayGrantOutbox", file: "./grant-outbox" },
      // internal (expose: false), called by safety's rota check (ACA-2929) and people's return confirm tier (ACA-2769 k2): the dsl holders in force
      { export: "safeguardingLeadHolders", file: "./dsl-rota-source" },
      // internal (expose: false), called by tenancy's staff-photo leaver check: who may have started or stopped being staff (ACA-2935)
      { export: "staffStandingChanges", file: "./staff-standing-changes" },
    ],
  },
});
