import type { OperatorTenantDetail } from "@academorix/api";

/*
 * The record timeline on an academy's page (pure): the operator notes and actions the support
 * service already returns (`detail.log`), plus the two moments the page already knows — when the
 * academy was created and when it went live — newest first. There is no separate timeline read;
 * a moment the server does not give is not invented.
 */

export type TimelineKind = "note" | "action" | "created" | "live";

export interface TimelineEvent {
  id: string;
  kind: TimelineKind;
  /** The action's name, for `action` events. */
  action: string | null;
  body: string | null;
  /** The operator; null for `created` and for a go-live that did not come from Ops. */
  who: string | null;
  at: string;
}

const time = (iso: string): number => {
  const n = Date.parse(iso);
  return Number.isNaN(n) ? 0 : n;
};

export function timelineOf(
  detail: Pick<OperatorTenantDetail, "tenant" | "log" | "liveMarkedBy">,
): TimelineEvent[] {
  const events: TimelineEvent[] = detail.log.map((e) => ({
    id: e.id,
    kind: e.kind,
    action: e.action,
    body: e.body,
    who: e.operatorName,
    at: e.at,
  }));
  events.push({
    id: "created",
    kind: "created",
    action: null,
    body: null,
    who: null,
    at: detail.tenant.createdAt,
  });
  if (detail.tenant.live === true && detail.tenant.liveAt)
    events.push({
      id: "live",
      kind: "live",
      action: null,
      body: null,
      who: detail.liveMarkedBy?.operatorName ?? null,
      at: detail.tenant.liveAt,
    });
  return events.sort((a, b) => time(b.at) - time(a.at));
}
