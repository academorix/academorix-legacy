import { type TeamSite, useSaveTeamSite, useSiteResultTeams } from "@academorix/api/react";
import {
  SITE_RESULTS_DEFAULTS,
  SITE_RESULTS_LIMITS,
  SITE_RESULTS_WEEKS,
  type SiteLocale,
  type SiteResultsSection,
  type SiteResultsShow,
  type SiteText,
} from "@academorix/domain";
import { Button, Checkbox, Label, Skeleton, Switch } from "@heroui/react";

import { Notice, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { Choice, LangText, Segmented, type LangProps } from "./fields";
import type { EditorLanguage } from "./slot-types";

/*
 * The Results section's settings (decision 06-E; canvas EditorResults, "The section's
 * settings"): the section title, the teams to show (a checkbox each, its competition and how many
 * matches it has this season, and its "Hide scores" switch at the end), what to show (played,
 * played and next, next only) and how far back played matches go.
 *
 * Choosing a team is a draft edit (published with the site). Its "Hide scores" switch is the
 * team's own website switch in competition, so it changes at once for the site and the widget
 * (the same switch as on the team's page); a team under 9 shows it on and locked, because its
 * scores never show. A chosen team's public label is its name in each of the site's languages,
 * the academy's own words for it (the board shows no other field).
 */

export interface ResultsFieldsProps extends EditorLanguage {
  section: SiteResultsSection;
  onChange: (next: SiteResultsSection) => void;
}

const SHOWS = ["played", "both", "next"] as const satisfies readonly SiteResultsShow[];

/** The public label a chosen team starts with: its name in each of the site's languages. */
export function teamLabel(name: string, locales: readonly SiteLocale[]): SiteText {
  const out: SiteText = {};
  for (const l of locales) out[l] = name.slice(0, 120);
  return out;
}

export function ResultsFields({ section: s, onChange, ...lang }: ResultsFieldsProps) {
  const t = useT();
  const lp: LangProps = { lang: lang.lang, defaultLocale: lang.defaultLocale };
  const set = (patch: Partial<SiteResultsSection>) => onChange({ ...s, ...patch });
  const weeksLabel = (n: number) =>
    n === 1
      ? t("console.website.results.weekOne")
      : t("console.website.results.weeks", { count: n });
  return (
    <div className="grid gap-5">
      <LangText
        {...lp}
        label={t("console.website.results.title")}
        maxLength={60}
        value={s.title}
        onChange={(title) => set({ title })}
      />
      <ResultsTeams {...lang} section={s} onChange={onChange} />
      <Segmented<SiteResultsShow>
        fallback={SITE_RESULTS_DEFAULTS.show}
        label={t("console.website.results.show")}
        options={SHOWS.map((id) => ({
          id,
          label: t.dynamic(`console.website.results.showOption.${id}`, id),
        }))}
        value={s.show}
        onChange={(show) => set({ show })}
      />
      <Choice<string>
        fallback={String(SITE_RESULTS_DEFAULTS.weeks)}
        label={t("console.website.results.from")}
        options={SITE_RESULTS_WEEKS.map((n) => ({ id: String(n), label: weeksLabel(n) }))}
        value={s.weeks === undefined ? undefined : String(s.weeks)}
        onChange={(v) => set({ weeks: Number(v) })}
      />
    </div>
  );
}

/** "Teams to show": every active team the member sees, chosen one by one. */
function ResultsTeams({ section: s, onChange, locales }: ResultsFieldsProps) {
  const t = useT();
  const teams = useSiteResultTeams();
  const chosen = new Set(s.items.map((c) => c.ref));
  const full = s.items.length >= SITE_RESULTS_LIMITS.teams;
  const toggle = (team: TeamSite, on: boolean) => {
    if (on) {
      if (chosen.has(team.teamId) || full) return;
      onChange({
        ...s,
        items: [...s.items, { ref: team.teamId, label: teamLabel(team.name, locales) }],
      });
    } else onChange({ ...s, items: s.items.filter((c) => c.ref !== team.teamId) });
  };
  return (
    <div className="grid gap-1">
      <span className="type-small font-semibold!">{t("console.website.results.teams")}</span>
      <span className="type-caption text-muted">{t("console.website.results.teamsHelp")}</span>
      {teams.isPending ? (
        <div aria-busy className="grid gap-2 pt-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-11 w-full rounded-surface" />
          ))}
        </div>
      ) : teams.isError ? (
        <Notice
          actions={
            <Button size="sm" variant="secondary" onPress={() => void teams.refetch()}>
              {t("console.website.results.retry")}
            </Button>
          }
          className="mt-2"
          kind="warning"
        >
          {t("console.website.results.teamsError")}
        </Notice>
      ) : !teams.data.teams.length ? (
        <p className="type-small pt-2 text-muted">{t("console.website.results.noTeams")}</p>
      ) : (
        <ul className="grid">
          {teams.data.teams.map((team) => (
            <TeamRow
              key={team.teamId}
              isChosen={chosen.has(team.teamId)}
              isFull={full}
              team={team}
              onToggle={(on) => toggle(team, on)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** What a team row says under its name. */
function useTeamCaption() {
  const t = useT();
  return (team: TeamSite): string => {
    if (team.underNine) return t("console.website.results.underNine");
    if (!team.showResults) return t("console.website.results.turnedOff");
    const unit =
      team.format === "gala" || team.format === "tournament"
        ? team.matches === 1
          ? t("console.website.results.eventOne")
          : t("console.website.results.events", { count: team.matches })
        : team.matches === 1
          ? t("console.website.results.matchOne")
          : t("console.website.results.matches", { count: team.matches });
    return team.competition ? `${team.competition} · ${unit}` : unit;
  };
}

function TeamRow({
  team,
  isChosen,
  isFull,
  onToggle,
}: {
  team: TeamSite;
  isChosen: boolean;
  isFull: boolean;
  onToggle: (on: boolean) => void;
}) {
  const t = useT();
  const caption = useTeamCaption();
  const save = useSaveTeamSite();
  const locked = team.underNine || !team.editable;
  const hide = save.isPending && save.variables ? save.variables.hideScores : team.hideScores;
  return (
    <li className="flex items-start gap-3 border-t border-separator py-2.5">
      <Checkbox
        aria-label={t("console.website.results.showTeam", { team: team.name })}
        className="min-w-0 flex-1"
        isDisabled={!isChosen && isFull}
        isSelected={isChosen}
        onChange={onToggle}
      >
        <Checkbox.Content className="flex w-full items-start gap-3">
          <Checkbox.Control className="mt-0.5">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="grid min-w-0 flex-1 gap-1">
            <Label className="type-small font-semibold!">
              <bdi dir="auto">{team.name}</bdi>
            </Label>
            <span className="type-caption text-muted">{caption(team)}</span>
            {!team.editable && !team.underNine ? (
              <span className="type-caption text-muted">
                {t("console.website.results.notEditable")}
              </span>
            ) : null}
          </span>
        </Checkbox.Content>
      </Checkbox>
      <Switch
        aria-label={t("console.website.results.hideFor", { team: team.name })}
        className="shrink-0"
        isDisabled={locked || save.isPending}
        isSelected={hide}
        onChange={(on) =>
          save.mutate(
            { teamId: team.teamId, showResults: team.showResults, hideScores: on },
            { onError: (e) => notify.apiError(e) },
          )
        }
      >
        <Switch.Content className="flex flex-col items-end gap-1">
          <span className="type-caption text-muted">{t("console.website.results.hide")}</span>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
      </Switch>
    </li>
  );
}
