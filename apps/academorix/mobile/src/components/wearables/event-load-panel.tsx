import type { EventLoad } from "@academorix/api";
import { useEventLoad } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, TriangleAlert } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Section } from "@/src/components/ui/section";
import { DataNum } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

import { useRouteOn } from "@/src/functions/modules.function";

import { formatDistance, formatSpeed, formatSpeedValue } from "./units";

type Row = EventLoad["rows"][number];

/** Wearables: not offered (nor fetched) where its module is off in this environment. */
export function EventLoadPanel(props: { eventId: Id<"event"> }) {
  return useRouteOn("/footbar") ? <EventLoadPanelBody {...props} /> : null;
}

/**
 * Coach view of a finished session / match: every rostered player's Footbar data for it.
 * Renders nothing while loading, on error, or when no one on the roster has ever linked
 * Footbar (a team whose sport Footbar doesn't cover never shows an empty panel).
 */
function EventLoadPanelBody({ eventId }: { eventId: Id<"event"> }) {
  const t = useT();
  const q = useEventLoad(eventId);
  const d = q.data;
  if (!d || !d.rows.some((r) => r.connection !== null || r.session !== null)) return null;
  const tracked = d.rows.filter((r) => r.session).length;
  return (
    <Section title={t("mobile.wearables.eventLoad.title", { tracked, total: d.rows.length })}>
      <View className="overflow-hidden rounded-md border border-border bg-surface">
        {d.rows.map((r, i) => (
          <LoadRow key={r.athleteId} r={r} first={i === 0} />
        ))}
      </View>
    </Section>
  );
}

function LoadRow({ r, first }: { r: Row; first: boolean }) {
  const t = useT();
  const border = first ? "" : "border-t border-border";
  const s = r.session;
  const status =
    r.connection === "needs_reconnect" ? (
      <View className="flex-row items-center gap-1">
        <Icon as={TriangleAlert} size={12} color="warning-soft-foreground" strokeWidth={2.25} />
        <Text className="font-body-semibold text-xs text-warning-soft-foreground">
          {t("mobile.wearables.eventLoad.reconnect")}
        </Text>
      </View>
    ) : r.connection === null || r.connection === "revoked" ? (
      <Text className="font-body text-xs text-muted">
        {t("mobile.wearables.eventLoad.noTracker")}
      </Text>
    ) : !s ? (
      <Text className="font-body text-xs text-muted">
        {t("mobile.wearables.eventLoad.noSession")}
      </Text>
    ) : null;

  const body = (
    <>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="font-body-semibold text-sm text-foreground">
          {memberText(r.athleteName)}
        </Text>
        {status}
      </View>
      {s ? (
        <>
          <Cell
            label={t("mobile.wearables.eventLoad.distance")}
            value={formatDistance(s.distanceM)}
          />
          <Cell label={t("mobile.wearables.eventLoad.sprints")} value={String(s.sprintCount)} />
          <Cell
            label={t("mobile.wearables.eventLoad.topSpeed")}
            value={formatSpeedValue(s.maxSprintSpeedMps)}
          />
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </>
      ) : null}
    </>
  );

  if (!s)
    return (
      <View
        accessible
        accessibilityLabel={`${r.athleteName}: ${
          r.connection === "needs_reconnect"
            ? t("mobile.wearables.eventLoad.reconnect")
            : r.connection === null || r.connection === "revoked"
              ? t("mobile.wearables.eventLoad.noTracker")
              : t("mobile.wearables.eventLoad.noSession")
        }`}
        className={`flex-row items-center gap-3 px-4 py-3 ${border}`}
      >
        {body}
      </View>
    );
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.wearables.eventLoad.rowA11y", {
        name: r.athleteName,
        distance: formatDistance(s.distanceM),
        sprints: s.sprintCount,
        speed: formatSpeed(s.maxSprintSpeedMps),
        reconnect: r.connection === "needs_reconnect" ? "yes" : "no",
      })}
      onPress={() => router.push({ pathname: "/footbar/session/[id]", params: { id: s.id } })}
      className={`flex-row items-center gap-3 px-4 py-3 ${border}`}
    >
      {body}
    </PressableFeedback>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View className="w-16 items-end">
      <Text className="font-body text-[11px] text-muted">{label}</Text>
      <DataNum className="text-sm">{value}</DataNum>
    </View>
  );
}
