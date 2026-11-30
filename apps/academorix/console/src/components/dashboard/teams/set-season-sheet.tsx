import type { AdminTeamRow } from "@academorix/api";
import { useAdminSeasons, useSetTeamsSeason } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useState } from "react";

import { ErrorState } from "@/components/platform/error-state";
import { notify } from "@/components/platform/notify";
import { SuccessState } from "@/components/platform/success-state";
import { useT } from "@/components/i18n/i18n";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EnumCombobox } from "../pickers";

/*
 * Teams → bulk "Set season" (T19): every selected team into one season, or into none, through
 * `PUT /tenancy/teams/season` (`useSetTeamsSeason`). The server leaves teams already there alone
 * and refuses a closed or archived season, so only active and upcoming seasons are offered. The
 * last step is the shared SuccessState: how many moved and how many were already there.
 */

const NONE = "none";

export function SetSeasonSheet({
  teams,
  onClose,
}: {
  teams: readonly AdminTeamRow[] | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.teams.setSeason.title")}
      isOpen={teams !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {teams ? <Body teams={teams} /> : null}
    </OverlaySheet>
  );
}

function Body({ teams }: { teams: readonly AdminTeamRow[] }) {
  const t = useT();
  const layer = useOverlayLayer();
  const seasons = useAdminSeasons();
  const write = useSetTeamsSeason();
  const [pick, setPick] = useState<string | null>(null);
  const [done, setDone] = useState<{ updated: number; unchanged: number } | null>(null);

  const options = [
    { id: NONE, label: t("console.teams.teamCreateFlow.noSeason") },
    ...(seasons.data?.seasons ?? [])
      .filter((s) => s.season.status === "active" || s.season.status === "upcoming")
      .map((s) => ({ id: s.season.id, label: s.season.name })),
  ];
  const seasonLabel = options.find((o) => o.id === pick)?.label ?? "";

  const run = async () => {
    if (!pick) return;
    try {
      const r = await write.mutateAsync({
        teamIds: teams.map((row) => row.team.id as Id<"team">),
        seasonId: pick === NONE ? null : (pick as Id<"season">),
      });
      setDone({ updated: r.updated.length, unchanged: r.unchanged.length });
    } catch (e) {
      notify.apiError(e);
    }
  };

  if (done)
    return (
      <ResourceDrawer
        hideCancel
        primary={{ label: t("console.import.finish"), onPress: () => layer.forceClose() }}
        title={t("console.teams.setSeason.title")}
      >
        <SuccessState
          countLabels={{ skipped: t("console.teams.setSeason.alreadyThere") }}
          counts={{ updated: done.updated, skipped: done.unchanged }}
          next={t("console.teams.setSeason.next", { season: seasonLabel })}
          title={t("console.teams.setSeason.done", { count: done.updated, season: seasonLabel })}
          onFinish={() => layer.forceClose()}
        />
      </ResourceDrawer>
    );

  return (
    <ResourceDrawer
      primary={{
        label: t("console.teams.setSeason.save"),
        onPress: () => void run(),
        isPending: write.isPending,
        isDisabled: write.isPending || !pick,
      }}
      subtitle={t("console.teams.setSeason.subtitle", { count: teams.length })}
      title={t("console.teams.setSeason.title")}
    >
      <OverlayForm
        className="space-y-4"
        id="bulk-set-season"
        isDirty={pick !== null}
        onSubmit={(e) => e.preventDefault()}
      >
        {seasons.isError ? (
          <ErrorState compact error={seasons.error} onRetry={() => void seasons.refetch()} />
        ) : null}
        <EnumCombobox
          isRequired
          isLoading={seasons.isPending}
          label={t("console.athletes.rosters.season")}
          options={options}
          value={pick}
          onChange={setPick}
        />
        <p className="type-small text-muted">{t("console.teams.setSeason.note")}</p>
      </OverlayForm>
    </ResourceDrawer>
  );
}
