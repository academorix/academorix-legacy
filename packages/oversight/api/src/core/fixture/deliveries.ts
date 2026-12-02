import type {
  Delivery,
  DeliveriesApi,
  DeliveryChannel,
  DeliveryRecipient,
  DeliveryState,
  ScheduledRun,
} from "../../contracts/deliveries";
import type { ReportFormat } from "../../contracts/reports";
import { ApiError } from "../errors";
import { recordAudit } from "./admin-state";
import { LOCAL_NOW, type AcademyKey, type OfficialKey } from "./base";
import { decodeCursor, encodeCursor } from "./paging";
import {
  filesOf,
  nextId,
  type DeliveryPlan,
  type StoredDelivery,
  type StoredRun,
} from "./files-data";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * Sends on sample data (apps/academorix/docs/src/internal/specs/oversight-api.md, 8.3). Nothing leaves the demo, but a message
 * has a life: it is `queued` for two seconds of the fixture's clock and then it is `sent`, unless
 * its plan says otherwise. The plans are fixed by what is sent, so a demo shows every state:
 * - an invitation to an address whose local part holds `bounce` bounces (`mailbox_unknown`), one
 *   that holds `fail` fails the first time (`provider_unavailable`) and goes on the retry;
 * - the reminder to one academy (`BOUNCING_ACADEMY`) bounces: its contact address is stale;
 * - a sample run of the schedules has one failed delivery (`mailbox_full`) a retry delivers.
 */

/** How long a message waits in the queue, on the fixture's clock. */
export const DELIVERY_QUEUED_MS = 2000;

/** The academy whose contact address no longer exists: a reminder to it bounces. */
export const BOUNCING_ACADEMY: AcademyKey = "falcons";

const outcomeOf = (
  d: StoredDelivery,
): { state: Exclude<DeliveryState, "queued">; reason?: string } => {
  if (d.plan === "bounce") return { state: "bounced", reason: "mailbox_unknown" };
  if (d.plan === "fail_once" && d.attempts < 2)
    return { state: "failed", reason: "provider_unavailable" };
  return { state: "sent" };
};

export function deliveryView(rt: FixtureRuntime, d: StoredDelivery): Delivery {
  const base = { id: d.id, channel: d.channel, attempts: d.attempts, to: d.to };
  if (d.attemptAt === 0 && d.sample)
    return {
      ...base,
      state: d.sample.state,
      at: rt.world().at(d.sample.at),
      ...(d.sample.reason ? { reason: d.sample.reason } : {}),
    };
  const age = rt.now() - d.attemptAt;
  if (age < DELIVERY_QUEUED_MS)
    return { ...base, state: "queued", at: new Date(d.attemptAt).toISOString() };
  const { state, reason } = outcomeOf(d);
  return {
    ...base,
    state,
    at: new Date(d.attemptAt + DELIVERY_QUEUED_MS).toISOString(),
    ...(reason ? { reason } : {}),
  };
}

/** Queues a message to each recipient; answers the stored deliveries. */
export function queueDeliveries(
  rt: FixtureRuntime,
  caller: Caller,
  kind: StoredDelivery["kind"],
  subject: string,
  recipients: readonly { to: DeliveryRecipient; plan: DeliveryPlan; channel?: DeliveryChannel }[],
): StoredDelivery[] {
  const files = filesOf(rt);
  return recipients.map((r) => {
    const d: StoredDelivery = {
      id: nextId(rt, "dlv"),
      authorityId: caller.world.authority.id,
      kind,
      subject,
      channel: r.channel ?? "email",
      to: r.to,
      plan: r.plan,
      attemptAt: rt.now(),
      attempts: 1,
      by: caller.official.id,
    };
    files.deliveries[d.id] = d;
    return d;
  });
}

/** The deliveries of a kind and subject, oldest first. */
export function deliveriesOf(
  rt: FixtureRuntime,
  kind: StoredDelivery["kind"],
  subject: string,
): Delivery[] {
  const authority = rt.world().authority.id;
  return Object.values(filesOf(rt).deliveries)
    .filter((d) => d.kind === kind && d.subject === subject && d.authorityId === authority)
    .map((d) => deliveryView(rt, d));
}

/** The latest reminder's deliveries for a requirement: the ones that share the newest queue time. */
export function latestDeliveries(
  rt: FixtureRuntime,
  kind: StoredDelivery["kind"],
  subject: string,
): Delivery[] {
  const authority = rt.world().authority.id;
  const all = Object.values(filesOf(rt).deliveries).filter(
    (d) => d.kind === kind && d.subject === subject && d.authorityId === authority,
  );
  const newest = Math.max(0, ...all.map((d) => d.attemptAt));
  return all.filter((d) => d.attemptAt === newest).map((d) => deliveryView(rt, d));
}

/** An address with the middle of its local part hidden. */
export const maskAddress = (email: string): string => {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
};

export const invitationPlan = (email: string): DeliveryPlan => {
  const local = email.split("@")[0]!.toLowerCase();
  return local.includes("bounce") ? "bounce" : local.includes("fail") ? "fail_once" : "ok";
};

/** The sample history of the three schedules, with one failed delivery (made once, per authority). */
function ensureSampleRuns(rt: FixtureRuntime): void {
  const world = rt.world();
  const files = filesOf(rt);
  const authorityId = world.authority.id;
  const official = (key: OfficialKey) => ({
    kind: "official" as const,
    id: world.officialRef(key).id,
  });
  const seeds: {
    scheduleId: string;
    reportId: string;
    format: ReportFormat;
    at: string;
    deliveries: { to: OfficialKey; state: "sent" | "failed"; reason?: string; attempts?: number }[];
  }[] = [
    {
      scheduleId: "sch_minister_monthly",
      reportId: "minister_monthly",
      format: "pdf",
      at: "2026-11-01T06:10:00",
      deliveries: [{ to: "chair", state: "sent", attempts: 2 }],
    },
    {
      scheduleId: "sch_licences_expiring",
      reportId: "licences_expiring",
      format: "csv",
      at: "2026-11-09T07:00:00",
      deliveries: [{ to: "licensing", state: "sent" }],
    },
    {
      scheduleId: "sch_inspections_week",
      reportId: "inspections_findings",
      format: "pdf",
      at: "2026-11-08T07:00:00",
      deliveries: [
        { to: "inspector_b", state: "sent" },
        { to: "inspector_c", state: "failed", reason: "mailbox_full" },
      ],
    },
  ];
  for (const seed of seeds) {
    const id = `run_${authorityId}_${seed.scheduleId}`;
    if (files.runs.some((r) => r.id === id)) continue;
    const ids = seed.deliveries.map((x, i) => {
      const d: StoredDelivery = {
        id: `dlv_${authorityId}_${seed.scheduleId}_${i + 1}`,
        authorityId,
        kind: "report_run",
        subject: id,
        channel: "email",
        to: official(x.to),
        // A sample failure is a stuck mailbox: the next attempt gets through.
        plan: x.state === "failed" ? "fail_once" : "ok",
        attemptAt: 0,
        attempts: x.attempts ?? 1,
        sample: { at: seed.at, state: x.state, reason: x.reason },
        by: "",
      };
      files.deliveries[d.id] = d;
      return d.id;
    });
    files.runs.push({
      id,
      authorityId,
      scheduleId: seed.scheduleId,
      reportId: seed.reportId,
      format: seed.format,
      trigger: "schedule",
      at: seed.at,
      deliveryIds: ids,
    });
  }
}

function runView(rt: FixtureRuntime, run: StoredRun): ScheduledRun {
  const files = filesOf(rt);
  return {
    id: run.id,
    scheduleId: run.scheduleId,
    reportId: run.reportId,
    titleKey: run.reportId,
    format: run.format,
    trigger: run.trigger,
    at: typeof run.at === "number" ? new Date(run.at).toISOString() : rt.world().at(run.at),
    deliveries: run.deliveryIds.map((id) => deliveryView(rt, files.deliveries[id]!)),
  };
}

/** The runs of the authority's schedules, newest first. */
export function runsOf(rt: FixtureRuntime, scheduleId?: string): ScheduledRun[] {
  ensureSampleRuns(rt);
  const authority = rt.world().authority.id;
  const stamp = (r: StoredRun) => (typeof r.at === "number" ? r.at : Date.parse(`${r.at}Z`));
  return filesOf(rt)
    .runs.filter((r) => r.authorityId === authority && (!scheduleId || r.scheduleId === scheduleId))
    .sort((a, b) => stamp(b) - stamp(a))
    .map((r) => runView(rt, r));
}

/** One message of a run: who it goes to and how the fixture's provider will treat it. */
export interface RunRecipient {
  to: DeliveryRecipient;
  plan: DeliveryPlan;
}

/** A schedule's report sent once, now (`trigger: "now"`): one delivery per recipient. */
export function startRun(
  rt: FixtureRuntime,
  caller: Caller,
  scheduleId: string,
  reportId: string,
  format: ReportFormat,
  recipients: readonly RunRecipient[],
): ScheduledRun {
  const files = filesOf(rt);
  const queued = queueDeliveries(rt, caller, "report_run", "", recipients);
  const run: StoredRun = {
    id: nextId(rt, "run"),
    authorityId: caller.world.authority.id,
    scheduleId,
    reportId,
    format,
    trigger: "now",
    at: rt.now(),
    deliveryIds: queued.map((d) => d.id),
  };
  for (const d of queued) d.subject = run.id;
  files.runs.push(run);
  recordAudit(rt, caller, LOCAL_NOW, {
    kind: "system",
    what: { key: "sent_scheduled_report", params: { report: reportId, count: queued.length } },
    academy: "all",
  });
  return runView(rt, run);
}

/** The last send of a schedule, for its line: the newest run and its deliveries. */
export function lastSendOf(rt: FixtureRuntime, scheduleId: string) {
  const [run] = runsOf(rt, scheduleId);
  return run ? { at: run.at, recipients: run.deliveries.length, deliveries: run.deliveries } : null;
}

export function deliveriesFixture(rt: FixtureRuntime): DeliveriesApi {
  return {
    listScheduledRuns: (query = {}) =>
      rt.read("listScheduledRuns", () => {
        const caller = rt.caller("reports");
        if (!caller.official.can.exportReports)
          throw new ApiError("permission_denied", "Your role cannot see the sends of schedules.");
        const all = runsOf(rt, query.scheduleId);
        const limit = Math.min(100, Math.max(1, query.limit ?? 25));
        const from = decodeCursor(query.cursor, all.length);
        const items = all.slice(from, from + limit);
        return {
          items,
          ...(from + limit < all.length ? { nextCursor: encodeCursor(from + limit) } : {}),
          total: all.length,
        };
      }),

    retryDelivery: ({ id, idempotencyKey }) =>
      rt.write("retryDelivery", idempotencyKey, () => {
        const caller = rt.caller();
        const d = filesOf(rt).deliveries[id];
        if (!d || d.authorityId !== caller.world.authority.id)
          throw new ApiError("not_found", "Not found.");
        const can = caller.official.can;
        const mayRead =
          d.kind === "report_run"
            ? can.exportReports
            : d.kind === "invitation"
              ? can.manageAccess
              : can.sections.includes("academies");
        if (!mayRead) throw new ApiError("permission_denied", "Your role cannot see this message.");
        const now = deliveryView(rt, d);
        if (now.state === "bounced")
          throw new ApiError(
            "failed_precondition",
            "The address refused it. Correct the address first.",
            [],
            "hard_bounce",
          );
        if (now.state !== "failed")
          throw new ApiError(
            "failed_precondition",
            "Only a message that failed is sent again.",
            [],
            "not_failed",
          );
        d.attempts += 1;
        d.attemptAt = rt.now();
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "system",
          what: { key: "retried_delivery" },
          academy: "all",
        });
        return deliveryView(rt, d);
      }),
  };
}
