import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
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
import {
  Button,
  Card,
  Checkbox,
  CheckboxGroup,
  Description,
  Label,
  Skeleton,
  Switch,
} from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useUpdate, type HttpError } from "@refinedev/core";
import { useNavigate } from "react-router";

import { CustomFieldsPanel } from "./custom-fields";
import { GoalSettingsPanel } from "./development/goal-settings-panel";
import { EnumCombobox } from "./pickers";
import { SportTag } from "./programme";
import { useSportList } from "./refine";
import { EnabledChip, ViewOnlyNote } from "./structure-kit";
import { ErrorNote, PageHeader, Panel } from "./ui";

/*
 * Tenant sport overlay: switch sports on/off (inline — a toggle), relabel their words
 * (a route drawer at /settings/sports/:sportKey, routes/settings.tsx), pick the attribute subset
 * new assessments show (`activeAttributeKeys`, inline checkboxes). Plus the academy's
 * player-card setting: hide numbers on juniors' cards (`cardSettings.hideNumbersUnderAge`), and
 * the goals setting: active goals per athlete (`GoalSettingsPanel`), and the academy's own
 * enrollment fields (`CustomFieldsPanel`, row 2.52b).
 */

export const TERM_LABEL = {
  event: "console.sportsSettings.term.event",
  events: "console.sportsSettings.term.events",
  training: "console.sportsSettings.term.training",
  venue: "console.sportsSettings.term.venue",
  score: "console.sportsSettings.term.score",
  mvp: "console.sportsSettings.term.mvp",
  squad: "console.sportsSettings.term.squad",
  position: "console.sportsSettings.term.position",
} as const satisfies Record<keyof Terminology, AcademorixMessageKey>;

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
              {t("console.sportsSettings.enabledCount", { enabled, total: data.sports.length })}
            </span>
          ) : (
            t("console.sportsSettings.subtitle")
          )
        }
        title={t("console.signup.academy.sports")}
      />
      <p className="type-small max-w-2xl text-muted">{t("console.sportsSettings.behaviourNote")}</p>

      <PlayerCardPanel />
      <GoalSettingsPanel />
      <CustomFieldsPanel />

      {q.isError ? (
        <Panel title={t("console.signup.academy.sports")}>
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
  const t = useT();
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
            {row.capabilities
              .map((c) => t.dynamic(`console.sportsSettings.cap.${c}`, c))
              .join(" · ") || t("console.sportsSettings.coreScheduling")}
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
                  message: t("console.sportsSettings.toggled", {
                    name: row.name,
                    state: on
                      ? t("console.sportsSettings.stateEnabled")
                      : t("console.sportsSettings.stateOff"),
                  }),
                }),
              })
            }
          >
            <Switch.Content className="text-sm">
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              {row.enabled
                ? t("console.sportsSettings.switchEnabled")
                : t("console.sportsSettings.switchOff")}
            </Switch.Content>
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
            <span className="font-semibold">{t("console.sportsSettings.cantSwitchOff")} </span>
            {row.disableBlockedReason}
          </span>
        </p>
      ) : null}

      <dl className="grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="type-label text-muted">{t("console.athletes.enrollments.enrolled")}</dt>
          <dd className="type-data mt-1 font-semibold">{row.activeEnrollments}</dd>
        </div>
        <div>
          <dt className="type-label text-muted">{t("console.analytics.coach.teams")}</dt>
          <dd className="type-data mt-1 font-semibold">{row.teamCount}</dd>
        </div>
        <div className="min-w-0">
          <dt className="type-label text-muted">{t("console.plan.page.branches")}</dt>
          <dd className="mt-1 truncate">
            {row.branches.join(", ") || (
              <span className="text-muted">{t("console.athletes.list.none")}</span>
            )}
          </dd>
        </div>
      </dl>

      <div className="mt-auto rounded-md bg-surface-secondary p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="type-label text-muted">
            {overridden
              ? t("console.sportsSettings.terminologyRelabelled", { count: overridden })
              : t("console.sportsSettings.terminology")}
          </p>
          {canManage ? (
            <Button size="sm" variant="ghost" onPress={onEdit}>
              <Pencil aria-hidden className="size-3.5" />
              {t("console.sportsSettings.relabel")}
            </Button>
          ) : null}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          {TERMINOLOGY_KEYS.map((k) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="text-muted">{t(TERM_LABEL[k])}</dt>
              <dd className={row.overrides[k] ? "font-semibold" : undefined}>
                {row.terminology[k]}
                {row.overrides[k] ? (
                  <span className="sr-only">
                    {" "}
                    {t("console.sportsSettings.relabelledFrom", { value: row.defaults[k] })}
                  </span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <AttributeSubset canManage={canManage} row={row} />
    </Card>
  );
}

/** The academy's active attribute subset: each change saves; the server validates the keys. */
function AttributeSubset({ row, canManage }: { row: AdminSportRow; canManage: boolean }) {
  const t = useT();
  const save = useUpdate<AdminSportRow, HttpError>();
  const label = t("console.sportsSettings.statsActive", {
    active: row.activeAttributeKeys.length,
    total: row.attributes.length,
  });
  return (
    <CheckboxGroup
      className="rounded-md bg-surface-secondary p-3"
      isDisabled={!canManage || save.mutation.isPending}
      value={[...row.activeAttributeKeys]}
      onChange={(keys) => {
        if (keys.length === 0) return notify.warning(t("console.sportsSettings.statsKeepOne"));
        save.mutate({
          resource: "sports",
          id: row.sportKey,
          values: { activeAttributeKeys: keys },
          successNotification: () => ({
            type: "success",
            message: t("console.sportsSettings.statsSaved", { name: row.name }),
          }),
        });
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <Label className="type-label text-muted">{t("console.sportsSettings.stats")}</Label>
        <span className="type-small type-data text-muted">{label}</span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {row.attributes.map((a) => (
          <Checkbox key={a.key} value={a.key}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{a.label}</Label>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      <Description>{t("console.sportsSettings.statsHint")}</Description>
    </CheckboxGroup>
  );
}

const AGES = Array.from(
  { length: HIDE_NUMBERS_AGE_MAX - HIDE_NUMBERS_AGE_MIN + 1 },
  (_, i) => HIDE_NUMBERS_AGE_MIN + i,
);

/**
 * Player card → hide numbers for juniors. Under the chosen age the card shows only its tier
 * colour and badges — no overall, stats or times — in the coach, family and athlete apps.
 * The server applies it per athlete (`playerCardExtras.numbersHidden`); nothing here is
 * recomputed by the apps.
 */
function PlayerCardPanel() {
  const t = useT();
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
              ? t("console.sportsSettings.numbersShown")
              : t("console.sportsSettings.numbersHidden", { age: next }),
          ),
        onError: (e) =>
          notify.danger(e instanceof Error ? e.message : t("console.sportsSettings.couldntSave")),
      },
    );

  return (
    <Panel
      action={q.data && !canManage ? <ViewOnlyNote /> : null}
      description={t("console.sportsSettings.howTheFifaStylePlayer")}
      title={t("console.sportsSettings.playerCard")}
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
              <Switch.Content className="text-sm font-semibold">
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                {t("console.sportsSettings.hideNumbersForYoungerPlayers")}
              </Switch.Content>
            </Switch>
            <p className="type-small text-muted">{t("console.sportsSettings.hideNote")}</p>
          </div>
          {limit !== null ? (
            <EnumCombobox
              className="w-48"
              description={t("console.sportsSettings.playersThisAgeAndOlder")}
              isDisabled={disabled}
              label={t("console.sportsSettings.hideForPlayers")}
              options={AGES.map((age) => ({
                id: String(age),
                label: t("console.sportsSettings.underAge", { age }),
              }))}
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
