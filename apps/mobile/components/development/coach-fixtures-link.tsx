import { useFixtures } from "@academorix/api/react";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { useRouteOn } from "@/lib/modules";

/** Competition: not offered (nor fetched) where its module is off in this environment. */
export function CoachFixturesLink() {
  return useRouteOn("/competition") ? <CoachFixturesLinkBody /> : null;
}

/** Coach Today: a link into fixtures & results, flagging started fixtures still to score. */
function CoachFixturesLinkBody() {
  const q = useFixtures({ when: "upcoming" });
  const fixtures = q.data ?? [];
  if (fixtures.length === 0) return null;
  const due = fixtures.filter(
    (f) => f.canEnterResult && Date.parse(f.startsAt) < Date.now(),
  ).length;
  const next = fixtures[0]!;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`Fixtures and results${due ? `, ${due} result${due === 1 ? "" : "s"} to enter` : ""}`}
      onPress={() => router.push("/competition")}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
    >
      <Pictogram name="report" size={24} color="muted" />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">Fixtures & results</Text>
        <Text className="font-body text-sm text-muted" numberOfLines={1}>
          Next: {next.away ? `${next.home.name} v ${next.away.name}` : next.competitionName}
        </Text>
        {due ? (
          <Pill label={`${due} result${due === 1 ? "" : "s"} to enter`} tone="warning" />
        ) : null}
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
