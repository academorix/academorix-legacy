import { useT } from "@/components/i18n/i18n";
import { newIdempotencyKey, type AdminSeasonDetail } from "@academorix/api";
import {
  defaultAgeRule,
  sport,
  type AgeRule,
  type Id,
  type RegistrationWindow,
  type Season,
  type SportKey,
  type WindowScope,
} from "@academorix/domain";
import { Button } from "@heroui/react";
import { useCreate, useNotification, useUpdate, type HttpError } from "@refinedev/core";
import { useMemo, useState } from "react";
import { useParams } from "react-router";

import {
  CreateFlow,
  defineCreateFlow,
  seasonFlow,
  type SeasonFlowData,
} from "@/components/dashboard/flows";
import { useSeasonDetail, useSeasonList, useSportList } from "@/components/dashboard/refine";
import { fromLocalInput, toLocalInput } from "@/components/dashboard/structure-kit";

/*
 * Season overlays:
 *   /seasons/new                          RouteFocusSheet — Details → Registration windows →
 *                                         Age rules → Review (creates the season, then its
 *                                         windows and rules, each with its own idempotency key)
 *   /seasons/:id/windows/new | /:windowId RouteDrawer md
 *   /seasons/:id/age-rules/new | /:ruleId RouteDrawer sm
 */

export function SeasonCreateRoute() {
  const t = useT();
  const seasons = useSeasonList();
  const sports = useSportList();
  const create = useCreate<Season & { id: string }, HttpError>();
  const { open } = useNotification();
  const flow = useMemo(() => seasonFlow(t), [t]);

  const data: SeasonFlowData | undefined =
    seasons.data && sports.data
      ? {
          organizations: seasons.data.organizations,
          seasons: seasons.data.seasons,
          sports: sports.data.sports.filter((s) => s.enabled).map((s) => s.sportKey),
        }
      : undefined;

  return (
    <CreateFlow
      data={data}
      flow={flow}
      onSubmit={async (v, { idempotencyKey: key }) => {
        const quiet = { successNotification: false, errorNotification: false } as const;
        const { data: season } = await create.mutateAsync({
          resource: "seasons",
          values: {
            organizationScopeId: v.organizationScopeId,
            name: v.name.trim(),
            startsOn: v.startsOn,
            endsOn: v.endsOn,
            ageCutoff: v.ageCutoff,
          },
          meta: { idempotencyKey: `${key}:season` },
          ...quiet,
        });
        // Each child write has its own key derived from the intent: a retry after a
        // partial failure replays what was created and continues with the rest.
        for (const w of v.windows)
          await create.mutateAsync({
            resource: "registration-windows",
            values: {
              seasonId: season.id,
              name: w.name.trim(),
              opensAt: fromLocalInput(w.opensAt),
              closesAt: fromLocalInput(w.closesAt),
              capacity: w.capacity,
              scope:
                w.kind === "programme"
                  ? { kind: "programme", sportKey: w.sportKey }
                  : { kind: "season" },
            },
            meta: { idempotencyKey: `${key}:window:${w.key}` },
            ...quiet,
          });
        for (const r of v.rules)
          await create.mutateAsync({
            resource: "age-rules",
            values: {
              seasonId: season.id,
              ageGroup: r.ageGroup.trim().toUpperCase(),
              cutoff: v.ageCutoff,
              minAge: r.minAge,
              maxAge: r.maxAge,
            },
            meta: { idempotencyKey: `${key}:rule:${r.key}` },
            ...quiet,
          });
        open?.({ type: "success", message: t("console.seasons.created", { name: season.name }) });
        return { to: `/academy/seasons/${season.id}` };
      }}
    />
  );
}

// --- registration window (new / edit) ----------------------------------------------------

type WindowRow = AdminSeasonDetail["windows"][number];
interface WindowData {
  detail: AdminSeasonDetail;
  editing: WindowRow | null;
  sports: readonly SportKey[];
}
interface WindowValues {
  [k: string]: unknown;
  name: string;
  kind: WindowScope["kind"];
  sportKey: string;
  teamId: string;
  opensAt: string;
  closesAt: string;
  capacity: number | null;
}

export function WindowRoute() {
  const t = useT();
  const { id, windowId } = useParams();
  const detail = useSeasonDetail(id);
  const sports = useSportList();
  const create = useCreate<RegistrationWindow, HttpError>();
  const update = useUpdate<RegistrationWindow, HttpError>();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const d = detail.data;
  const editing = windowId ? (d?.windows.find((w) => w.id === windowId) ?? null) : null;

  const data: WindowData | undefined =
    d && sports.data
      ? {
          detail: d,
          editing,
          sports: sports.data.sports.filter((s) => s.enabled).map((s) => s.sportKey),
        }
      : undefined;

  const flow = useMemo(
    () =>
      defineCreateFlow<WindowValues, WindowData>({
        id: "m1.window",
        resource: "registration-windows",
        action: windowId ? "edit" : "create",
        draft: false,
        tier: "drawer",
        module: "M1",
        title: editing
          ? t("console.seasons.editName", { name: editing.name })
          : t("console.seasons.newWindow"),
        submitLabel: editing ? t("console.seasons.saveWindow") : t("console.flows.m1.addWindow"),
        review: false,
        initialValues: ({ detail: det, editing: e, sports: sp }) => ({
          name: e?.name ?? "",
          kind: e?.scope.kind ?? "season",
          sportKey: e?.scope.kind === "programme" ? e.scope.sportKey : (sp[0] ?? "football"),
          teamId: e?.scope.kind === "team" ? e.scope.teamId : (det.teams[0]?.team.id ?? ""),
          opensAt: toLocalInput(e?.opensAt ?? `${det.season.startsOn}T08:00:00`),
          closesAt: toLocalInput(e?.closesAt ?? `${det.season.startsOn}T23:00:00`),
          capacity: e ? e.capacity : null,
        }),
        steps: [
          {
            id: "window",
            title: t("console.seasonDetail.window"),
            fields: ({ detail: det, sports: sp }) => [
              {
                name: "name",
                label: t("console.onb.staff.name"),
                kind: "text",
                required: true,
                placeholder: t("console.flows.m1.earlyBird"),
                wide: true,
              },
              {
                name: "kind",
                label: t("console.flows.m1.admitsInto"),
                kind: "select",
                required: true,
                options: [
                  { id: "season", label: t("console.flows.m1.wholeSeason") },
                  { id: "programme", label: t("console.flows.m1.oneSport") },
                  ...(det.teams.length
                    ? [{ id: "team", label: t("console.seasons.oneTeam") }]
                    : []),
                ],
              },
              {
                name: "sportKey",
                label: t("console.athletes.list.sport"),
                kind: "select",
                required: true,
                options: sp.map((k) => ({ id: k, label: sport(k).name })),
                hidden: (v) => v.kind !== "programme",
              },
              {
                name: "teamId",
                label: t("console.assistant.kind.team"),
                kind: "select",
                required: true,
                options: det.teams.map((x) => ({ id: x.team.id, label: x.team.name })),
                teams: det.teams.map((x) => ({
                  id: x.team.id,
                  name: x.team.name,
                  sportKey: x.team.sportKey,
                  ageGroup: x.team.ageGroup,
                })),
                hidden: (v) => v.kind !== "team",
              },
              {
                name: "opensAt",
                label: t("console.flows.m1.opens"),
                kind: "datetime",
                required: true,
              },
              {
                name: "closesAt",
                label: t("console.flows.m1.closes"),
                kind: "datetime",
                required: true,
              },
              {
                name: "capacity",
                label: t("console.enrollment.trials.places"),
                kind: "number",
                min: 1,
                description: t("console.seasons.emptyUncapped"),
              },
            ],
            validate: (v): Record<string, string> =>
              v.closesAt && v.opensAt && v.closesAt <= v.opensAt
                ? { closesAt: t("console.flows.m1.mustCloseAfterOpens") }
                : {},
          },
        ],
      }),
    [editing, windowId, t],
  );

  const values = (v: WindowValues) => ({
    seasonId: id as Id<"season">,
    name: v.name.trim(),
    opensAt: fromLocalInput(v.opensAt),
    closesAt: fromLocalInput(v.closesAt),
    capacity: v.capacity,
    scope: (v.kind === "programme"
      ? { kind: "programme", sportKey: v.sportKey as SportKey }
      : v.kind === "team"
        ? { kind: "team", teamId: v.teamId as Id<"team"> }
        : { kind: "season" }) satisfies WindowScope,
  });

  return (
    <CreateFlow
      data={windowId && d && !editing ? undefined : data}
      flow={flow}
      subtitle={
        editing
          ? t("console.seasons.registeredSoFar", { count: editing.registered })
          : d
            ? t("console.seasons.registrationFor", { name: d.season.name })
            : undefined
      }
      onSubmit={async (v, ctx) => {
        const notify = {
          type: "success" as const,
          message: t("console.seasons.saved", { name: v.name.trim() }),
        };
        if (windowId)
          await update.mutateAsync({
            resource: "registration-windows",
            id: windowId,
            values: values(v),
            meta: { idempotencyKey },
            successNotification: () => notify,
            errorNotification: false,
          });
        else
          await create.mutateAsync({
            resource: "registration-windows",
            values: values(v),
            meta: { idempotencyKey: ctx.idempotencyKey },
            successNotification: () => notify,
            errorNotification: false,
          });
      }}
    />
  );
}

// --- age rule (new / edit) ---------------------------------------------------------------

type RuleRow = AdminSeasonDetail["ageRules"][number];
interface RuleData {
  detail: AdminSeasonDetail;
  editing: RuleRow | null;
}
interface RuleValues {
  [k: string]: unknown;
  ageGroup: string;
  cutoff: string;
  minAge: number | null;
  maxAge: number | null;
}

export function AgeRuleRoute() {
  const t = useT();
  const { id, ruleId } = useParams();
  const detail = useSeasonDetail(id);
  const create = useCreate<AgeRule, HttpError>();
  const update = useUpdate<AgeRule, HttpError>();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const d = detail.data;
  const editing = ruleId ? (d?.ageRules.find((r) => r.id === ruleId) ?? null) : null;
  const data: RuleData | undefined = d && (!ruleId || editing) ? { detail: d, editing } : undefined;

  const flow = useMemo(
    () =>
      defineCreateFlow<RuleValues, RuleData>({
        id: "m1.age-rule",
        resource: "age-rules",
        action: ruleId ? "edit" : "create",
        draft: false,
        tier: "drawer",
        module: "M1",
        title: editing
          ? t("console.seasons.editName", { name: editing.ageGroup })
          : t("console.seasons.newAgeRule"),
        description: t("console.seasons.agesAreWholeYearsOn"),
        submitLabel: editing ? t("console.seasons.saveRule") : t("console.seasons.addRule"),
        review: false,
        initialValues: ({ detail: det, editing: e }) => ({
          ageGroup: e?.ageGroup ?? "",
          cutoff: e?.cutoff ?? det.season.ageCutoff,
          minAge: e ? e.minAge : null,
          maxAge: e ? e.maxAge : null,
        }),
        steps: [
          {
            id: "rule",
            title: t("console.seasons.ageRule"),
            fields: () => [
              {
                name: "ageGroup",
                label: t("console.athletes.register.ageGroup"),
                kind: "text",
                required: true,
                placeholder: "U10",
              },
              {
                name: "cutoff",
                label: t("console.seasonDetail.cutOff"),
                kind: "date",
                required: true,
              },
              {
                name: "minAge",
                label: t("console.seasons.youngestOptional"),
                kind: "number",
                min: 3,
                max: 60,
              },
              {
                name: "maxAge",
                label: t("console.ops.reports.chart.oldest"),
                kind: "number",
                min: 3,
                max: 60,
                required: true,
              },
            ],
            validate: (v): Record<string, string> =>
              v.minAge !== null && v.maxAge !== null && v.minAge > v.maxAge
                ? { maxAge: t("console.seasons.oldestAtLeastYoungest") }
                : {},
            render: ({ values: v, set }) => {
              const suggestion = defaultAgeRule(v.ageGroup, v.cutoff);
              if (!suggestion || (suggestion.maxAge === v.maxAge && suggestion.minAge === v.minAge))
                return null;
              return (
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    set("minAge", suggestion.minAge);
                    set("maxAge", suggestion.maxAge);
                  }}
                >
                  {t("console.seasons.useUsualBand", {
                    group: suggestion.ageGroup,
                    min: suggestion.minAge,
                    max: suggestion.maxAge,
                  })}
                </Button>
              );
            },
          },
        ],
      }),
    [editing, ruleId, t],
  );

  return (
    <CreateFlow
      data={data}
      flow={flow}
      size="sm"
      onSubmit={async (v, ctx) => {
        const values = {
          seasonId: id as Id<"season">,
          ageGroup: v.ageGroup.trim().toUpperCase(),
          cutoff: v.cutoff,
          minAge: v.minAge,
          maxAge: v.maxAge ?? 0,
        };
        const notify = {
          type: "success" as const,
          message: t("console.seasons.ruleSaved", { group: values.ageGroup }),
        };
        if (ruleId)
          await update.mutateAsync({
            resource: "age-rules",
            id: ruleId,
            values,
            meta: { idempotencyKey },
            successNotification: () => notify,
            errorNotification: false,
          });
        else
          await create.mutateAsync({
            resource: "age-rules",
            values,
            meta: { idempotencyKey: ctx.idempotencyKey },
            successNotification: () => notify,
            errorNotification: false,
          });
      }}
    />
  );
}
