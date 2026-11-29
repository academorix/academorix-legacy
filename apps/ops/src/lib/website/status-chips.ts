import type { WebsiteStatus, WebsiteStatusChip } from "@academorix/api";

/*
 * Ops > Website > Status chips, the plain logic (no React, so a test can load it): the counts
 * above the table, the search and filters, the export, and "did someone else save a change while
 * this one was open".
 */

export type KindFilter = "all" | "topic" | "page";
export type StatusFilter = "all" | WebsiteStatus;

export const STATUS_ORDER: readonly WebsiteStatus[] = ["live", "beta_invite", "coming"];

export function statusCounts(list: readonly WebsiteStatusChip[]): {
  byStatus: Record<WebsiteStatus, number>;
  topic: number;
  page: number;
  total: number;
} {
  const byStatus: Record<WebsiteStatus, number> = { live: 0, beta_invite: 0, coming: 0 };
  let topic = 0;
  let page = 0;
  for (const s of list) {
    byStatus[s.status] += 1;
    if (s.kind === "page") page += 1;
    else topic += 1;
  }
  return { byStatus, topic, page, total: list.length };
}

const fold = (s: string): string => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Name or address contains the text (case and accents ignored); kind and status narrow it. */
export function filterStatuses(
  list: readonly WebsiteStatusChip[],
  f: { query: string; kind: KindFilter; status: StatusFilter },
): WebsiteStatusChip[] {
  const q = fold(f.query.trim());
  return list.filter(
    (s) =>
      (f.kind === "all" || s.kind === f.kind) &&
      (f.status === "all" || s.status === f.status) &&
      (q === "" || fold(s.label).includes(q) || fold(s.key).includes(q)),
  );
}

const csvCell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The list as CSV: what the site, the console Apps page and the trust pages read. */
export function statusesCsv(list: readonly WebsiteStatusChip[]): string {
  const head = ["key", "name", "kind", "status", "changed_at", "reason"];
  const lines = list.map((s) =>
    [s.key, s.label, s.kind, s.status, s.changedAt, s.reason ?? ""].map(csvCell).join(","),
  );
  return [head.join(","), ...lines].join("\r\n");
}

/**
 * Someone saved a change while this dialog was open: the item's last change is no longer the one
 * the operator started from.
 */
export const savedMeanwhile = (
  opened: Pick<WebsiteStatusChip, "changedAt" | "status">,
  now: Pick<WebsiteStatusChip, "changedAt" | "status"> | undefined,
): boolean => !!now && (now.changedAt !== opened.changedAt || now.status !== opened.status);

/** Several items at once: how many would actually change (the ones already at the status stay). */
export const changingCount = (
  items: readonly Pick<WebsiteStatusChip, "status">[],
  to: WebsiteStatus,
): number => items.filter((i) => i.status !== to).length;
