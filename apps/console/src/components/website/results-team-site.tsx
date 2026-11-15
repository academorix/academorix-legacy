import { useSaveTeamSite, useTeamSite } from "@academorix/api/react";
import { Skeleton } from "@heroui/react";

import { Notice, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { Toggle } from "./fields";
import { ShownOnWebsite } from "./shown-on-website";

/*
 * A team's website switches on the team's page (decision 06-E; canvas EditorResults, "On the
 * team's page" and "A team under 9"): "Shown on the website" when the published site names the
 * team, "Show this team's results on the website" and "Hide scores on the website". A team under
 * 9 keeps "Hide scores" on and locked, with the notice saying why. Each switch saves at once
 * (competition, audited with ids only); the site and its widget follow within a minute.
 *
 * Mounted by the team's page (lead: the w3-results report). Nothing shows to a member who may not
 * read it (competition answers not found).
 */
export function TeamWebsiteSwitches({ teamId }: { teamId: string }) {
  const t = useT();
  const q = useTeamSite(teamId);
  const save = useSaveTeamSite();
  if (q.isPending)
    return (
      <div aria-busy className="grid gap-3">
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
      </div>
    );
  if (q.isError || !q.data) return null;
  const team = q.data;
  const pending = save.isPending ? save.variables : undefined;
  const show = pending?.showResults ?? team.showResults;
  const hide = pending?.hideScores ?? team.hideScores;
  const write = (next: { showResults: boolean; hideScores: boolean }) =>
    save.mutate({ teamId: team.teamId, ...next }, { onError: (e) => notify.apiError(e) });
  const reason = team.editable ? undefined : t("console.website.results.notEditable");
  return (
    <div className="grid gap-4">
      <ShownOnWebsite id={team.teamId} kind="team" />
      <Toggle
        help={
          reason ??
          (team.underNine
            ? t("console.website.results.showHelpUnderNine")
            : t("console.website.results.showHelp"))
        }
        isDisabled={!team.editable || save.isPending}
        isSelected={show}
        label={t("console.website.results.showOnSite")}
        onChange={(showResults) => write({ showResults, hideScores: hide })}
      />
      <Toggle
        help={
          team.underNine
            ? t("console.website.results.hideHelpUnderNine")
            : (reason ?? t("console.website.results.hideHelp"))
        }
        isDisabled={team.underNine || !team.editable || save.isPending}
        isSelected={hide}
        label={t("console.website.results.hideOnSite")}
        onChange={(hideScores) => write({ showResults: show, hideScores })}
      />
      {team.underNine ? (
        <Notice kind="info">{t("console.website.results.underNineNotice")}</Notice>
      ) : null}
    </div>
  );
}
