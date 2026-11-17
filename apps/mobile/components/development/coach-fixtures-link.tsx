import { useFixtures } from "@academorix/api/react";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { StripeRow } from "@/components/ui/stripe-row";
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
  const next = fixtures[0]!;
  const match = next.away
    ? t("mobile.development.fixtures.versus", { home: next.home.name, away: next.away.name })
    : next.competitionName;
  return (
    <StripeRow
      testID="fixtures.link"
      stripe={false}
      title={t("mobile.development.fixtures.title")}
      subtitle={t("mobile.development.fixturesLink.next", { match })}
      accessibilityLabel={
        due
          ? t("mobile.development.fixturesLink.a11yDue", { count: due })
          : t("mobile.development.fixtures.a11y")
      }
      onPress={() => router.push("/competition")}
      leading={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="size-11 items-center justify-center rounded-md bg-surface-secondary"
        >
          <Pictogram name="report" size={24} color="muted" />
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-2">
          {due ? (
            <Pill
              label={t("mobile.development.fixturesLink.toEnter", { count: due })}
              tone="warning"
            />
          ) : null}
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}
