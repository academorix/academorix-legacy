import { useAnnouncements, useReportAnnouncementsSeen } from "@academorix/api/react";
import { useMemo } from "react";
import { View } from "react-native";

import { AnnouncementCard } from "@/components/shared/announcement-card";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";

/** Academy announcements the caller can see — pinned first, then newest. */
export default function Announcements() {
  const { t } = useI18n();
  const query = useAnnouncements();
  // Opening the feed is a read receipt for what it shows (the announcement read rate).
  useReportAnnouncementsSeen(query.data);
  const sorted = useMemo(() => {
    const list = [...(query.data ?? [])];
    list.sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || b.publishedAt.localeCompare(a.publishedAt),
    );
    return list;
  }, [query.data]);

  return (
    <QueryState query={query}>
      {() =>
        sorted.length === 0 ? (
          <Empty
            pictogram="message"
            title={t("mobile.announcements.empty.title")}
            description={t("mobile.announcements.empty.description")}
          />
        ) : (
          <Screen onRefresh={() => query.refetch()}>
            {sorted.some((a) => a.pinned) ? (
              <Section title={t("mobile.announcements.pinned")}>
                <View className="gap-3">
                  {sorted
                    .filter((a) => a.pinned)
                    .map((a) => (
                      <AnnouncementCard key={a.id} announcement={a} />
                    ))}
                </View>
              </Section>
            ) : null}
            {sorted.some((a) => !a.pinned) ? (
              <Section title={t("mobile.announcements.latest")}>
                <View className="gap-3">
                  {sorted
                    .filter((a) => !a.pinned)
                    .map((a) => (
                      <AnnouncementCard key={a.id} announcement={a} />
                    ))}
                </View>
              </Section>
            ) : null}
          </Screen>
        )
      }
    </QueryState>
  );
}
