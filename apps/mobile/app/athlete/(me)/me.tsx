import { useAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";

import { Avatar } from "@/components/ui/avatar";
import { MeScreen } from "@/components/shared/me-screen";
import { Rise } from "@/components/ui/rise";
import { ToneGlow } from "@/components/ui/tone-glow";
import { useSignedIn } from "@/lib/session";
import { primarySportKey } from "@/lib/sport-theme";

/**
 * Athlete Me: the shared account screen under a quiet tone pool in the athlete's programme, with
 * the athlete's own character on the programme-ringed tile. What an athlete may see (payments for
 * an adult paying for themself, the Assistant) is decided by the server's flags on the routes and
 * cards that offer them; this screen adds no entry of its own.
 */
export default function AthleteMe() {
  const { me } = useSignedIn();
  return me.athleteId ? <AthleteMeBody athleteId={me.athleteId} /> : <MeScreen />;
}

function AthleteMeBody({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useAthlete(athleteId);
  const a = q.data;
  const programme = a ? primarySportKey(a.enrollments) : null;
  return (
    <MeScreen
      lead={<ToneGlow programme={programme} testID="athlete.me.glow" />}
      face={
        a ? (
          <Rise index={0}>
            <Avatar
              role="athlete"
              firstName={a.athlete.firstName}
              lastName={a.athlete.lastName}
              photoUrl={a.athlete.photoUrl}
              seed={a.athlete.id}
              avatar={a.athlete.avatar}
              sportKey={programme}
              programme={programme}
              size="xl"
            />
          </Rise>
        ) : undefined
      }
    />
  );
}
