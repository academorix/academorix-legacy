import {
  sport,
  type SiteTeamRowView,
  type SiteTeamStageInput,
  type SiteTeamsView,
} from "@academorix/domain";
import { CircleCheck, Clock, Lock, Xmark } from "@gravity-ui/icons";
import { Button, Label, Switch } from "@heroui/react";

import { formatShortDate } from "@/components/dashboard/format";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { Notice, StatusChip, SummaryTable } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * The Teams page's website switches (board TeamWebsiteSwitches): one table, a switch for each thing
 * a visitor can see. A switch stages a change (the row shows what will be live after Publish
 * changes); "N changes waiting. The site updates when you publish." offers Discard and Publish
 * changes. A coach shows only after they said yes in the app (their answer is shown and cannot be
 * overridden); results are fixed to hidden for under-9 groups. Nothing here is a child's name.
 * Presentational: the page gives it the view and what each press does (the server's answer decides
 * `editable` and `canEdit`).
 */

type Key = "onSite" | "showTimetable" | "showResults";

export function TeamSwitchesTable({
  view,
  onStage,
  onPublish,
  onDiscard,
  isBusy,
}: {
  view: SiteTeamsView;
  onStage: (change: SiteTeamStageInput) => void;
  onPublish: () => void;
  onDiscard: () => void;
  isBusy: boolean;
}) {
  const t = useT();
  return (
    <div className="grid gap-4">
      <p className="type-small text-muted">{t("console.website.teams.help")}</p>
      <SummaryTable<SiteTeamRowView>
        caption={t("console.website.teams.caption")}
        columns={[
          {
            id: "team",
            header: t("console.website.teams.team"),
            cell: (row) => <TeamCell row={row} />,
          },
          {
            id: "onSite",
            header: t("console.website.teams.onSite"),
            cell: (row) => (
              <TeamSwitch
                busy={isBusy}
                canEdit={view.canEdit}
                k="onSite"
                row={row}
                onStage={onStage}
              />
            ),
          },
          {
            id: "coach",
            header: t("console.website.teams.coach"),
            cell: (row) => <CoachCell row={row} />,
          },
          {
            id: "timetable",
            header: t("console.website.teams.timetable"),
            cell: (row) => (
              <TeamSwitch
                busy={isBusy}
                canEdit={view.canEdit}
                k="showTimetable"
                row={row}
                onStage={onStage}
              />
            ),
          },
          {
            id: "results",
            header: t("console.website.teams.results"),
            cell: (row) => (
              <TeamSwitch
                busy={isBusy}
                canEdit={view.canEdit}
                k="showResults"
                locked={row.resultsLocked}
                row={row}
                onStage={onStage}
              />
            ),
          },
        ]}
        getRowId={(row) => row.teamId}
        minWidth={720}
        rows={view.teams}
      />
      <p className="type-caption flex items-start gap-1.5 text-muted">
        <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t("console.website.teams.fixed")}
      </p>
      {view.changes > 0 ? (
        <Notice
          actions={
            <span className="flex flex-wrap gap-2">
              <Button isDisabled={isBusy} size="sm" variant="tertiary" onPress={onDiscard}>
                {t("console.website.teams.discard")}
              </Button>
              <Button isPending={isBusy} size="sm" variant="primary" onPress={onPublish}>
                {t("console.website.teams.publish")}
              </Button>
            </span>
          }
          kind="info"
        >
          <span className="grid gap-0.5">
            <b className="font-semibold">
              {t("console.website.teams.waiting", { count: view.changes })}
            </b>
            <span>{t("console.website.teams.waitingHelp")}</span>
          </span>
        </Notice>
      ) : null}
    </div>
  );
}

function TeamCell({ row }: { row: SiteTeamRowView }) {
  const t = useT();
  const ages =
    row.minAge !== null && row.maxAge !== null
      ? t("console.website.teams.ages", { min: row.minAge, max: row.maxAge })
      : row.ageGroup;
  const sub = [ages, row.branchName].filter(Boolean).join(" · ");
  return (
    <span className="grid gap-0.5">
      <span className="flex flex-wrap items-center gap-2">
        <b className="type-small font-semibold!">{row.name}</b>
        <span className="sr-only">{sport(row.sportKey).name}</span>
        {row.changed ? (
          <StatusChip icon={Clock} label={t("console.website.teams.changed")} tone="warning" />
        ) : null}
      </span>
      <span className="type-caption text-muted">{sub}</span>
    </span>
  );
}

function TeamSwitch({
  row,
  k,
  canEdit,
  busy,
  locked = false,
  onStage,
}: {
  row: SiteTeamRowView;
  k: Key;
  canEdit: boolean;
  busy: boolean;
  locked?: boolean;
  onStage: (c: SiteTeamStageInput) => void;
}) {
  const t = useT();
  const off = !row.next.onSite;
  const may = canEdit && row.editable && !busy;
  return (
    <Switch
      aria-label={t(`console.website.teams.switch.${k}`, { team: row.name })}
      isDisabled={!may || locked || (k !== "onSite" && off)}
      isSelected={row.next[k] && !locked}
      onChange={(on) => onStage({ teamId: row.teamId, [k]: on })}
    >
      <Switch.Content className="flex items-center gap-2">
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Label className="type-small">
          {locked
            ? t("console.website.teams.hiddenUnderNine")
            : row.next[k]
              ? t("console.website.teams.shown")
              : t("console.website.teams.hidden")}
        </Label>
      </Switch.Content>
    </Switch>
  );
}

function CoachCell({ row }: { row: SiteTeamRowView }) {
  const t = useT();
  const off = !row.next.onSite;
  if (!row.coach)
    return <span className="type-caption text-muted">{t("console.website.teams.noCoach")}</span>;
  return (
    <span className="flex items-start gap-2">
      <StaffAvatar
        decorative
        avatar={null}
        className="size-8"
        name={row.coach.name}
        role="coach"
        seed={row.coach.userId}
        userId={row.coach.userId}
      />
      <span className="grid min-w-0 gap-0.5">
        <span className="type-small font-medium!">{row.coach.name}</span>
        <span className="type-caption flex items-center gap-1 text-muted">
          {off ? (
            <>
              <Lock aria-hidden className="size-3" />
              {t("console.website.teams.teamHidden")}
            </>
          ) : row.coach.answer === "yes" ? (
            <>
              <CircleCheck aria-hidden className="size-3 text-success" />
              {row.coach.answeredAt
                ? t("console.website.teams.saidYes", {
                    date: formatShortDate(row.coach.answeredAt),
                  })
                : t("console.website.teams.saidYesNoDate")}
            </>
          ) : row.coach.answer === "waiting" ? (
            <>
              <Clock aria-hidden className="size-3" />
              {t("console.website.teams.asked")}
            </>
          ) : (
            <>
              <Xmark aria-hidden className="size-3 text-danger" />
              {t("console.website.teams.saidNo")}
            </>
          )}
        </span>
      </span>
    </span>
  );
}
