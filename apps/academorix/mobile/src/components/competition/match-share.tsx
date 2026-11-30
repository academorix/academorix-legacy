import type { FixtureView } from "@academorix/api";
import { useAthlete } from "@academorix/api/react";
import { ADULT_AGE, shareSportName, type Id } from "@academorix/domain";
import { Flag } from "lucide-react-native";

import { SharePicture } from "@/src/components/share/share-picture";
import { ShareSheet } from "@/src/components/share/share-sheet";
import { useShareLocale } from "@/src/components/share/use-share-sheet";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { shareGate } from "@/src/functions/share.function";

/**
 * Share a match result from our side: the outcome and score, the sport and the round. A team
 * share names no children (no scorers) and no team, venue or academy — a team name can carry a
 * school or a place. A minor athlete can't share publicly themself; a guardian or staff can.
 */
export function MatchShare({ f }: { f: FixtureView }) {
  const { me } = useSignedIn();
  if (f.status !== "completed" || !f.scoreLabel || !f.outcome || !f.team) return null;
  const props = { f, teamId: f.team.id, outcome: f.outcome, score: f.scoreLabel };
  // Signed in as an athlete: their age decides whether they may share themself.
  return me.athleteId ? (
    <SelfCheckedMatchShare {...props} athleteId={me.athleteId} />
  ) : (
    <Loaded {...props} selfMinor={false} />
  );
}

type Props = {
  f: FixtureView;
  teamId: Id<"team">;
  outcome: "win" | "draw" | "loss";
  score: string;
};

function SelfCheckedMatchShare({ athleteId, ...props }: Props & { athleteId: Id<"athlete"> }) {
  const self = useAthlete(athleteId);
  if (!self.data) return null;
  return <Loaded {...props} selfMinor={self.data.age < ADULT_AGE} />;
}

function Loaded({ f, teamId, outcome, score, selfMinor }: Props & { selfMinor: boolean }) {
  const { t, format } = useI18n();
  const locale = useShareLocale();
  const gate = shareGate({
    decision: { allowed: true, minor: selfMinor, image: true },
    viewerIsSubject: selfMinor,
  });
  const sportName = shareSportName(f.sportKey, locale);
  const headline = t("mobile.share.outcome", { outcome, score });

  return (
    <ShareSheet
      subject={{ kind: "match", matchId: f.id, teamId }}
      gate={gate}
      label={t("mobile.share.button.match")}
      publicName={null}
      text={t("mobile.share.text.match", { sport: sportName, result: headline })}
      title={headline}
      size="md"
      picture={
        <SharePicture
          icon={Flag}
          eyebrow={sportName}
          headline={headline}
          detail={f.roundLabel}
          name={null}
          date={format.date(f.startsAt, "medium")}
        />
      }
    />
  );
}
