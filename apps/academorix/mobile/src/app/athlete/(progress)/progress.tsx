import { useAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";

import { AiCard } from "@/src/components/ai/ai-card";
import { AthleteProgress } from "@/src/components/shared/athlete-progress";
import { useReadableContentStyle } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Face } from "@/src/components/ui/staff-avatar";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { primarySportKey, sportTheme } from "@/src/functions/sport-theme.function";

/**
 * A3: the athlete's progress. A poster in their programme's tone with their own face opens the
 * tab; then one sport-driven card per enrollment, skills and gradings, Footbar, fixtures, the
 * trophy shelf on the card, attendance and the recent record. Blocks arrive in order.
 */
export default function AthleteProgressTab() {
  const { t } = useI18n();
  const { me } = useSignedIn();
  if (!me.athleteId)
    return (
      <Empty
        pictogram="athlete"
        title={t("mobile.athlete.noProfile.title")}
        description={t("mobile.athlete.noProfile.description")}
      />
    );
  return <ProgressBody athleteId={me.athleteId} />;
}

function ProgressBody({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { t } = useI18n();
  const q = useAthlete(athleteId);
  // Tablets: a centred ~520 column so the player card stays card-sized.
  const readable = useReadableContentStyle();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.progress")}>
      {(a) => {
        const sportKey = primarySportKey(a.enrollments);
        return (
          <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
            <HeroPoster
              index={0}
              testID="athlete.progress.poster"
              programme={sportKey}
              eyebrow={sportTheme(t, sportKey).name}
              title={t("mobile.athlete.progress.posterTitle")}
              cutout={
                <Face
                  kind="athlete"
                  size="lg"
                  firstName={a.athlete.firstName}
                  lastName={a.athlete.lastName}
                  photoUrl={a.athlete.photoUrl}
                  seed={a.athlete.id}
                  avatar={a.athlete.avatar}
                  sportKey={sportKey}
                />
              }
            />
            <AthleteProgress detail={a} firstIndex={1} />
            {/* Academorix AI: each card opens the assistant, which drafts from this record. The
                server's flag decides who is offered it (`AiCard` shows nothing or the one line). */}
            <Rise index={8} className="gap-3">
              <AiCard
                topic="athlete.progress"
                title={t("mobile.athlete.progress.title")}
                description={t("mobile.athlete.progress.description")}
                record={{ kind: "athlete", id: athleteId, label: a.athlete.firstName }}
              />
              <AiCard
                topic="athlete.drill"
                title={t("mobile.athlete.progress.drillTitle")}
                description={t("mobile.athlete.progress.drillDescription")}
                record={{ kind: "athlete", id: athleteId, label: a.athlete.firstName }}
              />
            </Rise>
          </Screen>
        );
      }}
    </QueryState>
  );
}
