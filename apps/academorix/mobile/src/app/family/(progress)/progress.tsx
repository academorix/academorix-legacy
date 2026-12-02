import type { AthleteDetail, ChildSummary } from "@academorix/api";
import { useAthlete, useFamily, useFlag } from "@academorix/api/react";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { eligibilityPills } from "@/src/components/athlete-profile/labels";
import { ProgrammeTag } from "@/src/components/brand/programme-tag";
import { AthleteProgress } from "@/src/components/shared/athlete-progress";
import { useIsWide, useReadableContentStyle } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { ListSkeleton, QueryState, Screen } from "@/src/components/ui/screen";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";
import { primarySportKey, sportTheme } from "@/src/functions/sport-theme.function";

/**
 * Family Progress: each child's progress cards, attendance and recent record. One child opens with
 * a poster in their programme's tone; several children share a tone pool at the top and each
 * child's section starts with a stripe row (face, name, sport). Blocks arrive in order.
 */
export default function FamilyProgress() {
  const { t } = useI18n();
  const q = useFamily();
  // Tablets: one child → a centred ~520 column so the player card stays card-sized;
  // several children → their progress side by side, two per row. Phones: unchanged.
  const wide = useIsWide();
  const readable = useReadableContentStyle();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.progress")}>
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
            <ToneGlow
              testID="family.progress.glow"
              programme={primarySportKey(d.children[0]?.enrollments ?? [])}
            />
            {wide && d.children.length > 1 ? (
              <View className="flex-row flex-wrap gap-6">
                {d.children.map((c, i) => (
                  <View key={c.athlete.id} style={{ flexBasis: "40%", flexGrow: 1, maxWidth: 520 }}>
                    <ChildProgress child={c} single={false} order={i} />
                  </View>
                ))}
              </View>
            ) : (
              d.children.map((c, i) => (
                <ChildProgress
                  key={c.athlete.id}
                  child={c}
                  single={d.children.length === 1}
                  order={i}
                />
              ))
            )}
          </Screen>
        )
      }
    </QueryState>
  );
}

function ChildProgress({
  child,
  single,
  order,
}: {
  child: ChildSummary;
  single: boolean;
  order: number;
}) {
  const { t } = useI18n();
  const q = useAthlete(child.athlete.id);
  // Chosen per child: each child's section takes their own sport's tone and words.
  const sportKey = primarySportKey(child.enrollments);
  const theme = sportTheme(t, sportKey);
  return (
    <View className="gap-4">
      {single ? (
        <HeroPoster
          index={0}
          testID={`family.progress.poster.${child.athlete.id}`}
          programme={sportKey}
          eyebrow={theme.name}
          title={t("mobile.family.progress.posterTitle", { name: child.athlete.firstName })}
        />
      ) : (
        <Rise index={order}>
          <StripeRow
            testID={`family.progress.child.${child.athlete.id}`}
            programme={sportKey ? programmeOf(sportKey) : undefined}
            title={child.athlete.firstName}
            subtitle={theme.name}
            leading={
              <Face
                kind="athlete"
                firstName={child.athlete.firstName}
                lastName={child.athlete.lastName}
                photoUrl={child.athlete.photoUrl}
                seed={child.athlete.id}
                avatar={child.athlete.avatar}
                sportKey={sportKey}
                size="base"
              />
            }
            trailing={sportKey ? <ProgrammeTag sportKey={sportKey} /> : undefined}
          />
        </Rise>
      )}
      <QueryState
        query={q}
        skeleton={<ListSkeleton rows={2} />}
        title={t("mobile.queryState.title.progress")}
      >
        {(a) => (
          <View className="gap-4">
            <AthleteProgress detail={a} showRecent={single} firstIndex={single ? 1 : order + 1} />
            <ProfileLink detail={a} programme={sportKey} />
            <SeasonReelLink
              athleteId={a.athlete.id}
              name={a.athlete.firstName}
              programme={sportKey}
            />
          </View>
        )}
      </QueryState>
    </View>
  );
}

/** Into the child profile: documents, consents, guardians, eligibility and career timeline. */
function ProfileLink({ detail, programme }: { detail: AthleteDetail; programme: string | null }) {
  const { t } = useI18n();
  const alerts = detail.documentAlerts.expired + detail.documentAlerts.expiring;
  const pills = detail.eligibility.status ? eligibilityPills(detail.eligibility.status) : [];
  // The family only needs a nudge when something is off; a clean "Eligible" stays quiet.
  const shown = pills.filter((p) => p.tone !== "success");
  return (
    <StripeRow
      testID={`family.progress.profile.${detail.athlete.id}`}
      programme={programme ? programmeOf(programme) : undefined}
      title={t("mobile.family.progress.profileTitle")}
      subtitle={t("mobile.family.progress.profileSub")}
      accessibilityLabel={[
        t("mobile.family.progress.profileA11y", { name: detail.athlete.firstName }),
        ...shown.map((p) => t(p.labelKey)),
        alerts ? t("mobile.family.progress.documentAlerts", { count: alerts }) : null,
      ]
        .filter(Boolean)
        .join(". ")}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: detail.athlete.id } })}
      trailing={
        <View className="flex-row items-center gap-2">
          {shown.map((p) => (
            <Pill key={p.labelKey} label={t(p.labelKey)} tone={p.tone} />
          ))}
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}

/** Into the child's season in review reel (L-C1; behind `video.seasonReel`, hidden while off). */
function SeasonReelLink({
  athleteId,
  name,
  programme,
}: {
  athleteId: AthleteDetail["athlete"]["id"];
  name: string;
  programme: string | null;
}) {
  const { t } = useI18n();
  const on = useFlag("video.seasonReel") === true;
  if (!on) return null;
  return (
    <StripeRow
      testID={`family.progress.seasonReel.${athleteId}`}
      programme={programme ? programmeOf(programme) : undefined}
      title={t("mobile.seasonReel.linkTitle")}
      subtitle={t("mobile.seasonReel.linkSub", { name })}
      accessibilityLabel={t("mobile.seasonReel.linkA11y", { name })}
      onPress={() => router.push({ pathname: "/season-reel/[athleteId]", params: { athleteId } })}
      trailing={<Icon as={ChevronRight} mirror size={18} color="muted" />}
    />
  );
}
