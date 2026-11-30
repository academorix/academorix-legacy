import type { GoalView } from "@academorix/api";
import { useAthlete } from "@academorix/api/react";
import { cardShareDecision, publicShareName, shareSportName } from "@academorix/domain";
import { isolate } from "@academorix/i18n";
import { Target } from "lucide-react-native";

import { SharePicture } from "@/src/components/share/share-picture";
import { ShareSheet } from "@/src/components/share/share-sheet";
import { useShareLocale } from "@/src/components/share/use-share-sheet";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { shareGate, shortPublicName } from "@/src/functions/share.function";

/**
 * Share an achieved goal. The consent rule is the player card's (`cardShareDecision`) from the
 * server's `consents.photo` and age; a minor's own goal is shared by a guardian. The picture
 * carries the public name, the goal and the date — never the team, group or academy.
 */
export function GoalShare({ goal }: { goal: GoalView }) {
  if (goal.status !== "achieved" || !goal.achievedAt) return null;
  return <AchievedGoalShare goal={goal} achievedAt={goal.achievedAt} />;
}

function AchievedGoalShare({ goal, achievedAt }: { goal: GoalView; achievedAt: string }) {
  const athlete = useAthlete(goal.athleteId);
  const { t, format } = useI18n();
  const { me } = useSignedIn();
  const locale = useShareLocale();
  if (!athlete.data) return null;

  const d = athlete.data;
  const decision = cardShareDecision({ age: d.age, guardianConsent: d.consents.photo.granted });
  const self = me.athleteId === goal.athleteId;
  const gate = shareGate({ decision, viewerIsSubject: self });
  const short = shortPublicName({ minor: decision.minor, viewerIsSubject: self });
  const name = publicShareName(d.athlete.firstName, d.athlete.lastName, short);
  const sportName = shareSportName(goal.sport, locale);

  return (
    <ShareSheet
      subject={{ kind: "goal", goalId: goal.id }}
      gate={gate}
      label={t("mobile.share.button.goal")}
      publicName={name}
      text={t("mobile.share.text.goal", { name: isolate(name), goal: isolate(goal.title) })}
      title={t("mobile.share.headline.goal")}
      picture={
        <SharePicture
          icon={Target}
          eyebrow={sportName}
          headline={t("mobile.share.headline.goal")}
          detail={goal.targetSummary ? `${goal.title} · ${goal.targetSummary}` : goal.title}
          name={name}
          date={format.date(achievedAt, "medium")}
        />
      }
    />
  );
}
