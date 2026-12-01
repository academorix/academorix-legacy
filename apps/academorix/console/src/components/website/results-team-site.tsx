import { useSaveTeamSite, useTeamSite } from "@academorix/api/react";
import { Skeleton } from "@heroui/react";
import { Suspense } from "react";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { Notice, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { Toggle } from "./fields";
import { WebsiteStrings } from "./website-strings";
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
  // The team's page is outside the editor: load the website's strings part here.
  return (
    <Suspense fallback={null}>
      <WebsiteStrings>
        <Switches teamId={teamId} />
      </WebsiteStrings>
    </Suspense>
  );
}

function Switches({ teamId }: { teamId: string }) {
  const t = useT();
  const q = useTeamSite(teamId);
  const save = useSaveTeamSite();
  if (q.isPending)
    return (
      <div aria-busy className="grid gap-3">
        <Skeleton className="h-10 w-full rounded-surface" />
        <Skeleton className="h-10 w-full rounded-surface" />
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
      <ShownOnWebsite where id={team.teamId} kind="team" />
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
      {team.coach ? (
        // Who enters the score (canvas EditorResults): the coach's approved official photo.
        <div className="flex items-center gap-3">
          <StaffAvatar
            avatar={null}
            className="size-9"
            name={team.coach.name}
            role="coach"
            seed={team.coach.userId}
            userId={team.coach.userId}
          />
          <span className="grid min-w-0 gap-1">
            <span className="type-small truncate font-medium!">{team.coach.name}</span>
            <span className="type-caption text-muted">
              {t("console.website.results.coachEnters")}
            </span>
          </span>
        </div>
      ) : null}
      {team.underNine ? (
        <Notice kind="info">{t("console.website.results.underNineNotice")}</Notice>
      ) : null}
    </div>
  );
}
