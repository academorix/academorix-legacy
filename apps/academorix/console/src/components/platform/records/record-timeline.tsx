import { avatarRoleFor } from "@academorix/domain";
import { Calendar, Comment, CreditCard, Envelope, Gear, Pencil } from "@gravity-ui/icons";
import { Timeline } from "@heroui-pro/react/timeline";
import { Button, ToggleButton } from "@heroui/react";
import { useMemo, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { useI18n } from "@/components/i18n/i18n";

import { EmptyState } from "../empty-state";
import {
  filterByKinds,
  groupByDay,
  presentKinds,
  showsFilters,
  type TimelineKind,
  type TimelineRow,
} from "./record-timeline-model";

/*
 * <RecordTimeline /> (R1-30, decision 15): the one timeline on every record, on HeroUI Pro
 * `Timeline`. Entries newest first, grouped by day; each row says who (the staff member's official
 * photo or their drawn avatar), what (in words) and when (relative, with the full date in words for
 * screen readers). Filters by kind appear only for the kinds the record has. The entries are what
 * the server returned to this reader: nothing is filtered to hide, nothing is invented here.
 */

export interface RecordTimelineItem extends TimelineRow {
  /** Who did it; `null` userId = the system (a job, a webhook). */
  actor: { name: string; userId: string | null; role: string };
  tone?: "current" | "success" | "muted";
  /** The row's content: the line in words, a comment, a diff. */
  content: ReactNode;
}

const KIND_ICON: Record<TimelineKind, ComponentType<{ className?: string }>> = {
  notes: Comment,
  changes: Pencil,
  messages: Envelope,
  money: CreditCard,
  attendance: Calendar,
};

/** Relative time; the full date in words is the screen-reader name and the tooltip. */
export function TimelineWhen({ iso }: { iso: string }) {
  const { format } = useI18n();
  const full = format.dateTime(iso, { dateStyle: "full", timeStyle: "short" });
  return (
    <time dateTime={iso} title={full}>
      <span aria-hidden>{format.relative(iso)}</span>
      <span className="sr-only">{full}</span>
    </time>
  );
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

export function RecordTimeline({
  items,
  label,
  empty,
  hasMore,
  isFetchingMore,
  onLoadMore,
  note,
}: {
  items: readonly RecordTimelineItem[];
  /** Accessible name of the whole timeline. */
  label: string;
  /** What shows when the record has no entries at all. */
  empty: ReactNode;
  hasMore?: boolean;
  isFetchingMore?: boolean;
  onLoadMore?: () => void;
  /** A quiet line above the list (for example a part of the history this reader can't see). */
  note?: ReactNode;
}) {
  const { t, format } = useI18n();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const [selected, setSelected] = useState<ReadonlySet<TimelineKind>>(new Set());
  const kinds = useMemo(() => presentKinds(items), [items]);
  const shown = useMemo(() => filterByKinds(items, selected), [items, selected]);
  const days = useMemo(() => groupByDay(shown), [shown]);
  const toggle = (k: TimelineKind, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(k);
      else n.delete(k);
      return n;
    });

  if (items.length === 0 && !hasMore) return empty;

  return (
    <section aria-label={label} className="space-y-3">
      {!online ? (
        <p className="type-small text-muted" role="status">
          {t("console.timeline.offline")}
        </p>
      ) : null}
      {note ? <p className="type-small text-muted">{note}</p> : null}
      {showsFilters(kinds) ? (
        <div
          aria-label={t("console.timeline.filters")}
          className="flex flex-wrap gap-1.5"
          role="group"
        >
          {kinds.map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <ToggleButton
                key={k}
                isSelected={selected.has(k)}
                size="sm"
                variant="ghost"
                onChange={(on) => toggle(k, on)}
              >
                <Icon aria-hidden className="size-3.5" />
                {t(`console.timeline.kind.${k}`)}
              </ToggleButton>
            );
          })}
        </div>
      ) : null}
      {days.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="message"
          title={t("console.timeline.filteredEmpty")}
          why={t("console.timeline.filteredEmptyWhy")}
          action={
            <Button size="sm" variant="secondary" onPress={() => setSelected(new Set())}>
              {t("console.timeline.clearFilters")}
            </Button>
          }
        />
      ) : (
        days.map((g) => {
          const heading =
            g.relation === "today"
              ? t("console.timeline.today")
              : g.relation === "yesterday"
                ? t("console.timeline.yesterday")
                : format.date(g.at, "long");
          return (
            <div key={g.day} className="space-y-1">
              <h4 className="type-label text-muted">{heading}</h4>
              <Timeline aria-label={heading} density="compact" size="sm">
                {g.rows.map((r) => {
                  const row = r as RecordTimelineItem;
                  const Icon = KIND_ICON[row.kind];
                  return (
                    <Timeline.Item key={row.id} status={row.tone ?? "default"}>
                      <Timeline.Rail>
                        <Timeline.Marker aria-hidden="true">
                          <Icon />
                        </Timeline.Marker>
                        <Timeline.Connector />
                      </Timeline.Rail>
                      <Timeline.Content>
                        <div className="flex items-start gap-2">
                          {row.actor.userId ? (
                            <StaffAvatar
                              className="size-7"
                              name={row.actor.name}
                              role={avatarRoleFor(row.actor.role)}
                              seed={row.actor.userId}
                              shape="circle"
                              userId={row.actor.userId}
                            />
                          ) : (
                            <span
                              aria-label={row.actor.name}
                              className="inline-flex size-7 shrink-0 items-center justify-center rounded-control bg-surface-secondary text-muted"
                              role="img"
                            >
                              <Gear aria-hidden className="size-3.5" />
                            </span>
                          )}
                          <div className="min-w-0 flex-1">{row.content}</div>
                        </div>
                      </Timeline.Content>
                    </Timeline.Item>
                  );
                })}
              </Timeline>
            </div>
          );
        })
      )}
      {hasMore ? (
        <Button isPending={isFetchingMore} size="sm" variant="secondary" onPress={onLoadMore}>
          {t("console.activity.older")}
        </Button>
      ) : null}
    </section>
  );
}
