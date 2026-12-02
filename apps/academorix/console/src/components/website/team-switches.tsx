import {
  sport,
  type SiteTeamRowView,
  type SiteTeamStageInput,
  type SiteTeamsView,
} from "@academorix/domain";
import { CircleCheck, Clock, Lock, Xmark } from "@gravity-ui/icons";
import { Button, Label, Switch } from "@heroui/react";

import { formatShortDate } from "@/components/dashboard/format";
import { frameVars } from "@/components/dashboard/settings/branding-editor/preview-frame";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { Notice, StatusChip, SummaryTable, type SummaryColumn } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import "./editor-theme.css";
import { useStagedTheme } from "./samples";

/*
 * The Teams page's website switches (board TeamWebsiteSwitches): one table, a switch for each thing
 * a visitor can see. A switch stages a change (the row shows what will be live after Publish
 * changes); "N changes waiting. The site updates when you publish." offers Discard and Publish
 * changes. A coach shows only after they said yes in the app (their answer is shown and cannot be
 * overridden); results are fixed to hidden for under-9 groups. Nothing here is a child's name.
 * Presentational: the page gives it the view and what each press does (the server's answer decides
 * `editable` and `canEdit`).
 */

type Key = "onSite" | "showCoach" | "showTimetable" | "showResults";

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
        headClassName="type-caption font-semibold! tracking-[0.06em] uppercase"
        columns={teamColumns(t, { canEdit: view.canEdit, busy: isBusy, onStage })}
        getRowId={(row) => row.teamId}
        minWidth={640}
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
          <span className="grid gap-1">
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

type TeamColumnContext = {
  canEdit: boolean;
  busy: boolean;
  onStage: (change: SiteTeamStageInput) => void;
};

/**
 * The table's columns. They are built here, outside the component, so a cell is a plain function the
 * table calls and not a component defined in a render; what a cell needs comes in as `context`.
 */
function teamColumns(
  t: ReturnType<typeof useT>,
  { canEdit, busy, onStage }: TeamColumnContext,
): SummaryColumn<SiteTeamRowView>[] {
  return [
    {
      id: "team",
      header: t("console.website.teams.team"),
      cell: (row) => <TeamCell row={row} />,
    },
    {
      id: "onSite",
      header: t("console.website.teams.onSite"),
      cell: (row) => (
        <TeamSwitch busy={busy} canEdit={canEdit} k="onSite" row={row} onStage={onStage} />
      ),
    },
    {
      id: "coach",
      header: t("console.website.teams.coach"),
      cell: (row) => <CoachCell busy={busy} canEdit={canEdit} row={row} onStage={onStage} />,
    },
    {
      id: "timetable",
      header: t("console.website.teams.timetable"),
      cell: (row) => (
        <TeamSwitch busy={busy} canEdit={canEdit} k="showTimetable" row={row} onStage={onStage} />
      ),
    },
    {
      id: "results",
      header: t("console.website.teams.results"),
      cell: (row) => (
        <TeamSwitch
          busy={busy}
          canEdit={canEdit}
          k="showResults"
          locked={row.resultsLocked}
          row={row}
          onStage={onStage}
        />
      ),
    },
  ];
}

function TeamCell({ row }: { row: SiteTeamRowView }) {
  const t = useT();
  const ages =
    row.minAge !== null && row.maxAge !== null
      ? t("console.website.teams.ages", { min: row.minAge, max: row.maxAge })
      : row.ageGroup;
  const sub = [ages, row.branchName].filter(Boolean).join(" · ");
  return (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <b className="type-small leading-tight font-semibold!">{row.name}</b>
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

function CoachCell({
  row,
  canEdit,
  busy,
  onStage,
}: {
  row: SiteTeamRowView;
  canEdit: boolean;
  busy: boolean;
  onStage: (c: SiteTeamStageInput) => void;
}) {
  const t = useT();
  const off = !row.next.onSite;
  if (!row.coach)
    return <span className="type-caption text-muted">{t("console.website.teams.noCoach")}</span>;
  const yes = row.coach.answer === "yes";
  // The coach's own answer decides whether the switch can be on; staff only choose to show or hide.
  const may = canEdit && row.editable && !busy && yes && !off;
  return (
    <span className="flex items-start gap-3">
      <Switch
        aria-label={t("console.website.teams.switch.showCoach", { team: row.name })}
        className="mt-1.5"
        isDisabled={!may}
        isSelected={row.next.showCoach && yes && !off}
        onChange={(on) => onStage({ teamId: row.teamId, showCoach: on })}
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
      </Switch>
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
        <span className="grid min-w-0 gap-1">
          <span className="type-small leading-tight font-semibold!">{row.coach.name}</span>
          {off ? (
            <span className="flex items-center gap-1 type-caption text-muted">
              <Lock aria-hidden className="size-3" />
              {t("console.website.teams.teamHidden")}
            </span>
          ) : yes ? (
            <span className="flex items-center gap-1 type-caption text-muted">
              <CircleCheck aria-hidden className="size-3 text-success" />
              {row.coach.answeredAt
                ? t("console.website.teams.saidYes", {
                    date: formatShortDate(row.coach.answeredAt),
                  })
                : t("console.website.teams.saidYesNoDate")}
            </span>
          ) : row.coach.answer === "waiting" ? (
            <StatusChip icon={Clock} label={t("console.website.teams.asked")} tone="warning" />
          ) : (
            <StatusChip icon={Xmark} label={t("console.website.teams.saidNo")} tone="default" />
          )}
        </span>
      </span>
    </span>
  );
}

/**
 * What the public page shows (board "What the public page shows"): the Teams page of the site in a
 * browser frame, one card for each team that is on the site once the changes are published, with its
 * coach's first name and photo only when that is switched on and the coach said yes. Built from the
 * rows alone: the timetable and last result lines need the site's own data (see the report).
 */
export function TeamsPublicPreview({ view, host }: { view: SiteTeamsView; host: string | null }) {
  const t = useT();
  const { output } = useStagedTheme("light");
  const rows = view.teams.filter((r) => r.next.onSite);
  return (
    <section
      aria-label={t("console.website.teams.publicHeading")}
      className="grid content-start gap-2"
    >
      <h2 className="type-caption font-semibold! tracking-[0.06em] text-muted uppercase rtl:tracking-normal">
        {t("console.website.teams.publicHeading")}
      </h2>
      <div
        className="overflow-hidden rounded-surface shadow-[0_0_0_1px_var(--separator)]"
        dir="ltr"
      >
        <div className="flex items-center gap-3 bg-surface-secondary px-3 py-2.5">
          <span aria-hidden className="flex gap-1.5">
            <span className="size-2.5 rounded-control bg-default" />
            <span className="size-2.5 rounded-control bg-default" />
            <span className="size-2.5 rounded-control bg-default" />
          </span>
          <span className="min-w-0 flex-1 truncate rounded-control bg-background px-3 py-1 text-center font-mono! type-caption text-muted">
            {host ? `${host}/teams` : "/teams"}
          </span>
        </div>
        <div
          className="light grid gap-3 bg-background p-5 text-foreground"
          style={output ? frameVars(output, "light") : undefined}
        >
          <div className="grid gap-1">
            <span className="flex items-center gap-1.5 type-caption font-semibold! tracking-[0.08em] text-mark uppercase">
              <span aria-hidden className="inline-block h-3 w-1 -skew-x-12 bg-mark" />
              {t("console.website.teams.publicEyebrow")}
            </span>
            <h3 className="font-display text-[24px] leading-none font-black uppercase italic">
              {t("console.website.teams.publicTitle")}
            </h3>
          </div>
          {rows.map((r) => {
            const ages =
              r.minAge !== null && r.maxAge !== null
                ? t("console.website.teams.ages", { min: r.minAge, max: r.maxAge })
                : r.ageGroup;
            const coach = r.coach && r.coach.answer === "yes" && r.next.showCoach ? r.coach : null;
            return (
              <div
                key={r.teamId}
                className="grid gap-1.5 rounded-control border border-separator p-3"
              >
                <b className="type-small leading-tight">{r.name}</b>
                <span className="type-caption text-muted">
                  {[ages, r.branchName].filter(Boolean).join(" · ")}
                </span>
                {coach ? (
                  <span className="flex items-center gap-2 type-caption">
                    <StaffAvatar
                      decorative
                      avatar={null}
                      className="size-6"
                      name={coach.name}
                      role="coach"
                      seed={coach.userId}
                      userId={coach.userId}
                    />
                    {t("console.website.teams.coachOf", { name: coach.name.split(" ")[0] ?? "" })}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
