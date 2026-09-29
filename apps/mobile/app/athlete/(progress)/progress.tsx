import { useAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";

import { AiCard } from "@/components/ai/ai-card";
import { AthleteProgress } from "@/components/shared/athlete-progress";
import { useReadableContentStyle } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useSignedIn } from "@/lib/session";

/** A3 — the athlete's progress: one sport-driven card per enrollment, attendance, recent record. */
export default function AthleteProgressTab() {
  const { me } = useSignedIn();
  if (!me.athleteId)
    return (
      <Empty
        pictogram="athlete"
        title="No athlete profile linked"
        description="Ask the academy to link your athlete profile to this account."
      />
    );
  return <ProgressBody athleteId={me.athleteId} />;
}

function ProgressBody({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useAthlete(athleteId);
  // Tablets: a centred ~520 column so the player card stays card-sized.
  const readable = useReadableContentStyle();
  return (
    <QueryState query={q}>
      {(a) => (
        <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
          <AthleteProgress detail={a} />
          {/* Academorix AI (coming soon): each card opens the assistant; no answers yet. */}
          <AiCard
            topic="athlete.progress"
            title="Your progress"
            description="Will explain how your ratings and attendance are moving, in plain words."
          />
          <AiCard
            topic="athlete.drill"
            title="Suggested drill of the week"
            description="Will suggest one drill for the area your coach wants you to work on."
          />
        </Screen>
      )}
    </QueryState>
  );
}
