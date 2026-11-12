import { useAthlete } from "@academorix/api/react";
import { isId, type Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { AssessEditor } from "@/components/coach/assess-sheet";
import { QueryState } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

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
  const q = useAthlete(athleteId);
  return (
    <QueryState query={q}>
      {(d) => {
        const en = d.enrollments.find((e) => e.id === enrollmentId);
        if (!en) return <BadLink />;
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
    <View className="flex-1 items-center justify-center gap-4 bg-background px-6">
      <Text className="text-center font-body text-base text-muted">
        {t("console.state.loadFailedBody")}
      </Text>
      <Button
        testID="coach.assess.badLink.close"
        variant="secondary"
        onPress={() => router.back()}
        accessibilityLabel={t("mobile.ui.close")}
      >
        <Button.Label className="font-body-semibold">{t("mobile.ui.close")}</Button.Label>
      </Button>
    </View>
  );
}
