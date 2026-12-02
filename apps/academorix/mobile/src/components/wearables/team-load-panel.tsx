import { useTeamLoad } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { TriangleAlert } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Section } from "@/src/components/ui/section";
import { DataNum } from "@/src/components/ui/typography";
import { Sparkline } from "@/src/components/viz/sparkline";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

import { formatDistance } from "./units";
import { useRouteOn } from "@/src/functions/modules.function";

const WEEKS = 6;

/** Wearables: not offered (nor fetched) where its module is off in this environment. */
export function TeamLoadPanel(props: { teamId: Id<"team"> }) {
  return useRouteOn("/footbar") ? <TeamLoadPanelBody {...props} /> : null;
}

/**
 * Coach-only weekly Footbar load for a team: per player, total distance over the last six
 * weeks and a weekly-distance trend (scaled to the squad's busiest week). Hidden when no one
 * on the roster has linked Footbar. Tapping a player opens their sessions.
 */
function TeamLoadPanelBody({ teamId }: { teamId: Id<"team"> }) {
  const { t } = useI18n();
  const q = useTeamLoad(teamId, WEEKS);
  const d = q.data;
  if (!d || (d.connectedCount === 0 && d.rows.every((r) => r.sessions === 0))) return null;
  const peak = Math.max(1, ...d.rows.flatMap((r) => r.weekly.map((w) => w.distanceM)));
  const rows = [...d.rows]
    .filter((r) => r.connection !== null || r.sessions > 0)
    .sort((a, b) => b.distanceM - a.distanceM);
  return (
    <Section title={t("mobile.wearables.teamLoad.title", { weeks: WEEKS })}>
      <View className="overflow-hidden rounded-md border border-border bg-surface">
        {rows.map((r, i) => {
          const weekly = r.weekly.map((w) => formatDistance(w.distanceM)).join(", ");
          return (
            <PressableFeedback
              key={r.athleteId}
              accessibilityRole="button"
              accessibilityLabel={t("mobile.wearables.teamLoad.rowA11y", {
                name: r.athleteName,
                distance: formatDistance(r.distanceM),
                weeks: WEEKS,
                sessions: r.sessions,
                reconnect: r.connection === "needs_reconnect" ? "yes" : "no",
              })}
              onPress={() =>
                router.push({
                  pathname: "/footbar/sessions/[athleteId]",
                  params: { athleteId: r.athleteId },
                })
              }
              className={`flex-row items-center gap-3 px-4 py-3 ${i === 0 ? "" : "border-t border-border"}`}
            >
              <View className="w-28 gap-0.5">
                <Text numberOfLines={1} className="font-body-semibold text-sm text-foreground">
                  {memberText(r.athleteName)}
                </Text>
                {r.connection === "needs_reconnect" ? (
                  <View className="flex-row items-center gap-1">
                    <Icon
                      as={TriangleAlert}
                      size={12}
                      color="warning-soft-foreground"
                      strokeWidth={2.25}
                    />
                    <Text className="font-body-semibold text-xs text-warning-soft-foreground">
                      {t("mobile.wearables.reconnectNeeded")}
                    </Text>
                  </View>
                ) : (
                  <Text className="font-body text-xs text-muted">
                    {t("mobile.wearables.teamLoad.sessions", { count: r.sessions })}
                  </Text>
                )}
              </View>
              <View className="flex-1">
                <Sparkline
                  values={r.weekly.map((w) => (w.distanceM / peak) * 100)}
                  height={28}
                  accessibilityLabel={t("mobile.wearables.teamLoad.weeklyA11y", { values: weekly })}
                />
              </View>
              <DataNum className="w-16 text-end text-sm">{formatDistance(r.distanceM)}</DataNum>
            </PressableFeedback>
          );
        })}
      </View>
      <Text className="px-1 font-body text-xs text-muted">
        {t("mobile.wearables.teamLoad.connectedCount", {
          connected: d.connectedCount,
          total: d.rosterCount,
        })}
      </Text>
    </Section>
  );
}
