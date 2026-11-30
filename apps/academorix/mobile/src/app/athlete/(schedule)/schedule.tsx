import { ScheduleView } from "@/src/components/family/schedule-view";
import { useSignedIn } from "@/src/components/session/session";

/** A2 — the athlete's own agenda with self-RSVP. */
export default function AthleteSchedule() {
  const { me } = useSignedIn();
  return <ScheduleView view="athlete" selfAthleteId={me.athleteId} />;
}
