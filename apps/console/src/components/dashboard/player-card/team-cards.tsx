import type { Id } from "@academorix/domain";
import {
  usePlayerCardExtras,
  useCardPortrait,
  usePlayerCardSettings,
  useTeam,
} from "@academorix/api/react";
import type { RosterEntry } from "@academorix/api";
import { applyCardSettings, buildPlayerCard, hideCardNumbers } from "@academorix/domain";
import { Skeleton } from "@heroui/react";
import { useMemo } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { useT } from "@/components/i18n/i18n";

import { FlipCard } from "./flip-card";

/**
 * A team's cards: one flippable card per player on the team's roster, from `useTeam` (the
 * roster carries each enrollment's assessed attributes). Each tile reads the athlete's stylised
 * avatar through the card extras (the server applies photo consent), so a child is a drawn
 * character or no picture, never a photo.
 */
export function TeamCards({ teamId }: { teamId: Id<"team"> }) {
  const t = useT();
  const team = useTeam(teamId);

  if (team.isLoading)
    return (
      <div aria-busy className="flex flex-wrap gap-6">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[380px] w-[260px] rounded-surface" />
        ))}
      </div>
    );
  if (team.error || !team.data)
    return <ErrorState error={team.error} onRetry={() => void team.refetch()} />;

  const { roster, team: info } = team.data;
  if (roster.length === 0)
    return (
      <EmptyState
        pictogram="athlete"
        title={t("console.playerCard.team.emptyTitle")}
        why={t("console.playerCard.team.emptyWhy")}
      />
    );

  return (
    <section
      aria-label={t("console.playerCard.team.title", { team: info.name })}
      className="flex flex-col gap-4"
    >
      <h2 className="type-h3 font-semibold">
        {t("console.playerCard.team.title", { team: info.name })}
      </h2>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(16.5rem,1fr))] justify-items-center gap-6 p-0">
        {roster.map((entry) => (
          <li key={entry.athlete.id}>
            <TeamCardTile ageGroup={info.ageGroup} entry={entry} teamName={info.name} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function TeamCardTile({
  entry,
  teamName,
  ageGroup,
}: {
  entry: RosterEntry;
  teamName: string;
  ageGroup: string;
}) {
  const extras = usePlayerCardExtras(entry.athlete.id);
  const portrait = useCardPortrait(extras.data);
  const settings = usePlayerCardSettings();
  const avatarUrl = portrait?.kind === "avatar" ? portrait.uri : null;
  const card = useMemo(() => {
    const built = buildPlayerCard({
      sportKey: entry.enrollment.sportKey,
      values: entry.enrollment.attributes,
      athlete: { firstName: entry.athlete.firstName, lastName: entry.athlete.lastName },
      group: teamName,
      ageGroup,
    });
    // The academy's setting hides numbers on juniors' cards; until it is read, show none.
    return settings.data
      ? applyCardSettings(built, settings.data.settings, entry.age)
      : hideCardNumbers(built);
  }, [entry, teamName, ageGroup, settings.data]);
  return <FlipCard card={card} photoUrl={avatarUrl} />;
}
