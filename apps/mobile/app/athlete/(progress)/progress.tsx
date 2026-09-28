import { useAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";

import { AthleteProgress } from "@/components/shared/athlete-progress";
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
  return (
    <QueryState query={q}>
      {(a) => (
        <Screen onRefresh={q.refetch}>
          <AthleteProgress detail={a} />
        </Screen>
      )}
    </QueryState>
  );
}
