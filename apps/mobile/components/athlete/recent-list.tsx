import type { AthleteDetail } from "@academorix/api";
import { sport } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { ATTENDANCE } from "@/components/status";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { dayLabel } from "@/lib/format";

/** Recent completed events with the athlete's own attendance mark (and result, if any). */
export function RecentList({ items }: { items: AthleteDetail["recent"] }) {
  return (
    <Card className="p-0">
      {items.map((r, i) => {
        const { event, team } = r;
        const t = sport(event.sportKey).terminology;
        const kind = event.kind === "match" ? t.event : t.training;
        const mark = r.attendance ? ATTENDANCE[r.attendance] : null;
        return (
          <Fragment key={event.id}>
            {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
            <PressableFeedback
              accessibilityRole="button"
              accessibilityLabel={`${kind}, ${event.title}, ${dayLabel(event.startsAt)}, ${mark ? mark.label : "not recorded"}`}
              onPress={() => router.push({ pathname: "/events/[id]", params: { id: event.id } })}
              className="flex-row items-center gap-3 px-4 py-3"
            >
              <View className="flex-1 gap-0.5">
                <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
                  {event.title}
                </Text>
                <Text numberOfLines={1} className="font-body text-xs text-muted">
                  {kind} · {team.name} · {dayLabel(event.startsAt)}
                  {event.result ? ` · ${event.result.ours}–${event.result.theirs}` : ""}
                </Text>
              </View>
              {mark ? <Pill label={mark.label} tone={mark.tone} /> : <Pill label="Not recorded" />}
            </PressableFeedback>
          </Fragment>
        );
      })}
    </Card>
  );
}
