import type { SiteNewsStatus } from "@academorix/domain";
import { CircleCheck, Clock, Pencil } from "@gravity-ui/icons";
import { useCallback } from "react";

import { formatInZone } from "@/components/dashboard/datetime";
import { StatusChip, type StatusTone } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

/*
 * The words and marks the editor's news shares (canvas SiteNewsMore): the status chip with its icon
 * and word (Draft, Scheduled, Published; colour is never the only signal) and the times, always in
 * the academy's time zone (scheduled times are chosen in it).
 */

const STATUS: Record<SiteNewsStatus, { tone: StatusTone; icon: typeof Pencil }> = {
  draft: { tone: "warning", icon: Pencil },
  scheduled: { tone: "accent", icon: Clock },
  published: { tone: "success", icon: CircleCheck },
};

export function useStatusWord() {
  const t = useT();
  return useCallback((s: SiteNewsStatus) => t.dynamic(`console.website.news.status.${s}`, s), [t]);
}

export function NewsStatusChip({ status }: { status: SiteNewsStatus }) {
  const word = useStatusWord();
  const { tone, icon } = STATUS[status];
  return <StatusChip icon={icon} label={word(status)} tone={tone} />;
}

/**
 * A time in the academy's zone: `clock` "10:40" (with the day when it is not today), `when`
 * "Mon 16 Nov, 08:00", `day` "Thu 12 Nov 2026".
 */
export function newsTime(iso: string, timeZone: string, kind: "clock" | "when" | "day"): string {
  const clock = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  if (kind === "day")
    return formatInZone(iso, timeZone, {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  if (kind === "when")
    return formatInZone(iso, timeZone, {
      weekday: "short",
      day: "numeric",
      month: "short",
      ...clock,
    });
  const dayOf = (d: string) => formatInZone(d, timeZone, { dateStyle: "short" });
  return dayOf(iso) === dayOf(new Date().toISOString())
    ? formatInZone(iso, timeZone, clock)
    : formatInZone(iso, timeZone, { day: "numeric", month: "short", ...clock });
}
