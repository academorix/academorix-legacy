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
import { ArrowLeft, CircleInfo, Lock, Pencil } from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  CheckboxGroup,
  Description,
  Label,
  Skeleton,
  Switch,
  Tabs,
} from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useUpdate, type HttpError } from "@refinedev/core";
import { useState } from "react";
import { useNavigate } from "react-router";

import { useMediaQuery } from "./crud/use-media-query";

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

/** Readable capability name; an unknown code reads as words, never the raw code. */
const capLabel = (t: ReturnType<typeof useT>, c: string) =>
  t.dynamic(
    `console.sportsSettings.cap.${c}`,
    c
      .toLowerCase()
      .replace(/_/g, " ")
      .replace(/^./, (x) => x.toUpperCase()),
  );

/** Settings → Sports & terminology: master-detail (list of sports, the picked one's tabs) + programme rules. */
export function SportsSettingsView() {
  const t = useT();
  const q = useSportList();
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
        title={t("settings.item.sports")}
      />
      <p className="type-small max-w-2xl text-muted">{t("console.sportsSettings.behaviourNote")}</p>
      <Tabs defaultSelectedKey="sports">
        <Tabs.ListContainer>
          <Tabs.List aria-label={t("settings.item.sports")}>
            <Tabs.Tab id="sports">
              {t("console.signup.academy.sports")}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="rules">
              {t("console.sportsSettings.programmeRules")}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="pt-4" id="sports">
          {q.isError ? (
            <Panel title={t("console.signup.academy.sports")}>
              <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
            </Panel>
          ) : !data ? (
            <div
              aria-busy="true"
              aria-label={t("console.common.loading.sports")}
              className="space-y-3"
              role="status"
            >
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-sm" />
              ))}
            </div>
          ) : (
            <SportsMasterDetail canManage={data.canManage} sports={data.sports} />
          )}
        </Tabs.Panel>
        <Tabs.Panel className="space-y-6 pt-4" id="rules">
          <PlayerCardPanel />
          <GoalSettingsPanel />
          <CustomFieldsPanel />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}

function SportsMasterDetail({
  sports,
  canManage,
}: {
  sports: readonly AdminSportRow[];
  canManage: boolean;
}) {
  const t = useT();
  const wide = useMediaQuery("(min-width: 1024px)");
  const [picked, setPicked] = useState<string | null>(null);
  // Wide: the first sport is always open. Narrow: list first, then push the detail.
  const key = picked ?? (wide ? (sports[0]?.sportKey ?? null) : null);
  const row = sports.find((s) => s.sportKey === key) ?? null;
  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      {wide || !row ? (
        <ul aria-label={t("console.signup.academy.sports")} className="space-y-1.5">
          {sports.map((s) => (
            <li key={s.sportKey}>
              <SportListItem
                canManage={canManage}
                row={s}
                selected={s.sportKey === key}
                onPick={() => setPicked(s.sportKey)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {row ? (
        <div className="min-w-0 space-y-3">
          {!wide ? (
            <Button size="sm" variant="ghost" onPress={() => setPicked(null)}>
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.signup.academy.sports")}
            </Button>
          ) : null}
          <SportDetail canManage={canManage} row={row} />
        </div>
      ) : null}
    </div>
  );
}

function SportListItem({
  row,
  canManage,
  selected,
  onPick,
}: {
  row: AdminSportRow;
  canManage: boolean;
  selected: boolean;
  onPick: () => void;
}) {
  const t = useT();
  const toggle = useUpdate<AdminSportRow, HttpError>();
  const blocked = row.enabled && row.disableBlockedReason !== null;
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border p-2 ${selected ? "border-accent bg-accent-soft" : "border-separator bg-surface"}`}
    >
      <button
        aria-current={selected ? "true" : undefined}
        aria-label={row.name}
        className="min-w-0 flex-1 rounded-md p-1 text-start outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-focus"
        type="button"
        onClick={onPick}
      >
        <SportTag sportKey={row.sportKey} />
        <span className="type-small mt-1 block truncate font-semibold">{row.name}</span>
        <span className="type-caption block text-muted tabular-nums">
          {t("console.sportsSettings.counts", {
            enrolled: row.activeEnrollments,
            teams: row.teamCount,
          })}
        </span>
      </button>
      {blocked ? (
        <span title={row.disableBlockedReason ?? undefined}>
          <Lock
            aria-label={t("console.sportsSettings.cantSwitchOff")}
            className="size-4 text-muted"
          />
        </span>
      ) : null}
      {canManage ? (
        <Switch
          aria-label={t("console.sportsSettings.toggleLabel", { name: row.name })}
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
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
      ) : (
        <EnabledChip enabled={row.enabled} />
      )}
    </div>
  );
}

function SportDetail({ row, canManage }: { row: AdminSportRow; canManage: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const overridden = Object.keys(row.overrides).length;
  const blocked = row.enabled && row.disableBlockedReason !== null;
  return (
    <Card className="gap-4 p-4">
      <h2 className="type-h3">{row.name}</h2>
      <Tabs defaultSelectedKey="overview" key={row.sportKey}>
        <Tabs.ListContainer>
          <Tabs.List aria-label={row.name}>
            {(["overview", "terminology", "assessment"] as const).map((id) => (
              <Tabs.Tab key={id} id={id}>
                {t(`console.sportsSettings.tab.${id}`)}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="space-y-4 pt-4" id="overview">
          {blocked ? (
            <p className="type-small flex items-start gap-1.5 rounded-md bg-surface-secondary px-3 py-2">
              <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
              <span>
                <span className="font-semibold">{t("console.sportsSettings.cantSwitchOff")} </span>
                {row.disableBlockedReason}
              </span>
            </p>
          ) : null}
          <div>
            <p className="type-label mb-2 text-muted">{t("console.sportsSettings.capabilities")}</p>
            <ul className="flex flex-wrap gap-1.5">
              {row.capabilities.length ? (
                row.capabilities.map((c) => (
                  <li key={c}>
                    <Chip size="sm" variant="soft">
                      <Chip.Label>{capLabel(t, c)}</Chip.Label>
                    </Chip>
                  </li>
                ))
              ) : (
                <li className="type-small text-muted">
                  {t("console.sportsSettings.coreScheduling")}
                </li>
              )}
            </ul>
          </div>
          <dl className="grid grid-cols-3 gap-3 type-small">
            <div>
              <dt className="type-label text-muted">
                {t("console.athletes.enrollments.enrolled")}
              </dt>
              <dd className="type-data mt-1 font-semibold">{row.activeEnrollments}</dd>
            </div>
            <div>
              <dt className="type-label text-muted">{t("console.analytics.coach.teams")}</dt>
              <dd className="type-data mt-1 font-semibold">{row.teamCount}</dd>
            </div>
            <div className="min-w-0">
              <dt className="type-label text-muted">{t("console.plan.page.branches")}</dt>
              <dd className="mt-1">
                {row.branches.join(", ") || (
                  <span className="text-muted">{t("console.athletes.list.none")}</span>
                )}
              </dd>
            </div>
          </dl>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-3 pt-4" id="terminology">
          <div className="flex items-center justify-between gap-2">
            <p className="type-label text-muted">
              {overridden
                ? t("console.sportsSettings.terminologyRelabelled", { count: overridden })
                : t("console.sportsSettings.terminology")}
            </p>
            {canManage ? (
              <Button
                size="sm"
                variant="ghost"
                onPress={() => void navigate(`/settings/sports/${row.sportKey}`)}
              >
                <Pencil aria-hidden className="size-3.5" />
                {t("console.sportsSettings.relabel")}
              </Button>
            ) : null}
          </div>
          <dl className="divide-y divide-separator type-small">
            {TERMINOLOGY_KEYS.map((k) => (
              <div key={k} className="flex justify-between gap-3 py-2">
                <dt className="text-muted">{t(TERM_LABEL[k])}</dt>
                <dd className={row.overrides[k] ? "font-semibold" : undefined}>
                  {row.terminology[k]}
                  {row.overrides[k] ? (
                    <span className="type-caption ms-2 font-normal text-muted">
                      {t("console.sportsSettings.relabelledFrom", { value: row.defaults[k] })}
                    </span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        </Tabs.Panel>
        <Tabs.Panel className="pt-4" id="assessment">
          <AttributeSubset canManage={canManage} row={row} />
        </Tabs.Panel>
      </Tabs>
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
              <Switch.Content className="type-small font-semibold">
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
