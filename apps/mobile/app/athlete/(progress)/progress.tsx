import { useAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";

import { AiCard } from "@/components/ai/ai-card";
import { AthleteProgress } from "@/components/shared/athlete-progress";
import { useReadableContentStyle } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";

/** A3 — the athlete's progress: one sport-driven card per enrollment, attendance, recent record. */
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
    <QueryState query={q}>
      {(a) => (
        <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
          <AthleteProgress detail={a} />
          {/* Academorix AI: each card opens the assistant, which drafts from this record. */}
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
        </Screen>
      )}
    </QueryState>
  );
}
