import { useT } from "@/lib/i18n";
import type { AdminSportRow } from "@academorix/api";
import { usePlayerCardSettings, useSavePlayerCardSettings } from "@academorix/api/react";
import {
  HIDE_NUMBERS_AGE_MAX,
  HIDE_NUMBERS_AGE_MIN,
  TERMINOLOGY_KEYS,
  type Terminology,
} from "@academorix/domain";
import { CircleInfo, Pencil } from "@gravity-ui/icons";
import { Button, Card, Skeleton, Switch } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useUpdate, type HttpError } from "@refinedev/core";
import { useNavigate } from "react-router";

import { GoalSettingsPanel } from "./development/goal-settings-panel";
import { EnumCombobox } from "./pickers";
import { SportTag } from "./programme";
import { useSportList } from "./refine";
import { EnabledChip, ViewOnlyNote } from "./structure-kit";
import { ErrorNote, PageHeader, Panel } from "./ui";

/*
 * Tenant sport overlay: switch sports on/off (inline — a toggle), relabel their words
 * (a route drawer at /settings/sports/:sportKey, routes/settings.tsx). Plus the academy's
 * player-card setting: hide numbers on juniors' cards (`cardSettings.hideNumbersUnderAge`), and
 * the goals setting: active goals per athlete (`GoalSettingsPanel`).
 */

export const TERM_LABEL: Record<keyof Terminology, string> = {
  event: "Competitive event",
  events: "Events (plural)",
  training: "Training session",
  venue: "Venue",
  score: "Score",
  mvp: "Best player award",
  squad: "Squad",
  position: "Position",
};

const CAPABILITY_LABEL: Record<string, string> = {
  FORMATIONS: "Formations",
  LINEUP_BUILDER: "Line-ups",
  LEAGUE_TABLE: "League tables",
  BRACKET_TOURNAMENT: "Brackets",
  DRILL_LIBRARY: "Drills",
  BELT_PROGRESSION: "Belt grading",
  TIME_TRIALS: "Time trials",
};

export function SportsSettingsView() {
  const t = useT();
  const q = useSportList();
  const navigate = useNavigate();
  const data = q.data;
  const enabled = data?.sports.filter((s) => s.enabled).length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        actions={data && !data.canManage ? <ViewOnlyNote /> : null}
        description={
          data ? (
            <span className="type-data">
              {enabled} of {data.sports.length} registry sports enabled
            </span>
          ) : (
            "Which sports the academy runs, and the words it uses for them"
          )
        }
        title="Sports"
      />
      <p className="type-small max-w-2xl text-muted">
        Behaviour — scoring, capabilities, attribute cards — comes from the sport registry and is
        the same for every academy. Here you choose which sports you run and relabel their words;
        relabelling never changes behaviour.
      </p>

      <PlayerCardPanel />
      <GoalSettingsPanel />

      {q.isError ? (
        <Panel title="Sports">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : !data ? (
        <div
          aria-busy="true"
          aria-label={t("console.common.loading.sports")}
          className="grid gap-4 lg:grid-cols-2"
          role="status"
        >
          {Array.from({ length: 4 }, (_, i) => (
            <Card key={i} className="space-y-3 p-4">
              <Skeleton className="h-5 w-24 rounded-sm" />
              <Skeleton className="h-4 w-48 rounded-sm" />
              <Skeleton className="h-16 w-full rounded-sm" />
            </Card>
          ))}
        </div>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {data.sports.map((s) => (
            <li key={s.sportKey}>
              <SportCard
                canManage={data.canManage}
                row={s}
                onEdit={() => void navigate(`/settings/sports/${s.sportKey}`)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SportCard({
  row,
  canManage,
  onEdit,
}: {
  row: AdminSportRow;
  canManage: boolean;
  onEdit: () => void;
}) {
  const toggle = useUpdate<AdminSportRow, HttpError>();
  const blocked = row.enabled && row.disableBlockedReason !== null;
  const overridden = Object.keys(row.overrides).length;
  const hintId = `sport-${row.sportKey}-hint`;

  return (
    <Card className="h-full gap-4 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <SportTag sportKey={row.sportKey} />
          <h2 className="type-h3 mt-2">{row.name}</h2>
          <p className="type-small text-muted">
            {row.capabilities.map((c) => CAPABILITY_LABEL[c] ?? c).join(" · ") ||
              "Core scheduling and attendance"}
          </p>
        </div>
        {canManage ? (
          <Switch
            aria-describedby={blocked ? hintId : undefined}
            isDisabled={blocked || toggle.mutation.isPending}
            isSelected={row.enabled}
            onChange={(on) =>
              toggle.mutate({
                resource: "sports",
                id: row.sportKey,
                values: { enabled: on },
                successNotification: () => ({
                  type: "success",
                  message: `${row.name} ${on ? "enabled" : "switched off"}`,
                }),
              })
            }
          >
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Content className="text-sm">{row.enabled ? "Enabled" : "Off"}</Switch.Content>
          </Switch>
        ) : (
          <EnabledChip enabled={row.enabled} />
        )}
      </div>

      {blocked ? (
        <p
          className="type-small flex items-start gap-1.5 rounded-md bg-surface-secondary px-3 py-2"
          id={hintId}
        >
          <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
          <span>
            <span className="font-semibold">Can&apos;t switch off. </span>
            {row.disableBlockedReason}
          </span>
        </p>
      ) : null}

      <dl className="grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="type-label text-muted">Enrolled</dt>
          <dd className="type-data mt-1 font-semibold">{row.activeEnrollments}</dd>
        </div>
        <div>
          <dt className="type-label text-muted">Teams</dt>
          <dd className="type-data mt-1 font-semibold">{row.teamCount}</dd>
        </div>
        <div className="min-w-0">
          <dt className="type-label text-muted">Branches</dt>
          <dd className="mt-1 truncate">
            {row.branches.join(", ") || <span className="text-muted">None</span>}
          </dd>
        </div>
      </dl>

      <div className="mt-auto rounded-md bg-surface-secondary p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="type-label text-muted">
            Terminology{overridden ? ` · ${overridden} relabelled` : ""}
          </p>
          {canManage ? (
            <Button size="sm" variant="ghost" onPress={onEdit}>
              <Pencil aria-hidden className="size-3.5" />
              Relabel
            </Button>
          ) : null}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          {TERMINOLOGY_KEYS.map((k) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="text-muted">{TERM_LABEL[k]}</dt>
              <dd className={row.overrides[k] ? "font-semibold" : undefined}>
                {row.terminology[k]}
                {row.overrides[k] ? (
                  <span className="sr-only"> (relabelled from {row.defaults[k]})</span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

const AGE_OPTIONS = Array.from(
  { length: HIDE_NUMBERS_AGE_MAX - HIDE_NUMBERS_AGE_MIN + 1 },
  (_, i) => {
    const age = HIDE_NUMBERS_AGE_MIN + i;
    return { id: String(age), label: `Under ${age}` };
  },
);

/**
 * Player card → hide numbers for juniors. Under the chosen age the card shows only its tier
 * colour and badges — no overall, stats or times — in the coach, family and athlete apps.
 * The server applies it per athlete (`playerCardExtras.numbersHidden`); nothing here is
 * recomputed by the apps.
 */
function PlayerCardPanel() {
  const q = usePlayerCardSettings();
  const save = useSavePlayerCardSettings();
  const limit = q.data?.settings.hideNumbersUnderAge ?? null;
  const canManage = q.data?.canManage ?? false;
  const disabled = !canManage || save.isPending;

  const commit = (next: number | null) =>
    save.mutate(
      { hideNumbersUnderAge: next },
      {
        onSuccess: () =>
          notify.success(
            next === null
              ? "Player cards show numbers for everyone"
              : `Numbers hidden on cards for players under ${next}`,
          ),
        onError: (e) => notify.danger(e instanceof Error ? e.message : "Couldn't save"),
      },
    );

  return (
    <Panel
      action={q.data && !canManage ? <ViewOnlyNote /> : null}
      description="How the FIFA-style player card appears in the coach, family and athlete apps"
      title="Player card"
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-16 w-full rounded-sm" />
      ) : (
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="max-w-md space-y-1">
            <Switch
              isDisabled={disabled}
              isSelected={limit !== null}
              onChange={(on) => commit(on ? (limit ?? 10) : null)}
            >
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Switch.Content className="text-sm font-semibold">
                Hide numbers for younger players
              </Switch.Content>
            </Switch>
            <p className="type-small text-muted">
              Their card shows only the tier colour and badges — no overall, stats or times. Ratings
              are relative to each player&apos;s age group either way.
            </p>
          </div>
          {limit !== null ? (
            <EnumCombobox
              className="w-48"
              description="Players this age and older see numbers"
              isDisabled={disabled}
              label="Hide for players"
              options={AGE_OPTIONS}
              value={String(limit)}
              onChange={(id) => {
                const age = id ? Number(id) : NaN;
                if (Number.isInteger(age) && age !== limit) commit(age);
              }}
            />
          ) : null}
        </div>
      )}
    </Panel>
  );
}
