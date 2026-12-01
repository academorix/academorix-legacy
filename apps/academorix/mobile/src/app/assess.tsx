import { useAthlete } from "@academorix/api/react";
import { isId, type Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";

import { AssessEditor } from "@/src/components/coach/assess-sheet";
import { QueryState } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import { MessageScreen } from "@/src/components/ui/message-screen";

/**
 * Native formSheet route for a coach's assessment of one enrolment, opened from the pushed
 * athlete profile (`/players/[id]`). The athlete (and so the enrolment) comes from the query
 * cache the profile already filled; the server re-checks that the caller coaches the athlete
 * on every write.
 *
 * Route params: athleteId, enrollmentId (public ids).
 */
export default function AssessRoute() {
  const { athleteId, enrollmentId } = useLocalSearchParams<{
    athleteId: string;
    enrollmentId: string;
  }>();
  const aid = isId("athlete", athleteId) ? (athleteId as Id<"athlete">) : null;
  if (!aid || !enrollmentId) return <BadLink />;
  return <Assess athleteId={aid} enrollmentId={enrollmentId} />;
}

function Assess({ athleteId, enrollmentId }: { athleteId: Id<"athlete">; enrollmentId: string }) {
  const { t } = useI18n();
  const q = useAthlete(athleteId);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.player")}>
      {(d) => {
        const en = d.enrollments.find((e) => e.id === enrollmentId);
        // The server's answer (`canEditAttributes`) decides who may assess, as on the profile; a
        // link opened by someone it says no to ends here (the save is re-checked by the server).
        if (!en || !d.canEditAttributes) return <BadLink />;
        return (
          <AssessEditor
            onClose={() => router.back()}
            enrollment={en}
            athleteName={`${d.athlete.firstName} ${d.athlete.lastName}`}
            teamName={en.team.name}
          />
        );
      }}
    </QueryState>
  );
}

function BadLink() {
  const { t } = useI18n();
  return (
    <MessageScreen
      shell="note"
      illustration="error"
      title={t("console.state.loadFailedBody")}
      action={{
        label: t("mobile.ui.close"),
        testID: "coach.assess.badLink.close",
        onPress: () => router.back(),
      }}
    />
  );
}
