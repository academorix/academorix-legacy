import type {
  ChecklistAnswer,
  ChecklistItem,
  FindingSeverity,
  InspectorHome,
  RouteStop,
  SeverityRule,
  VisitChecklist,
  VisitFinding,
  VisitPhoto,
} from "@academorix/oversight-api";

import { childrenOf, type OutboxItem } from "./outbox.function.ts";

/*
 * What the person sees of a visit while some of what they did has not arrived: the server's checklist
 * (the last good read, live or from the pack kept on the device) with the visit's unsent outbox items laid
 * over it, in the order they were made. So an answer given with no connection shows at once, a finding
 * shows in the visit's list, the sign-off shows the visit as closed, and each of them says "Waiting to
 * send" until the server has it. Pure, no React: the node test runs this file as it is.
 *
 *   applied   queued and sending items, and blocked ones that only wait for an earlier item; and a sent
 *             item the last read is older than (the server has it, the read may not show it yet)
 *   flagged   a failed item or one blocked for good (visit closed, visit gone) is NOT laid over the visit
 *             (the server does not have it); the screen names it so the person goes to the Outbox
 *   never     the server's own fields are never changed: a counted figure, a licence, a contact
 *
 * The overlay invents nothing the server decides: a local finding has no standard, no corrective action;
 * the reply date follows the pack's own severity rules, as the finding form shows it.
 */

export interface OverlayOptions {
  /** When the checklist was read (ms), live or at the pack's download. */
  readAt: number;
}

export interface VisitOverlay {
  checklist: VisitChecklist;
  /** Checklist items whose answer, note or photo has not arrived. */
  pendingItems: ReadonlySet<string>;
  /** Findings (by their local id) that have not arrived. */
  pendingFindings: ReadonlySet<string>;
  startPending: boolean;
  closePending: boolean;
  /** Items of this visit that are not sent: waiting, on their way, blocked or failed. */
  unsent: number;
  /** Items the server refused or gave up on: they need the person. */
  attention: number;
}

/** The clock time a device's own time stands for, as the contract writes it (`HH:MM`). */
export function clockOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The day a reply is due when a finding of `severity` is recorded on `day`, by the pack's own rules. */
export function replyByDay(
  rules: readonly SeverityRule[],
  severity: FindingSeverity,
  day: string,
): string {
  const r = rules.find((x) => x.severity === severity);
  const days = r?.replyDays ?? (r?.replyHours !== undefined ? Math.ceil(r.replyHours / 24) : 0);
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const WRITES = new Set(["start", "answer", "typed", "evidence", "finding", "addition", "close"]);

/** Whether an item is laid over the visit (see the header). */
export function isApplied(item: OutboxItem, readAt: number): boolean {
  if (!WRITES.has(item.kind) || item.parentId) return false;
  switch (item.state) {
    case "queued":
    case "sending":
      return true;
    case "blocked":
      return item.blockedBy === "earlier_failed" || item.blockedBy === "photo_failed";
    case "sent":
      return (item.sentAt ?? 0) > readAt;
    case "failed":
      return false;
  }
}

const photoOf = (child: OutboxItem): VisitPhoto | null => {
  if (child.payload.kind !== "photo") return null;
  if (child.state === "failed") return null;
  if (child.state === "sent" && child.payload.fileId)
    return { name: child.payload.name, fileId: child.payload.fileId, state: "clean" };
  return { name: child.payload.name, state: "pending" };
};

function withPhotos(
  list: readonly VisitPhoto[],
  items: readonly OutboxItem[],
  parentId: string,
): VisitPhoto[] {
  const out = [...list];
  for (const child of childrenOf(items, parentId)) {
    const photo = photoOf(child);
    if (!photo) continue;
    if (photo.fileId && out.some((p) => p.fileId === photo.fileId)) continue;
    out.push(photo);
  }
  return out;
}

const answeredOf = (checklist: VisitChecklist): number =>
  checklist.sections.reduce((n, s) => n + s.items.filter((i) => i.answer !== null).length, 0);

/** The checklist with the visit's unsent items laid over it. */
export function overlayVisit(
  checklist: VisitChecklist,
  all: readonly OutboxItem[],
  options: OverlayOptions,
): VisitOverlay {
  const id = checklist.inspection.id;
  const mine = all.filter((i) => i.inspectionId === id && i.kind !== "note" && !i.parentId);
  const applied = mine.filter((i) => isApplied(i, options.readAt)).sort((a, b) => a.seq - b.seq);
  const unsent = mine.filter((i) => i.state !== "sent");

  const pendingItems = new Set<string>();
  const pendingFindings = new Set<string>();
  let startPending = false;
  let closePending = false;

  let sections = checklist.sections.map((s) => ({ ...s, items: [...s.items] }));
  const findings: VisitFinding[] = [...checklist.findings];
  let state = checklist.state;
  let startedAt = checklist.startedAt;
  let report = checklist.report;

  const change = (itemId: string, fn: (item: ChecklistItem) => ChecklistItem) => {
    sections = sections.map((s) => ({
      ...s,
      items: s.items.map((i) => (i.id === itemId ? fn(i) : i)),
    }));
  };
  const find = (itemId: string) => sections.flatMap((s) => s.items).find((i) => i.id === itemId);

  for (const item of applied) {
    const waiting = item.state !== "sent";
    const p = item.payload;
    if (p.kind === "start") {
      if (state === "not_started") {
        state = "in_progress";
        startedAt = clockOf(item.capturedAt);
      }
      startPending ||= waiting;
    } else if (p.kind === "answer") {
      change(p.itemId, (i) => ({
        ...i,
        answer: p.answer,
        ...(p.note !== undefined ? { note: p.note } : {}),
        photoList: withPhotos(i.photoList, all, item.id),
      }));
      if (waiting || childrenOf(all, item.id).some((c) => c.state !== "sent"))
        pendingItems.add(p.itemId);
    } else if (p.kind === "typed") {
      // An answer by its type shows its outcome on the older row of the same item (a note or a text has none).
      change(p.itemKey, (i) => ({
        ...i,
        ...(p.outcome ? { answer: p.outcome } : {}),
        ...(p.note !== undefined ? { note: p.note } : {}),
        photoList: withPhotos(i.photoList, all, item.id),
      }));
      if (waiting || childrenOf(all, item.id).some((c) => c.state !== "sent"))
        pendingItems.add(p.itemKey);
    } else if (p.kind === "evidence") {
      change(p.itemKey, (i) => ({ ...i, photoList: withPhotos(i.photoList, all, item.id) }));
      if (waiting || childrenOf(all, item.id).some((c) => c.state !== "sent"))
        pendingItems.add(p.itemKey);
    } else if (p.kind === "finding") {
      const target = find(p.itemId);
      const localId = `local-${item.id}`;
      findings.push({
        id: localId,
        itemId: p.itemId,
        textKey: target?.textKey ?? "",
        severity: p.severity,
        what: p.what,
        replyBy: replyByDay(checklist.severityRules, p.severity, checklist.inspection.date),
        standardKey: "",
        photoList: withPhotos([], all, item.id),
      });
      change(p.itemId, (i) => ({ ...i, answer: "not_met", findingId: localId }));
      if (waiting) {
        pendingItems.add(p.itemId);
        pendingFindings.add(localId);
      }
    } else if (p.kind === "addition") {
      // A finding outside the checklist: it has no item, and "other" has no standard until a supervisor places it.
      const localId = `local-${item.id}`;
      findings.push({
        id: localId,
        itemId: `local_extra_${item.seq}`,
        textKey: "",
        severity: p.severity,
        what: p.what,
        replyBy: replyByDay(checklist.severityRules, p.severity, checklist.inspection.date),
        standardKey: p.standardKey === "other" ? "" : p.standardKey,
        photoList: withPhotos([], all, item.id),
        outsideChecklist: true,
        ...(p.standardKey === "other" ? { needsPlacing: true } : {}),
        ...(p.space ? { space: p.space } : {}),
        ...(p.fixedWhileThere !== undefined ? { fixedWhileThere: p.fixedWhileThere } : {}),
        ...(p.academyTold !== undefined ? { academyTold: p.academyTold } : {}),
      });
      if (waiting) pendingFindings.add(localId);
    } else if (p.kind === "close") {
      closePending ||= waiting;
      state = "closed";
      const counts: Record<ChecklistAnswer, number> = {
        met: 0,
        not_met: 0,
        not_seen: 0,
        not_applicable: 0,
      };
      const flat = sections.flatMap((s) => s.items);
      for (const i of flat) if (i.answer) counts[i.answer] += 1;
      report = {
        closedAt: clockOf(item.capturedAt),
        counts,
        closes: flat.filter((i) => i.recheck && i.answer === "met").map((i) => i.id),
        signature: p.signature,
        ...(p.receipt ? { receipt: p.receipt } : {}),
        ...(p.representative ? { representative: p.representative } : {}),
        ...(p.handPhone ? { assurance: "hand_phone" as const } : {}),
        ...(p.representativeNote ? { representativeNote: p.representativeNote } : {}),
      };
    }
  }

  const next: VisitChecklist = {
    ...checklist,
    state,
    ...(startedAt ? { startedAt } : {}),
    sections,
    findings,
    ...(report ? { report } : {}),
  };
  next.totals = { ...checklist.totals, answered: answeredOf(next) };
  return {
    checklist: applied.length ? next : checklist,
    pendingItems,
    pendingFindings,
    startPending,
    closePending,
    unsent: unsent.length,
    attention: mine.filter(
      (i) => i.state === "failed" || (i.state === "blocked" && !isApplied(i, 0)),
    ).length,
  };
}

/* ------------------------------------------------------------------------------------ the day */

/**
 * The inspector's day with what was done on the phone laid over it: a visit started here is on site, a
 * visit closed here is done. The findings recorded here and not yet sent are listed apart (the Findings
 * tab names them from the outbox); the server's list is never added to.
 */
export function overlayHome(
  home: InspectorHome,
  all: readonly OutboxItem[],
  options: OverlayOptions,
): InspectorHome {
  const applied = all.filter((i) => isApplied(i, options.readAt)).sort((a, b) => a.seq - b.seq);
  if (applied.length === 0) return home;
  const status = new Map<string, "on_site" | "done">();
  const startedAt = new Map<string, string>();
  for (const item of applied) {
    if (item.payload.kind === "start") {
      status.set(item.inspectionId, "on_site");
      startedAt.set(item.inspectionId, clockOf(item.capturedAt));
    } else if (item.payload.kind === "close") status.set(item.inspectionId, "done");
  }
  if (status.size === 0) return home;
  const visits: RouteStop[] = home.visits.map((stop) => {
    const s = status.get(stop.inspection.id);
    if (!s) return stop;
    const at = startedAt.get(stop.inspection.id);
    return {
      ...stop,
      inspection: { ...stop.inspection, status: s },
      ...(at && !stop.startedAt ? { startedAt: at } : {}),
    };
  });
  return { ...home, visits };
}
