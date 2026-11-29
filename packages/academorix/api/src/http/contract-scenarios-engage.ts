import { newIdempotencyKey } from "../core/idempotency";
import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for the engagement lane (ENGAGE): dashboard analytics, reports, messaging
 * and the front desk. Spread into `SCENARIOS` (contract-scenarios.ts); recorded by
 * `SMOKE_SCENARIOS=… smoke:http --record`, replayed by `contract.test.ts`. Ids come from earlier
 * reads (the fixture world and the seeded backend both answer). `owner-engage-writes` writes
 * (a thread, a saved report, a visitor in and out) — re-runnable, new records each run.
 */

export const ENGAGE_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-analytics",
    persona: "owner",
    async run(api) {
      await api.me();
      return {
        analyticsOverview: await api.analyticsOverview(),
        attendanceStats: await api.attendanceStats(),
        financeStats: await api.financeStats(),
        enrollmentStats: await api.enrollmentStats(),
        developmentStats: await api.developmentStats(),
      };
    },
  },
  {
    name: "owner-reports",
    persona: "owner",
    async run(api) {
      await api.me();
      const catalog = await api.reportCatalog();
      return {
        reportCatalog: catalog,
        attendanceAnalytics: await api.attendanceAnalytics({ period: "12w", groupBy: "team" }),
        runReport: await api.runReport({ key: "revenue", filters: { period: "6m" } }),
        savedReports: await api.savedReports(),
        reportRecipients: await api.reportRecipients(),
        reportSchedules: await api.reportSchedules(),
      };
    },
  },
  {
    name: "owner-messaging",
    persona: "owner",
    async run(api) {
      await api.me();
      const inbox = await api.messageInbox({});
      const first = inbox.threads[0];
      return {
        messageInbox: inbox,
        messageContacts: await api.messageContacts({}),
        searchMessages: await api.searchMessages({ q: "test" }),
        ...(first ? { messageThread: await api.messageThread(first.id) } : {}),
      };
    },
  },
  {
    name: "owner-front-desk",
    persona: "owner",
    async run(api) {
      await api.me();
      return {
        frontDeskToday: await api.frontDeskToday(),
        receptionBoard: await api.receptionBoard({}),
        visitorLog: await api.visitorLog({}),
        dayPassVenues: await api.dayPassVenues({}),
        dayPasses: await api.dayPasses({}),
        walkInLookup: await api.walkInLookup({ q: "Ha" }),
      };
    },
  },
  {
    name: "coach-engage",
    persona: "coach",
    async run(api) {
      await api.me();
      return {
        attendanceStats: await api.attendanceStats(),
        developmentStats: await api.developmentStats(),
        messageInbox: await api.messageInbox({}),
        messageContacts: await api.messageContacts({}),
      };
    },
  },
  {
    name: "family-messaging",
    persona: "family",
    async run(api) {
      await api.me();
      return {
        messageInbox: await api.messageInbox({}),
        messageContacts: await api.messageContacts({}),
      };
    },
  },
  {
    name: "owner-engage-writes",
    persona: "owner",
    async run(api) {
      await api.me();
      const contacts = await api.messageContacts({});
      const to = contacts.find((c) => c.kind === "guardian") ?? contacts[0]!;
      const thread = await api.startThread({
        idempotencyKey: newIdempotencyKey(),
        subject: "Contract check",
        userIds: [to.userId],
        body: "Hello from the contract scenario",
      });
      const sent = await api.sendMessage({
        idempotencyKey: newIdempotencyKey(),
        threadId: thread.id,
        body: "A second message",
      });
      const saved = await api.saveReport({
        idempotencyKey: newIdempotencyKey(),
        name: "Contract check",
        key: "attendance",
        filters: { period: "12w" },
        groupBy: "team",
        shared: false,
      });
      const visitor = await api.checkInVisitor({
        idempotencyKey: newIdempotencyKey(),
        name: "Contract Visitor",
        purpose: "meeting",
        hostName: "Front desk",
        area: "Reception",
      });
      return {
        startThread: thread,
        sendMessage: sent,
        messageThread: await api.messageThread(thread.id),
        markThreadRead: await api.markThreadRead({ threadId: thread.id }),
        markDelivered: await api.markDelivered({ threadId: thread.id }),
        messageInbox: await api.messageInbox({}),
        saveReport: saved,
        savedReports: await api.savedReports(),
        checkInVisitor: visitor,
        checkOutVisitor: await api.checkOutVisitor({
          idempotencyKey: newIdempotencyKey(),
          visitorId: visitor.id,
        }),
        visitorLog: await api.visitorLog({}),
        removeSavedReport: await api.removeSavedReport({
          idempotencyKey: newIdempotencyKey(),
          id: saved.id,
        }),
      };
    },
  },
];
