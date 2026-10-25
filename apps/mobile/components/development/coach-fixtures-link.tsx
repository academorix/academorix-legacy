import { useFixtures } from "@academorix/api/react";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";

/** Competition: not offered (nor fetched) where its module is off in this environment. */
export function CoachFixturesLink() {
  return useRouteOn("/competition") ? <CoachFixturesLinkBody /> : null;
}

/** Coach Today: a link into fixtures & results, flagging started fixtures still to score. */
function CoachFixturesLinkBody() {
  const { t } = useI18n();
  const q = useFixtures({ when: "upcoming" });
  const fixtures = q.data ?? [];
  if (fixtures.length === 0) return null;
  const due = fixtures.filter(
    (f) => f.canEnterResult && Date.parse(f.startsAt) < Date.now(),
  ).length;
  // "upcoming" also carries started fixtures still to score (the due count); next is the first ahead.
  const next = fixtures.find((f) => Date.parse(f.startsAt) >= Date.now());
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={
        due
          ? t("mobile.development.fixturesLink.a11yDue", { count: due })
          : t("mobile.development.fixtures.a11y")
      }
      onPress={() => router.push("/competition")}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
    >
      <Pictogram name="report" size={24} color="muted" />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.development.fixtures.title")}
        </Text>
        {next ? (
          <Text className="font-body text-sm text-muted" numberOfLines={1}>
            {t("mobile.development.fixturesLink.next", {
              match: next.away
                ? t("mobile.development.fixtures.versus", {
                    home: next.home.name,
                    away: next.away.name,
                  })
                : next.competitionName,
            })}
          </Text>
        ) : null}
        {due ? (
          <Pill
            label={t("mobile.development.fixturesLink.toEnter", { count: due })}
            tone="warning"
          />
        ) : null}
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
