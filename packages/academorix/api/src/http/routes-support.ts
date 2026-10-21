/**
 * Support access + help (spec 046) — services/platform/support. Grants (create, list, revoke, activity),
 * the session marker for the Impersonation Banner, the Operator Console (academies, open grants,
 * enter / exit), route help, contact-support tickets and the Intercom identity for staff.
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
        c.enc.support.suspendTenant(i.id, { idempotencyKey: i.idempotencyKey, reason: i.reason }),
      ),
  },
  reinstateAcademy: {
    service: "support",
    endpoint: "PUT /support/operator/tenants/:id/reinstate",
    impl: (c) => (i) =>
      wire(
        c.enc.support.reinstateTenant(i.id, { idempotencyKey: i.idempotencyKey, reason: i.reason }),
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
  intercomIdentity: {
    service: "support",
    endpoint: "GET /support/intercom/identity",
    impl: (c) => (q) =>
      wire(c.enc.support.intercomIdentity(q?.locale !== undefined ? { locale: q.locale } : {})),
  },
};
