import type { IncidentView } from "@academorix/api";
import { useIncidents } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { IncidentRow } from "@/src/components/safety/incident-row";
import { Empty } from "@/src/components/ui/empty";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

type Item =
  | { key: string; kind: "header"; title: string }
  | { key: string; kind: "row"; incident: IncidentView };

/**
 * Incident reports (optionally one child's), awaiting sign-off first. Special-category data: the
 * read is never cached (`gcTime: 0` in the hook). Calm: rows, no poster, no motion. The list is
 * virtualised (the academy's own queue can be long); the two groups are header items in it.
 */
export default function IncidentsScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId?: Id<"athlete"> }>();
  const q = useIncidents(athleteId || undefined);
  const items = q.data
    ? toItems(
        q.data,
        t("mobile.safety.incidents.awaitingSection"),
        t("mobile.safety.incidents.earlier"),
      )
    : undefined;
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.incidents.title") }} />
      <ListScreen
        testID="incidents.list"
        data={items}
        keyExtractor={(i) => i.key}
        renderItem={(i) =>
          i.kind === "header" ? (
            <View className="px-1 pt-3">
              <Eyebrow accessibilityRole="header">{i.title}</Eyebrow>
            </View>
          ) : (
            <IncidentRow incident={i.incident} />
          )
        }
        onRefresh={() => q.refetch()}
        pending={
          <QueryState query={q} title={t("mobile.queryState.title.incidents")}>
            {() => null}
          </QueryState>
        }
        empty={
          <Empty
            calm
            illustration="welcome-safety"
            testID="incidents.empty"
            title={t("mobile.safety.incidents.emptyTitle")}
            description={t("mobile.safety.incidents.emptyBody")}
          />
        }
      />
    </>
  );
}

function toItems(
  list: readonly IncidentView[],
  awaitingTitle: string,
  earlierTitle: string,
): Item[] {
  const awaiting = list.filter((i) => i.status === "awaiting_sign_off");
  const rest = list.filter((i) => i.status !== "awaiting_sign_off");
  const rows = (xs: readonly IncidentView[]): Item[] =>
    xs.map((incident) => ({ key: incident.id, kind: "row", incident }));
  return [
    ...(awaiting.length
      ? [{ key: "h-awaiting", kind: "header" as const, title: awaitingTitle }, ...rows(awaiting)]
      : []),
    ...(rest.length
      ? [{ key: "h-earlier", kind: "header" as const, title: earlierTitle }, ...rows(rest)]
      : []),
  ];
}
