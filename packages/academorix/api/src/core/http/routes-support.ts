/**
 * Support access + help (spec 046) — services/platform/support. Grants (create, list, revoke, activity),
 * the session marker for the Impersonation Banner, the Operator Console (academies, open grants,
 * enter / exit), route help, contact-support tickets and the support chat provider.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const SUPPORT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  createSupportGrant: {
    service: "support",
    endpoint: "POST /support/grants",
    impl: (c) => (i) =>
      wire(
        c.enc.support.createGrant({
          idempotencyKey: i.idempotencyKey,
          scope: i.scope,
          hours: i.hours,
          reason: i.reason,
          ...(i.special !== undefined ? { special: i.special } : {}),
          ...(i.impersonatedUserId !== undefined
            ? { impersonatedUserId: i.impersonatedUserId }
            : {}),
        }),
      ),
  },
  supportGrants: {
    service: "support",
    endpoint: "GET /support/grants",
    impl: (c) => async () => wire((await c.enc.support.listGrants()).grants),
  },
  revokeSupportGrant: {
    service: "support",
    endpoint: "PUT /support/grants/:id/revoke",
    impl: (c) => (i) => wire(c.enc.support.revokeGrant(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  supportGrantActivity: {
    service: "support",
    endpoint: "GET /support/grants/:id/activity",
    impl: (c) => (id) => wire(c.enc.support.grantActivity(id)),
  },
  supportSession: {
    service: "support",
    endpoint: "GET /support/session",
    impl: (c) => () => wire(c.enc.support.supportSession()),
  },
  operatorTenants: {
    service: "support",
    endpoint: "GET /support/operator/tenants",
    impl: (c) => async () => wire((await c.enc.support.operatorTenants()).tenants),
  },
  operatorSubscriptions: {
    service: "support",
    endpoint: "GET /support/operator/subscriptions",
    impl: (c) => () => wire(c.enc.support.operatorSubscriptions()),
  },
  operatorGrowth: {
    service: "support",
    endpoint: "GET /support/operator/growth",
    impl: (c) => () => wire(c.enc.support.operatorGrowth()),
  },
  operatorPayments: {
    service: "support",
    endpoint: "GET /support/operator/payments",
    impl: (c) => () => wire(c.enc.support.operatorPayments()),
  },
  operatorGrants: {
    service: "support",
    endpoint: "GET /support/operator/grants",
    impl: (c) => async () => wire((await c.enc.support.operatorGrants()).grants),
  },
  operatorSessions: {
    service: "support",
    endpoint: "GET /support/operator/sessions",
    impl: (c) => () => wire(c.enc.support.operatorSessions()),
  },
  operatorSession: {
    service: "support",
    endpoint: "GET /support/operator/sessions/:id",
    impl: (c) => (id) => wire(c.enc.support.operatorSession(id)),
  },
  startOperatorSession: {
    service: "support",
    endpoint: "POST /support/operator/sessions",
    impl: (c) => (i) =>
      wire(
        c.enc.support.startOperatorSession({
          idempotencyKey: i.idempotencyKey,
          grantId: i.grantId,
          minutes: i.minutes,
          reason: i.reason,
        }),
      ),
  },
  resumeSupportSession: {
    service: "support",
    endpoint: "POST /support/sessions/:id/resume",
    impl: (c) => (id) => wire(c.enc.support.resumeSupportSession(id)),
  },
  exportOperatorSessions: {
    service: "support",
    endpoint: "POST /support/operator/sessions/export",
    impl: (c) => () => wire(c.enc.support.exportOperatorSessions()),
  },
  enterSupportGrant: {
    service: "support",
    endpoint: "POST /support/grants/:id/enter",
    impl: (c) => (i) => wire(c.enc.support.enterGrant(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  suspendAcademy: {
    service: "support",
    endpoint: "PUT /support/operator/tenants/:id/suspend",
    impl: (c) => (i) =>
      wire(
        c.enc.support.suspendTenant(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          ...(i.origin !== undefined ? { origin: i.origin } : {}),
        }),
      ),
  },
  reinstateAcademy: {
    service: "support",
    endpoint: "PUT /support/operator/tenants/:id/reinstate",
    impl: (c) => (i) =>
      wire(
        c.enc.support.reinstateTenant(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          ...(i.origin !== undefined ? { origin: i.origin } : {}),
        }),
      ),
  },
  operatorTenant: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id",
    impl: (c) => (id) => wire(c.enc.support.operatorTenant(id)),
  },
  operatorTenantPayments: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/payments",
    impl: (c) => (id) => wire(c.enc.support.operatorTenantPayments(id)),
  },
  addOperatorNote: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/notes",
    impl: (c) => (i) =>
      wire(
        c.enc.support.addOperatorNote(i.id, {
          idempotencyKey: i.idempotencyKey,
          body: i.body,
          ...(i.origin !== undefined ? { origin: i.origin } : {}),
        }),
      ),
  },
  extendAcademyTrial: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/trial",
    impl: (c) => (i) =>
      wire(
        c.enc.support.extendTrial(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          days: i.days,
          ...(i.origin !== undefined ? { origin: i.origin } : {}),
        }),
      ),
  },
  changeAcademyPlan: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/plan",
    impl: (c) => (i) =>
      wire(
        c.enc.support.changeTenantPlan(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          plan: i.plan,
          ...(i.origin !== undefined ? { origin: i.origin } : {}),
        }),
      ),
  },
  setAcademyFoundingOffer: {
    service: "support",
    endpoint: "PUT /support/operator/tenants/:id/founding-offer",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setTenantFoundingOffer(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          offer: i.offer,
        }),
      ),
  },
  setAcademyStackingException: {
    service: "support",
    endpoint: "PUT /support/operator/tenants/:id/stacking-exception",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setTenantStackingException(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          days: i.days,
        }),
      ),
  },
  operatorTenantAddOns: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/add-ons",
    impl: (c) => (id) => wire(c.enc.support.operatorTenantAddOns(id)),
  },
  grantAcademyAddOn: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/add-ons/:addOn/grant",
    impl: (c) => (i) =>
      wire(
        c.enc.support.grantTenantAddOn(i.id, i.addOn, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          ...(i.source !== undefined ? { source: i.source } : {}),
        }),
      ),
  },
  endAcademyAddOn: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/add-ons/:addOn/end",
    impl: (c) => (i) =>
      wire(
        c.enc.support.endTenantAddOn(i.id, i.addOn, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          at: i.at,
        }),
      ),
  },
  applyAcademyCredit: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/credit",
    impl: (c) => (i) =>
      wire(
        c.enc.support.applyTenantCredit(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          amountMinor: i.amountMinor,
        }),
      ),
  },
  applyAcademyCoupon: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/coupon",
    impl: (c) => (i) =>
      wire(
        c.enc.support.applyTenantCoupon(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          percentOff: i.percentOff,
          months: i.months,
        }),
      ),
  },
  resolveCountryReview: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/billing-review",
    impl: (c) => (i) =>
      wire(
        c.enc.support.resolveCountryReview(i.id, {
          idempotencyKey: i.idempotencyKey,
          action: i.action,
          reason: i.reason,
          ...(i.country !== undefined ? { country: i.country } : {}),
        }),
      ),
  },
  resendOwnerEmail: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/owner-email",
    impl: (c) => (i) =>
      wire(
        c.enc.support.resendOwnerEmail(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          userId: i.userId,
        }),
      ),
  },
  requestSupportAccess: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/access-request",
    impl: (c) => (i) =>
      wire(
        c.enc.support.requestSupportAccess(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  setAcademyFlag: {
    service: "support",
    endpoint: "PUT /support/operator/tenants/:id/flags",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setTenantFlag(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          key: i.key,
          value: i.value,
        }),
      ),
  },
  setAcademyTypeModules: {
    service: "support",
    endpoint: "PUT /support/operator/tenants/:id/type-modules",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setTenantTypeModules(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          modules: [...i.modules],
        }),
      ),
  },
  operatorLeads: {
    service: "support",
    endpoint: "GET /support/operator/leads",
    impl: (c) => async () => wire((await c.enc.support.operatorLeads()).leads),
  },
  operatorFlags: {
    service: "support",
    endpoint: "GET /support/operator/flags",
    impl: (c) => () => wire(c.enc.support.operatorFlags()),
  },
  setGlobalFlag: {
    service: "support",
    endpoint: "PUT /support/operator/flags",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setGlobalFlag({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          value: i.value,
          reason: i.reason,
          ...(i.attestedVersion === undefined ? {} : { attestedVersion: i.attestedVersion }),
        }),
      ),
  },
  operatorUserFlags: {
    service: "support",
    endpoint: "GET /support/operator/users/:userId/flags",
    impl: (c) => (userId) => wire(c.enc.support.operatorUserFlags(userId)),
  },
  setUserFlag: {
    service: "support",
    endpoint: "PUT /support/operator/users/:userId/flags",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setUserFlag(i.userId, {
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          value: i.value,
          reason: i.reason,
        }),
      ),
  },
  operatorAnnouncement: {
    service: "support",
    endpoint: "GET /support/operator/announcement",
    impl: (c) => () => wire(c.enc.support.operatorAnnouncement()),
  },
  setAnnouncement: {
    service: "support",
    endpoint: "PUT /support/operator/announcement",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setAnnouncement({
          idempotencyKey: i.idempotencyKey,
          state: i.state,
          message: i.message,
          until: i.until,
          reason: i.reason,
        }),
      ),
  },
  operatorHealth: {
    service: "support",
    endpoint: "GET /support/operator/health",
    impl: (c) => () => wire(c.enc.support.operatorHealth()),
  },
  operatorHealthHistory: {
    service: "support",
    endpoint: "GET /support/operator/health/history",
    impl: (c) => (days) => wire(c.enc.support.operatorHealthHistory({ days })),
  },
  operatorTenantRequests: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/requests",
    impl: (c) => (q) =>
      wire(
        c.enc.support.operatorTenantRequests(q.id, {
          ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
          ...(q.limit !== undefined ? { limit: q.limit } : {}),
        }),
      ),
  },
  operatorTickets: {
    service: "support",
    endpoint: "GET /support/operator/tickets",
    impl: (c) => (q) =>
      wire(
        c.enc.support.operatorTickets({
          ...(q?.status !== undefined ? { status: q.status } : {}),
          ...(q?.academy !== undefined ? { academy: q.academy } : {}),
          ...(q?.cursor !== undefined ? { cursor: q.cursor } : {}),
          ...(q?.limit !== undefined ? { limit: q.limit } : {}),
        }),
      ),
  },
  operatorTicket: {
    service: "support",
    endpoint: "GET /support/operator/tickets/:id",
    impl: (c) => (id) => wire(c.enc.support.operatorTicket(id)),
  },
  operatorReplyTicket: {
    service: "support",
    endpoint: "POST /support/operator/tickets/:id/messages",
    impl: (c) => (i) =>
      wire(c.enc.support.operatorReply(i.id, { idempotencyKey: i.idempotencyKey, body: i.body })),
  },
  operatorRequestFile: {
    service: "support",
    endpoint: "POST /support/operator/tickets/:id/file-requests",
    impl: (c) => (i) =>
      wire(
        c.enc.support.operatorRequestFile(i.id, { idempotencyKey: i.idempotencyKey, body: i.body }),
      ),
  },
  operatorRequestedFile: {
    service: "support",
    endpoint: "GET /support/operator/tickets/:id/file-requests/:requestId/file",
    impl: (c) => (i) => wire(c.enc.support.operatorRequestedFile(i.id, i.requestId)),
  },
  operatorResolveTicket: {
    service: "support",
    endpoint: "PUT /support/operator/tickets/:id/resolve",
    impl: (c) => (i) =>
      wire(c.enc.support.operatorResolveTicket(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  operatorReleases: {
    service: "support",
    endpoint: "GET /support/operator/releases",
    impl: (c) => () => wire(c.enc.support.operatorReleases()),
  },
  operatorLiveReleases: {
    service: "support",
    endpoint: "GET /support/operator/releases/live",
    impl: (c) => () => wire(c.enc.support.operatorLiveReleases()),
  },
  setOperatorRelease: {
    service: "support",
    endpoint: "PUT /support/operator/releases/:platform",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setOperatorRelease(i.platform, {
          idempotencyKey: i.idempotencyKey,
          minimumVersion: i.minimumVersion,
          forceUpdateBelow: i.forceUpdateBelow,
          updateUrl: i.updateUrl,
          reason: i.reason,
        }),
      ),
  },
  operatorIncidents: {
    service: "support",
    endpoint: "GET /support/operator/incidents",
    impl: (c) => (q) =>
      wire(c.enc.support.operatorIncidents(q?.state !== undefined ? { state: q.state } : {})),
  },
  operatorIncident: {
    service: "support",
    endpoint: "GET /support/operator/incidents/:id",
    impl: (c) => (id) => wire(c.enc.support.operatorIncident(id)),
  },
  declareOperatorIncident: {
    service: "support",
    endpoint: "POST /support/operator/incidents",
    impl: (c) => (i) =>
      wire(
        c.enc.support.declareOperatorIncident({
          idempotencyKey: i.idempotencyKey,
          title: i.title,
          severity: i.severity,
          areas: [...i.areas],
          body: i.body,
        }),
      ),
  },
  postOperatorIncidentUpdate: {
    service: "support",
    endpoint: "POST /support/operator/incidents/:id/updates",
    impl: (c) => (i) =>
      wire(
        c.enc.support.postOperatorIncidentUpdate(i.id, {
          idempotencyKey: i.idempotencyKey,
          status: i.status,
          body: i.body,
          ...(i.severity !== undefined ? { severity: i.severity } : {}),
        }),
      ),
  },
  operatorProposals: {
    service: "support",
    endpoint: "GET /support/operator/proposals",
    impl: (c) => (q) =>
      wire(c.enc.support.operatorProposals(q?.state !== undefined ? { state: q.state } : {})),
  },
  operatorProposal: {
    service: "support",
    endpoint: "GET /support/operator/proposals/:id",
    impl: (c) => (id) => wire(c.enc.support.operatorProposal(id)),
  },
  createOperatorProposal: {
    service: "support",
    endpoint: "POST /support/operator/proposals",
    impl: (c) => (i) =>
      wire(
        c.enc.support.createOperatorProposal({
          idempotencyKey: i.idempotencyKey,
          tenantId: i.tenantId,
          plan: i.plan,
          billedPlan: i.billedPlan,
          period: i.period,
          currency: i.currency,
          athletes: i.athletes,
          academies: i.academies,
          branches: i.branches,
          staffLogins: i.staffLogins,
          addOns: i.addOns.map((a) => ({ id: a.id, units: a.units })),
          priceBookVersion: i.priceBookVersion,
          charges: i.charges.map((x) => ({
            key: x.key,
            cadence: x.cadence,
            amountMinor: x.amountMinor,
          })),
          validUntil: i.validUntil,
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },
  moveOperatorProposal: {
    service: "support",
    endpoint: "POST /support/operator/proposals/:id/status",
    impl: (c) => (i) =>
      wire(
        c.enc.support.moveOperatorProposal(i.id, {
          idempotencyKey: i.idempotencyKey,
          status: i.status,
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },
  operatorSafeguardingLeadConfirmations: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/safeguarding-lead/confirmations",
    impl: (c) => (id) => wire(c.enc.support.operatorSafeguardingLeadConfirmations(id)),
  },
  confirmOperatorSafeguardingLead: {
    service: "support",
    endpoint: "POST /support/operator/safeguarding-lead/confirmations/:confirmationId/confirm",
    impl: (c) => (i) =>
      wire(
        c.enc.support.operatorConfirmSafeguardingLead(i.confirmationId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  operatorDslRotaHealth: {
    service: "support",
    endpoint: "GET /support/operator/safeguarding/dsl-rota/health",
    impl: (c) => () => wire(c.enc.support.operatorDslRotaHealth()),
  },
  clearOperatorDslRotaDeadLetters: {
    service: "support",
    endpoint: "POST /support/operator/safeguarding/dsl-rota/dead-letters/clear",
    impl: (c) => (i) =>
      wire(
        c.enc.support.operatorClearDslRotaDeadLetters({
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  operatorStarterPolicies: {
    service: "support",
    endpoint: "GET /support/operator/starter-policies",
    impl: (c) => () => wire(c.enc.support.operatorStarterPolicies()),
  },
  saveOperatorStarterDraft: {
    service: "support",
    endpoint: "PUT /support/operator/starter-policies/:kind/draft",
    impl: (c) => (i) =>
      wire(
        c.enc.support.saveOperatorStarterDraft(i.kind, {
          idempotencyKey: i.idempotencyKey,
          body: i.body,
          changeNote: i.changeNote,
        }),
      ),
  },
  discardOperatorStarterDraft: {
    service: "support",
    endpoint: "POST /support/operator/starter-policies/:kind/discard",
    impl: (c) => (i) =>
      wire(
        c.enc.support.discardOperatorStarterDraft(i.kind, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  approveOperatorStarterVersion: {
    service: "support",
    endpoint: "POST /support/operator/starter-policies/:kind/approve",
    impl: (c) => (i) =>
      wire(
        c.enc.support.approveOperatorStarterVersion(i.kind, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          etag: i.etag,
          counselName: i.counselName,
          counselReference: i.counselReference,
        }),
      ),
  },
  operatorNotificationCopy: {
    service: "support",
    endpoint: "GET /support/operator/notification-copy",
    impl: (c) => () => wire(c.enc.support.operatorNotificationCopy()),
  },
  operatorNotificationCopyOne: {
    service: "support",
    endpoint: "GET /support/operator/notification-copy/:key/:locale",
    impl: (c) => (i) => wire(c.enc.support.operatorNotificationCopyOne(i.key, i.locale)),
  },
  saveOperatorNotificationCopyDraft: {
    service: "support",
    endpoint: "PUT /support/operator/notification-copy/:key/:locale/:channel/draft",
    impl: (c) => (i) =>
      wire(
        c.enc.support.saveOperatorNotificationCopyDraft(i.key, i.locale, i.channel, {
          idempotencyKey: i.idempotencyKey,
          subject: i.subject ?? null,
          body: i.body,
          changeNote: i.changeNote,
        }),
      ),
  },
  discardOperatorNotificationCopyDraft: {
    service: "support",
    endpoint: "POST /support/operator/notification-copy/:key/:locale/:channel/discard",
    impl: (c) => (i) =>
      wire(
        c.enc.support.discardOperatorNotificationCopyDraft(i.key, i.locale, i.channel, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  publishOperatorNotificationCopy: {
    service: "support",
    endpoint: "POST /support/operator/notification-copy/:key/:locale/:channel/publish",
    impl: (c) => (i) =>
      wire(
        c.enc.support.publishOperatorNotificationCopy(i.key, i.locale, i.channel, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          reason: i.reason,
        }),
      ),
  },
  withdrawOperatorNotificationCopy: {
    service: "support",
    endpoint: "POST /support/operator/notification-copy/:key/:locale/:channel/withdraw",
    impl: (c) => (i) =>
      wire(
        c.enc.support.withdrawOperatorNotificationCopy(i.key, i.locale, i.channel, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  operatorRoster: {
    service: "support",
    endpoint: "GET /support/operator/roster",
    impl: (c) => async () => wire((await c.enc.support.operatorRoster()).operators),
  },
  setOperatorRoster: {
    service: "support",
    endpoint: "PUT /support/operator/roster/:userId",
    impl: (c) => (i) =>
      wire(
        c.enc.support.setOperatorRoster(i.userId, {
          idempotencyKey: i.idempotencyKey,
          capabilities: [...i.capabilities],
          reason: i.reason,
        }),
      ),
  },
  inviteOperator: {
    service: "support",
    endpoint: "POST /support/operator/roster/invite",
    impl: (c) => (i) =>
      wire(
        c.enc.support.inviteOperator({
          idempotencyKey: i.idempotencyKey,
          email: i.email,
          name: i.name,
          capabilities: [...i.capabilities],
          reason: i.reason,
        }),
      ),
  },
  removeOperatorRoster: {
    service: "support",
    endpoint: "PUT /support/operator/roster/:userId/remove",
    impl: (c) => (i) =>
      wire(
        c.enc.support.removeOperatorRoster(i.userId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  resetOperatorFactor: {
    service: "support",
    endpoint: "PUT /support/operator/roster/:userId/reset-factor",
    impl: (c) => (i) =>
      wire(
        c.enc.support.resetOperatorFactor(i.userId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  // "Reset second step" (ACA-2707 wave 0): a second operator decides a roster holder's ask.
  operatorFactorResets: {
    service: "support",
    endpoint: "GET /support/operator/factor-resets",
    impl: (c) => async () => wire((await c.enc.support.operatorFactorResets()).requests),
  },
  decideOperatorFactorReset: {
    service: "support",
    endpoint: "PUT /support/operator/factor-resets/:id/decision",
    impl: (c) => (i) =>
      wire(
        c.enc.support.decideOperatorFactorReset(i.id, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
          reason: i.reason,
        }),
      ),
  },
  // Operator recovery (ACA-2707): `platform_config` decides another operator's request.
  operatorRecoveryRequests: {
    service: "support",
    endpoint: "GET /support/operator/recovery-requests",
    impl: (c) => async () => wire((await c.enc.support.operatorRecoveryRequests()).requests),
  },
  decideOperatorRecovery: {
    service: "support",
    endpoint: "PUT /support/operator/recovery-requests/:id/decision",
    impl: (c) => (i) =>
      wire(
        c.enc.support.decideOperatorRecovery(i.id, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
          reason: i.reason,
        }),
      ),
  },
  markAcademyLive: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/go-live",
    impl: (c) => (i) =>
      wire(
        c.enc.support.markAcademyLive(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          ...(i.origin !== undefined ? { origin: i.origin } : {}),
        }),
      ),
  },
  operatorErasure: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/erasure",
    impl: (c) => (id) => wire(c.enc.support.operatorErasure(id)),
  },
  startOperatorErasure: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/erasure",
    impl: (c) => (i) =>
      wire(
        c.enc.support.startOperatorErasure(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
          academyName: i.academyName,
          ...(i.endedAt ? { endedAt: i.endedAt } : {}),
        }),
      ),
  },
  cancelOperatorErasure: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:id/erasure/cancel",
    impl: (c) => (i) =>
      wire(
        c.enc.support.cancelOperatorErasure(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  operatorErasureConfirmation: {
    service: "support",
    endpoint: "GET /support/operator/tenants/:id/erasure/confirmation",
    impl: (c) => (id) => wire(c.enc.support.operatorErasureConfirmation(id)),
  },
  operatorAcademyInvites: {
    service: "support",
    endpoint: "GET /support/operator/academy-invites",
    impl: (c) => async () => wire((await c.enc.support.operatorAcademyInvites()).invites),
  },
  operatorFoundingPlaces: {
    service: "support",
    endpoint: "GET /support/operator/founding-places",
    impl: (c) => () => wire(c.enc.support.operatorFoundingPlaces()),
  },
  issueAcademyInvite: {
    service: "support",
    endpoint: "POST /support/operator/academy-invites",
    impl: (c) => (i) =>
      wire(
        c.enc.support.issueAcademyInvite({
          email: i.email,
          ...(i.note !== undefined ? { note: i.note } : {}),
          ...(i.ttlDays !== undefined ? { ttlDays: i.ttlDays } : {}),
          ...(i.language !== undefined ? { language: i.language } : {}),
          ...(i.offer ? { offer: i.offer } : {}),
        }),
      ),
  },
  revokeAcademyInvite: {
    service: "support",
    endpoint: "DELETE /support/operator/academy-invites/:id",
    impl: (c) => (id) => wire(c.enc.support.revokeAcademyInvite(id)),
  },
  releaseFoundingOfferPlace: {
    service: "support",
    endpoint: "POST /support/operator/academy-invites/:id/release-offer-place",
    impl: (c) => (i) => wire(c.enc.support.releaseFoundingOfferPlace(i.id, { reason: i.reason })),
  },
  operatorTrail: {
    service: "support",
    endpoint: "GET /support/operator/trail",
    impl: (c) => async () => wire((await c.enc.support.operatorTrail({})).entries),
  },
  operatorChangeHistory: {
    service: "support",
    endpoint: "GET /support/operator/change-history",
    impl: (c) => (q) =>
      wire(
        c.enc.support.operatorChangeHistory({
          source: q.source,
          key: q.key,
          tenantId: q.tenantId,
          actorId: q.actorId,
          limit: q.limit,
        }),
      ),
  },
  operatorJobs: {
    service: "support",
    endpoint: "GET /support/operator/jobs",
    impl: (c) => () => wire(c.enc.support.operatorJobs()),
  },
  operatorRetryDeadLetter: {
    service: "support",
    endpoint: "POST /support/operator/jobs/dead-letters/:id/retry",
    impl: (c) => (i) =>
      wire(
        c.enc.support.operatorRetryDeadLetter(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  exitSupportSession: {
    service: "support",
    endpoint: "PUT /support/sessions/:id/exit",
    impl: (c) => (id) => wire(c.enc.support.exitSession(id)),
  },
  helpForRoute: {
    service: "support",
    endpoint: "GET /support/help",
    impl: (c) => (q) =>
      wire(
        c.enc.support.help({
          route: q.route,
          ...(q.locale !== undefined ? { locale: q.locale } : {}),
        }),
      ),
  },
  signInSlides: {
    service: "support",
    endpoint: "GET /public/console-content",
    impl: (c) => (q) =>
      wire(
        c.enc.support.consoleContent({
          context: q.context,
          ...(q.locale !== undefined ? { locale: q.locale } : {}),
        }),
      ),
  },
  whatsNewNotes: {
    service: "support",
    endpoint: "GET /support/whats-new",
    impl: (c) => (q) =>
      wire(c.enc.support.whatsNew(q.locale !== undefined ? { locale: q.locale } : {})),
  },
  createSupportTicket: {
    service: "support",
    endpoint: "POST /support/tickets",
    impl: (c) => (i) =>
      wire(
        c.enc.support.createTicket({
          idempotencyKey: i.idempotencyKey,
          surface: i.surface,
          route: i.route,
          category: i.category,
          message: i.message,
          appVersion: i.appVersion,
          locale: i.locale,
          ...(i.screenshotRef ? { screenshotRef: i.screenshotRef } : {}),
        }),
      ),
  },
  supportTickets: {
    service: "support",
    endpoint: "GET /support/tickets",
    impl: (c) => (q) =>
      wire(
        c.enc.support.listTickets({
          ...(q?.status !== undefined ? { status: q.status } : {}),
          ...(q?.cursor !== undefined ? { cursor: q.cursor } : {}),
          ...(q?.limit !== undefined ? { limit: q.limit } : {}),
        }),
      ),
  },
  supportTicket: {
    service: "support",
    endpoint: "GET /support/tickets/:id",
    impl: (c) => (id) => wire(c.enc.support.getTicket(id)),
  },
  postSupportTicketMessage: {
    service: "support",
    endpoint: "POST /support/tickets/:id/messages",
    impl: (c) => (i) =>
      wire(
        c.enc.support.postTicketMessage(i.id, { idempotencyKey: i.idempotencyKey, body: i.body }),
      ),
  },
  closeSupportTicket: {
    service: "support",
    endpoint: "PUT /support/tickets/:id/close",
    impl: (c) => (i) => wire(c.enc.support.closeTicket(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  sendRequestedFile: {
    service: "support",
    endpoint: "POST /support/tickets/:id/file-requests/:requestId/send",
    impl: (c) => (i) =>
      wire(
        c.enc.support.sendRequestedFile(i.id, i.requestId, {
          idempotencyKey: i.idempotencyKey,
          fileId: i.fileId,
        }),
      ),
  },
  apiKeyRequests: {
    service: "support",
    endpoint: "GET /support/api-keys/:keyId/requests",
    impl: (c) => (q) =>
      wire(
        c.enc.support.apiKeyRequests(q.keyId, {
          ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
          ...(q.limit !== undefined ? { limit: q.limit } : {}),
        }),
      ),
  },
  supportRouting: {
    service: "support",
    endpoint: "GET /support/routing",
    impl: (c) => () => wire(c.enc.support.supportRouting()),
  },
  supportChatIdentity: {
    service: "support",
    endpoint: "GET /support/chat/identity",
    impl: (c) => () => wire(c.enc.support.supportChatIdentity()),
  },
};
