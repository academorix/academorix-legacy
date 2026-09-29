import type { AthleteDetail } from "@academorix/api";
import {
  buildPlayerCard,
  cardHistory,
  detectEvolution,
  type CardHistorySource,
} from "@academorix/domain";
import { useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";

import { rememberTier, seenTier } from "@/lib/card-tiers";
import { sportTheme } from "@/lib/sport-theme";

import { CardHistory } from "./card-history";
import { EvolvedMoment } from "./evolved-moment";
import { PlayerCard } from "./player-card";
import { ShareCardButton } from "./share-card-button";

type EnrollmentOf<D extends AthleteDetail> = D["enrollments"][number];

function seasonLabel(e: EnrollmentOf<AthleteDetail>): string {
  const named = (e as { seasonName?: string }).seasonName;
  return named ?? `${e.team.name} · ${e.startedOn.slice(0, 4)}`;
}

/**
 * One enrollment's player card (athlete and family Progress): the card built from the
 * registry, the evolved moment when the tier rose since this device last showed it, the
 * consent-gated share, and card history across the seasons the API returns for this sport.
 */
export function EnrollmentCard({
  detail,
  enrollment,
}: {
  detail: AthleteDetail;
  enrollment: EnrollmentOf<AthleteDetail>;
}) {
  const a = detail.athlete;
  const theme = sportTheme(enrollment.sportKey);
  const card = useMemo(
    () =>
      buildPlayerCard({
        sportKey: enrollment.sportKey,
        values: enrollment.attributes,
        athlete: { firstName: a.firstName, lastName: a.lastName },
        group: enrollment.team.name,
      }),
    [enrollment, a.firstName, a.lastName],
  );

  // Seen once per mount; the moment plays when the stored tier is lower than today's.
  const [before] = useState(() => seenTier(enrollment.id));
  const evolution = useMemo(() => detectEvolution({ tier: before }, card), [before, card]);
  useEffect(() => {
    // Nothing to celebrate (first sight, same tier or lower): record today's tier now.
    if (!evolution && card.tier !== before) rememberTier(enrollment.id, card.tier);
  }, [evolution, card.tier, before, enrollment.id]);

  const history = useMemo(() => {
    const bySeason = new Map<string, EnrollmentOf<AthleteDetail>>();
    for (const e of detail.enrollments)
      if (
        e.sportKey === enrollment.sportKey &&
        (!bySeason.has(e.seasonId) || e.id === enrollment.id)
      )
        bySeason.set(e.seasonId, e);
    const sources: CardHistorySource[] = [...bySeason.values()].map((e) => ({
      seasonId: e.seasonId,
      seasonName: seasonLabel(e),
      startsOn: e.startedOn,
      values: e.attributes,
      group: e.team.name,
    }));
    return cardHistory(
      enrollment.sportKey,
      { firstName: a.firstName, lastName: a.lastName },
      sources,
    );
  }, [detail.enrollments, enrollment.sportKey, a.firstName, a.lastName]);

  return (
    <View className="gap-3">
      <EvolvedMoment evolution={evolution} onDone={() => rememberTier(enrollment.id, card.tier)}>
        <PlayerCard card={card} />
      </EvolvedMoment>
      <View className="flex-row justify-end">
        <ShareCardButton
          card={card}
          athlete={{
            firstName: a.firstName,
            age: detail.age,
            photoConsent: detail.consents.photo.granted,
          }}
        />
      </View>
      {Object.keys(enrollment.attributes).length === 0 ? (
        <View className="gap-0.5 px-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {theme.empty.card.title}
          </Text>
          <Text className="font-body text-sm text-muted">{theme.empty.card.description}</Text>
        </View>
      ) : null}
      <CardHistory entries={history} />
    </View>
  );
}
