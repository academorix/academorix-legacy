import type { AthleteDetail, ChildSummary } from "@academorix/api";
import { useAthlete, useFamily } from "@academorix/api/react";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { eligibilityPills } from "@/components/athlete-profile/labels";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";

import { AthleteProgress } from "@/components/shared/athlete-progress";
import { Avatar } from "@/components/ui/avatar";
import { useIsWide, useReadableContentStyle } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { ListSkeleton, QueryState, Screen } from "@/components/ui/screen";
import { Heading } from "@/components/ui/typography";
import { Pictogram } from "@/components/brand/pictogram";
import { SportSurface } from "@/components/brand/sport-surface";
import { primarySportKey, sportTheme } from "@/lib/sport-theme";
import { useI18n } from "@/lib/i18n";

/** Family Progress — each child's progress cards, attendance and recent record. */
export default function FamilyProgress() {
  const { t } = useI18n();
  const q = useFamily();
  // Tablets: one child → a centred ~520 column so the player card stays card-sized;
  // several children → their progress side by side, two per row. Phones: unchanged.
  const wide = useIsWide();
  const readable = useReadableContentStyle();
  return (
    <QueryState query={q}>
      {(d) =>
        d.children.length === 0 ? (
          <Empty
            illustration="team-pennant"
            title={t("mobile.family.noChildren.title")}
            description={t("mobile.family.noChildren.description")}
          />
        ) : (
          <Screen
            onRefresh={q.refetch}
            contentClassName="gap-10"
            contentContainerStyle={d.children.length === 1 ? readable : undefined}
          >
            {wide && d.children.length > 1 ? (
              <View className="flex-row flex-wrap gap-6">
                {d.children.map((c) => (
                  <View key={c.athlete.id} style={{ flexBasis: "40%", flexGrow: 1, maxWidth: 520 }}>
                    <ChildProgress child={c} single={false} />
                  </View>
                ))}
              </View>
            ) : (
              d.children.map((c) => (
                <ChildProgress key={c.athlete.id} child={c} single={d.children.length === 1} />
              ))
            )}
          </Screen>
        )
      }
    </QueryState>
  );
}

function ChildProgress({ child, single }: { child: ChildSummary; single: boolean }) {
  const { t } = useI18n();
  const q = useAthlete(child.athlete.id);
  // Chosen per child: each child's section takes their own sport's pattern and pictogram.
  const theme = sportTheme(t, primarySportKey(child.enrollments));
  return (
    <View className="gap-4">
      {single ? null : (
        <View className="flex-row items-center gap-3 overflow-hidden rounded-md px-3 py-3">
          <SportSurface pattern={theme.pattern} opacity={0.7} />
          <Avatar
            role="athlete"
            firstName={child.athlete.firstName}
            lastName={child.athlete.lastName}
            photoUrl={child.athlete.photoUrl}
            seed={child.athlete.id}
          />
          <Heading className="flex-1 text-xl">{child.athlete.firstName}</Heading>
          <Pictogram name={theme.pictogram} size={24} color="muted" label={theme.name} />
        </View>
      )}
      <QueryState query={q} skeleton={<ListSkeleton rows={2} />}>
        {(a) => (
          <View className="gap-4">
            <AthleteProgress detail={a} showRecent={single} />
            <ProfileLink detail={a} />
          </View>
        )}
      </QueryState>
    </View>
  );
}

/** Into the child profile: documents, consents, guardians, eligibility and career timeline. */
function ProfileLink({ detail }: { detail: AthleteDetail }) {
  const { t } = useI18n();
  const alerts = detail.documentAlerts.expired + detail.documentAlerts.expiring;
  const pills = detail.eligibility.status ? eligibilityPills(detail.eligibility.status) : [];
  // The family only needs a nudge when something is off; a clean "Eligible" stays quiet.
  const shown = pills.filter((p) => p.tone !== "success");
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={[
        t("mobile.family.progress.profileA11y", { name: detail.athlete.firstName }),
        ...shown.map((p) => t(p.labelKey)),
        alerts ? t("mobile.family.progress.documentAlerts", { count: alerts }) : null,
      ]
        .filter(Boolean)
        .join(". ")}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: detail.athlete.id } })}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
    >
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.family.progress.profileTitle")}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.family.progress.profileSub")}
        </Text>
        {/* MOB-006: chips wrap under the text so the title keeps the full row width. */}
        {shown.length ? (
          <View className="flex-row flex-wrap gap-2 pt-1">
            {shown.map((p) => (
              <Pill key={p.labelKey} label={t(p.labelKey)} tone={p.tone} />
            ))}
          </View>
        ) : null}
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
