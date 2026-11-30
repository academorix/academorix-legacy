import { useAnnouncements, useReportAnnouncementsSeen } from "@academorix/api/react";
import type { Announcement } from "@academorix/domain";
import { useMemo } from "react";

import { AnnouncementCard } from "@/src/components/shared/announcement-card";
import { Empty } from "@/src/components/ui/empty";
import { Eyebrow } from "@/src/components/ui/typography";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";

/** One row of the feed: a group title ("Pinned", "Latest") or an announcement. */
type FeedRow =
  | { kind: "title"; id: string; label: string }
  | { kind: "card"; id: string; announcement: Announcement };

/** Only the first screenful arrives in order; rows scrolled to later appear as they are. */
const RISE_ROWS = 8;

/** Academy announcements the caller can see: pinned first, then newest. */
export default function Announcements() {
  const { t } = useI18n();
  const query = useAnnouncements();
  // Opening the feed is a read receipt for what it shows (the announcement read rate).
  useReportAnnouncementsSeen(query.data);
  const rows = useMemo<FeedRow[]>(() => {
    const list = [...(query.data ?? [])];
    list.sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || b.publishedAt.localeCompare(a.publishedAt),
    );
    const pinned = list.filter((a) => a.pinned);
    const latest = list.filter((a) => !a.pinned);
    const card = (a: Announcement): FeedRow => ({ kind: "card", id: a.id, announcement: a });
    return [
      ...(pinned.length
        ? [
            { kind: "title", id: "title.pinned", label: t("mobile.announcements.pinned") } as const,
            ...pinned.map(card),
          ]
        : []),
      ...(latest.length
        ? [
            { kind: "title", id: "title.latest", label: t("mobile.announcements.latest") } as const,
            ...latest.map(card),
          ]
        : []),
    ];
  }, [query.data, t]);

  return (
    <QueryState query={query} title={t("mobile.queryState.title.announcements")}>
      {() =>
        rows.length === 0 ? (
          <Empty
            pictogram="message"
            title={t("mobile.announcements.empty.title")}
            description={t("mobile.announcements.empty.description")}
          />
        ) : (
          <ListScreen
            testID="announcements.list"
            data={rows}
            keyExtractor={(r) => r.id}
            header={<ToneGlow testID="announcements.glow" />}
            renderItem={(r, i) =>
              r.kind === "title" ? (
                <Eyebrow accessibilityRole="header" className="px-1 pt-3">
                  {r.label}
                </Eyebrow>
              ) : i < RISE_ROWS ? (
                <Rise index={i}>
                  <AnnouncementCard announcement={r.announcement} />
                </Rise>
              ) : (
                <AnnouncementCard announcement={r.announcement} />
              )
            }
            onRefresh={() => query.refetch()}
          />
        )
      }
    </QueryState>
  );
}
