import { Timeline } from "@heroui-pro/react/timeline";
import type { ReactNode } from "react";

/*
 * ActivityTimeline — the one History view (spec 056 §14): a HeroUI Pro Timeline with a
 * marker icon, a title, a when/who line and an optional detail. Record history (audit),
 * an athlete's career events and any future "Activity" section render through it. A row
 * with `onPress` is a real button (keyboard + screen reader), never a clickable div.
 */

export interface ActivityEntry {
  id: string;
  icon: ReactNode;
  status?: "default" | "current" | "success" | "warning" | "danger" | "muted";
  title: ReactNode;
  /** Who / when, small and muted. */
  meta?: ReactNode;
  detail?: ReactNode;
  onPress?: () => void;
  /** Accessible name for the pressable row. */
  pressLabel?: string;
}

export function ActivityTimeline({
  entries,
  label,
}: {
  entries: readonly ActivityEntry[];
  label: string;
}) {
  return (
    <Timeline aria-label={label} density="compact" size="sm">
      {entries.map((e) => {
        const body = (
          <>
            {/* Spans, not <p>/<div>: the body may sit inside a <button>, which holds phrasing content only. */}
            <span className="m-0 block text-sm font-medium leading-tight">{e.title}</span>
            {e.meta ? <span className="type-small m-0 block text-muted">{e.meta}</span> : null}
            {e.detail ? <span className="type-small m-0 block">{e.detail}</span> : null}
          </>
        );
        return (
          <Timeline.Item key={e.id} align="start" status={e.status ?? "default"}>
            <Timeline.Marker aria-hidden="true">{e.icon}</Timeline.Marker>
            <Timeline.Content className="gap-1">
              {e.onPress ? (
                <button
                  aria-label={e.pressLabel}
                  className="w-full rounded-md px-2 py-1 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
                  type="button"
                  onClick={e.onPress}
                >
                  {body}
                </button>
              ) : (
                body
              )}
            </Timeline.Content>
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}
