import { useAnnouncements } from "@academorix/api/react";
import { useMemo } from "react";
import { View } from "react-native";

import { AnnouncementCard } from "@/components/shared/announcement-card";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";

/** Academy announcements the caller can see — pinned first, then newest. */
export default function Announcements() {
  const query = useAnnouncements();
  const sorted = useMemo(() => {
    const list = [...(query.data ?? [])];
    list.sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) || b.publishedAt.localeCompare(a.publishedAt),
    );
    return list;
  }, [query.data]);

  return (
    <QueryState query={query}>
      {() =>
        sorted.length === 0 ? (
          <Empty
            pictogram="message"
            title="No announcements"
            description="News from your academy will show up here."
          />
        ) : (
          <Screen onRefresh={() => query.refetch()}>
            {sorted.some((a) => a.pinned) ? (
              <Section title="Pinned">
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
              <Section title="Latest">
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
