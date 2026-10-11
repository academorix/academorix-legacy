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
  const seasons = useSeasonList();
  const sports = useSportList();
  const create = useCreate<Season & { id: string }, HttpError>();
  const { open } = useNotification();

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
      flow={seasonFlow}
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
        open?.({ type: "success", message: `${season.name} created — it starts as upcoming` });
        return { to: `/seasons/${season.id}` };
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
        title: editing ? `Edit ${editing.name}` : "New registration window",
        submitLabel: editing ? "Save window" : "Add window",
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
            title: "Window",
            fields: ({ detail: det, sports: sp }) => [
              {
                name: "name",
                label: "Name",
                kind: "text",
                required: true,
                placeholder: "Early bird",
                wide: true,
              },
              {
                name: "kind",
                label: "Admits into",
                kind: "select",
                required: true,
                options: [
                  { id: "season", label: "Whole season" },
                  { id: "programme", label: "One sport" },
                  ...(det.teams.length ? [{ id: "team", label: "One team" }] : []),
                ],
              },
              {
                name: "sportKey",
                label: "Sport",
                kind: "select",
                required: true,
                options: sp.map((k) => ({ id: k, label: sport(k).name })),
                hidden: (v) => v.kind !== "programme",
              },
              {
                name: "teamId",
                label: "Team",
                kind: "select",
                required: true,
                options: det.teams.map((t) => ({ id: t.team.id, label: t.team.name })),
                teams: det.teams.map((t) => ({
                  id: t.team.id,
                  name: t.team.name,
                  sportKey: t.team.sportKey,
                  ageGroup: t.team.ageGroup,
                })),
                hidden: (v) => v.kind !== "team",
              },
              { name: "opensAt", label: "Opens", kind: "datetime", required: true },
              { name: "closesAt", label: "Closes", kind: "datetime", required: true },
              {
                name: "capacity",
                label: "Places",
                kind: "number",
                min: 1,
                description: "Empty = uncapped.",
              },
            ],
            validate: (v): Record<string, string> =>
              v.closesAt && v.opensAt && v.closesAt <= v.opensAt
                ? { closesAt: "Must close after it opens." }
                : {},
          },
        ],
      }),
    [editing, windowId],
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
          ? `${editing.registered} registrations taken so far.`
          : d
            ? `Registration for ${d.season.name}.`
            : undefined
      }
      onSubmit={async (v, ctx) => {
        const notify = { type: "success" as const, message: `${v.name.trim()} saved` };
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
        title: editing ? `Edit ${editing.ageGroup}` : "New age rule",
        description: "Ages are whole years on the cut-off date, inclusive.",
        submitLabel: editing ? "Save rule" : "Add rule",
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
            title: "Age rule",
            fields: () => [
              {
                name: "ageGroup",
                label: "Age group",
                kind: "text",
                required: true,
                placeholder: "U10",
              },
              { name: "cutoff", label: "Cut-off", kind: "date", required: true },
              { name: "minAge", label: "Youngest (optional)", kind: "number", min: 3, max: 60 },
              { name: "maxAge", label: "Oldest", kind: "number", min: 3, max: 60, required: true },
            ],
            validate: (v): Record<string, string> =>
              v.minAge !== null && v.maxAge !== null && v.minAge > v.maxAge
                ? { maxAge: "Oldest must be at least the youngest." }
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
                  Use the usual {suggestion.ageGroup} band ({suggestion.minAge}–{suggestion.maxAge})
                </Button>
              );
            },
          },
        ],
      }),
    [editing, ruleId],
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
        const notify = { type: "success" as const, message: `${values.ageGroup} rule saved` };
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
