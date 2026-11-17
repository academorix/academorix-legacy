import { EmptyState } from "@/components/platform/empty-state";
import type { CurriculumView } from "@academorix/api";
import {
  useArchiveStudioCurriculum,
  usePlanFromCurriculumUnit,
  useSaveStudioCurriculum,
  useStudioCurricula,
  useStudioCurriculum,
  useStudioDrills,
  useStudioTeams,
} from "@academorix/api/react";
import {
  CURRICULUM_MAX_UNIT_DRILLS,
  CURRICULUM_MAX_UNITS,
  DRILL_CATEGORY_LABEL,
  sport,
  type CurriculumStatus,
  type CurriculumUnit,
  type Id,
  type SportKey,
} from "@academorix/domain";
import { ArrowDown, ArrowUp, Pencil, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useLeaveGuard } from "@/components/dashboard/drawer";
import { ALL, FilterSelect } from "@/components/dashboard/filters";
import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { notify } from "@/components/platform/notify";
import { ErrorNote, PageHeader, RowsSkeleton } from "@/components/dashboard/ui";
import { useHolds } from "@/lib/access";
import { useT } from "@/lib/i18n";

import {
  minutesLabel,
  SelectInput,
  StudioNav,
  TextArea,
  TextInput,
  toastError,
} from "./studio-kit";

/*
 * /development/curricula — Curricula (row 2.34): the academy's ordered teaching programme for a
 * sport (optionally a level and an age group), as units of drills from the drill library. Every
 * coach reads published ones and turns a unit into a session plan for a team they plan for;
 * academy editors (`studio.academy.edit`, server-checked: `canEdit`) write them.
 */

type Draft = {
  id?: Id<"curriculum">;
  version?: number;
  sportKey: SportKey;
  title: string;
  level: string;
  ageGroup: string;
  status: CurriculumStatus;
  summary: string;
  units: CurriculumUnit[];
};

const toDraft = (c: CurriculumView): Draft => ({
  id: c.id,
  version: c.version,
  sportKey: c.sportKey,
  title: c.title,
  level: c.level,
  ageGroup: c.ageGroup,
  status: c.status,
  summary: c.content.summary,
  units: c.content.units.map((u) => ({ ...u, drills: u.drills.map((d) => ({ ...d })) })),
});

const newUnitId = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function move<T>(xs: readonly T[], i: number, by: -1 | 1): T[] {
  const out = [...xs];
  const j = i + by;
  if (j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

export function CurriculaRoute() {
  const t = useT();
  const holds = useHolds();
  const teams = useStudioTeams();
  const sports = useMemo(
    () => [...new Set((teams.data ?? []).map((tm) => tm.sportKey))],
    [teams.data],
  );
  const [sportKey, setSportKey] = useState(ALL);
  const list = useStudioCurricula(
    sportKey === ALL ? undefined : { sportKey: sportKey as SportKey },
  );
  const [openId, setOpenId] = useState<Id<"curriculum"> | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const leave = useLeaveGuard(editing !== null);
  // Who may write is the server's answer (`canEdit` on each curriculum); the button only hides.
  const mayCreate = holds("studio.academy.edit");

  const startNew = () =>
    setEditing({
      sportKey: (sportKey !== ALL ? sportKey : (sports[0] ?? "football")) as SportKey,
      title: "",
      level: "",
      ageGroup: "",
      status: "draft",
      summary: "",
      units: [{ id: newUnitId(), title: "", focus: "", drills: [] }],
    });

  return (
    <div className="space-y-5">
      <title>{t("console.curricula.documentTitle")}</title>
      <PageHeader
        actions={
          mayCreate ? (
            <Button size="sm" onPress={() => leave.guard(startNew)}>
              <Plus aria-hidden className="size-4" /> {t("console.curricula.new")}
            </Button>
          ) : undefined
        }
        description={t("console.curricula.description")}
        title={t("console.curricula.title")}
      />
      <StudioNav />
      <FilterSelect
        allLabel={t("console.curricula.allSports")}
        label={t("console.curricula.sport")}
        options={sports.map((k) => ({ id: k, label: sport(k).name }))}
        value={sportKey}
        onChange={setSportKey}
      />
      {editing ? (
        <CurriculumEditor
          draft={editing}
          onCancel={() => setEditing(null)}
          onSaved={(c) => {
            setEditing(null);
            setOpenId(c.id);
          }}
        />
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section aria-label={t("console.curricula.listLabel")} className="space-y-2">
          {list.isError ? (
            <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
          ) : list.isPending ? (
            <RowsSkeleton label={t("console.curricula.loading")} rows={4} />
          ) : list.data.length === 0 ? (
            <Card>
              <EmptyState
                pictogram="class"
                title={t("console.curricula.empty")}
                why={
                  mayCreate
                    ? t("console.curricula.emptyWhyEditor")
                    : t("console.curricula.emptyWhy")
                }
              />
            </Card>
          ) : (
            list.data.map((c) => (
              <Card key={c.id} className="p-0">
                <button
                  aria-pressed={openId === c.id}
                  className="w-full rounded-control p-4 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus data-[open=true]:bg-surface-secondary"
                  data-open={openId === c.id}
                  type="button"
                  onClick={() => setOpenId(c.id)}
                >
                  <span className="flex items-center gap-2 font-semibold">
                    {c.title}
                    {c.status === "draft" ? (
                      <Chip size="sm" variant="soft">
                        <Chip.Label>{t("console.curricula.status.draft")}</Chip.Label>
                      </Chip>
                    ) : null}
                  </span>
                  <span className="type-small block text-muted">
                    {[sport(c.sportKey).name, c.level || null, c.ageGroup || null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="type-small block text-muted tabular-nums">
                    {t("console.curricula.counts", {
                      units: c.units,
                      drills: c.drillCount,
                      minutes: minutesLabel(c.minutes),
                    })}
                  </span>
                </button>
              </Card>
            ))
          )}
        </section>
        {openId ? (
          <CurriculumDetail
            id={openId}
            onEdit={(c) => leave.guard(() => setEditing(toDraft(c)))}
            onArchived={() => setOpenId(null)}
          />
        ) : (
          <Card className="hidden p-6 lg:block">
            <p className="type-small text-muted">{t("console.curricula.pick")}</p>
          </Card>
        )}
      </div>
    </div>
  );
}

// --- read + plan from a unit ---------------------------------------------------------------------

function CurriculumDetail({
  id,
  onEdit,
  onArchived,
}: {
  id: Id<"curriculum">;
  onEdit: (c: CurriculumView) => void;
  onArchived: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const q = useStudioCurriculum(id);
  const teams = useStudioTeams();
  const plan = usePlanFromCurriculumUnit();
  const archive = useArchiveStudioCurriculum();
  const [teamId, setTeamId] = useState<string>("personal");
  const [archiving, setArchiving] = useState(false);

  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <RowsSkeleton label={t("console.curricula.loading")} rows={6} />;
  const c = q.data;
  const library = new Map(c.library.map((d) => [d.id as string, d]));
  const teamOptions = [
    { id: "personal", label: t("console.curricula.personalPlan") },
    ...(teams.data ?? [])
      .filter((tm) => tm.canEdit && tm.sportKey === c.sportKey)
      .map((tm) => ({ id: tm.id as string, label: tm.name })),
  ];

  const makePlan = (unitId: string) =>
    plan.mutate(
      {
        id: c.id,
        unitId,
        teamId: teamId === "personal" ? null : (teamId as Id<"team">),
      },
      {
        onSuccess: (p) => {
          notify.success(t("console.curricula.planMade", { title: p.title }));
          void navigate(`/studio/plans/${p.id}`);
        },
        onError: (e) => toastError(t("console.curricula.planFailed"), e),
      },
    );

  return (
    <Card className="space-y-5 p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="type-h3">{c.title}</h2>
          <p className="type-small text-muted">
            {[sport(c.sportKey).name, c.level || null, c.ageGroup || null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {c.content.summary ? <p className="type-small mt-2">{c.content.summary}</p> : null}
        </div>
        {c.canEdit ? (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onPress={() => onEdit(c)}>
              <Pencil aria-hidden className="size-4" /> {t("console.curricula.edit")}
            </Button>
            <Button size="sm" variant="danger-soft" onPress={() => setArchiving(true)}>
              {t("console.curricula.archive")}
            </Button>
          </div>
        ) : null}
      </header>
      <div className="max-w-xs">
        <SelectInput
          label={t("console.curricula.planFor")}
          options={teamOptions}
          value={teamId}
          onChange={setTeamId}
        />
      </div>
      <ol className="space-y-3">
        {c.content.units.map((u, i) => {
          const totals = c.totals.find((x) => x.unitId === u.id);
          return (
            <li key={u.id} className="rounded-surface border border-default p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {t("console.curricula.unitHeading", { n: i + 1, title: u.title })}
                  </p>
                  {u.focus ? <p className="type-small text-muted">{u.focus}</p> : null}
                  <p className="type-small text-muted tabular-nums">
                    {t("console.curricula.unitTotals", {
                      drills: totals?.drills ?? u.drills.length,
                      minutes: minutesLabel(totals?.minutes ?? 0),
                    })}
                  </p>
                </div>
                <Button
                  aria-label={t("console.curricula.makePlanFor", { unit: u.title })}
                  isDisabled={u.drills.length === 0}
                  isPending={plan.isPending && plan.variables?.unitId === u.id}
                  size="sm"
                  onPress={() => makePlan(u.id)}
                >
                  {t("console.curricula.makePlan")}
                </Button>
              </div>
              <ol className="mt-3 space-y-1">
                {u.drills.map((d, j) => {
                  const info = library.get(d.drillId);
                  return (
                    <li key={`${d.drillId}-${j}`} className="type-small flex justify-between gap-2">
                      <span>
                        {j + 1}. {info ? info.title : t("console.curricula.drillGone")}
                        {info ? (
                          <span className="ms-2 text-muted">
                            {DRILL_CATEGORY_LABEL[info.category]}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-muted tabular-nums">
                        {minutesLabel(d.durationMin ?? info?.durationMin ?? 0)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </li>
          );
        })}
      </ol>
      <ConfirmDialog
        isOpen={archiving}
        spec={{
          title: t("console.curricula.archiveTitle", { title: c.title }),
          body: t("console.curricula.archiveBody"),
          confirmLabel: t("console.curricula.archive"),
        }}
        onConfirm={async () => {
          try {
            await archive.mutateAsync({ id: c.id });
            notify.success(t("console.curricula.archived"));
            onArchived();
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setArchiving}
      />
    </Card>
  );
}

// --- editor --------------------------------------------------------------------------------------

function CurriculumEditor({
  draft,
  onCancel,
  onSaved,
}: {
  draft: Draft;
  onCancel: () => void;
  onSaved: (c: CurriculumView) => void;
}) {
  const t = useT();
  const teams = useStudioTeams();
  const [d, setD] = useState<Draft>(draft);
  const drills = useStudioDrills({ sportKey: d.sportKey });
  const save = useSaveStudioCurriculum();
  const sports = useMemo(
    () => [...new Set([d.sportKey, ...(teams.data ?? []).map((tm) => tm.sportKey)])],
    [teams.data, d.sportKey],
  );
  const drillOptions = (drills.data ?? []).map((x) => ({
    id: x.id as string,
    label: `${x.title} · ${minutesLabel(x.durationMin)}`,
  }));
  const titleOf = (id: string) => drills.data?.find((x) => x.id === id)?.title ?? id;

  const setUnit = (i: number, patch: Partial<CurriculumUnit>) =>
    setD((x) => ({ ...x, units: x.units.map((u, k) => (k === i ? { ...u, ...patch } : u)) }));

  const submit = () =>
    save.mutate(
      {
        ...(d.id ? { id: d.id, version: d.version } : {}),
        sportKey: d.sportKey,
        title: d.title,
        level: d.level,
        ageGroup: d.ageGroup,
        status: d.status,
        summary: d.summary,
        units: d.units,
      },
      {
        onSuccess: (c) => {
          notify.success(t("console.curricula.saved", { title: c.title }));
          onSaved(c);
        },
        onError: (e) => toastError(t("console.curricula.saveFailed"), e),
      },
    );

  return (
    <Card className="space-y-4 p-5">
      <h2 className="type-h3">
        {d.id ? t("console.curricula.editTitle") : t("console.curricula.newTitle")}
      </h2>
      <div className="grid gap-3 md:grid-cols-2">
        <TextInput
          label={t("console.curricula.name")}
          maxLength={80}
          value={d.title}
          onChange={(v) => setD({ ...d, title: v })}
        />
        <SelectInput
          disabled={!!d.id}
          label={t("console.curricula.sport")}
          options={sports.map((k) => ({ id: k, label: sport(k).name }))}
          value={d.sportKey}
          onChange={(v) =>
            setD({
              ...d,
              sportKey: v as SportKey,
              units: d.units.map((u) => ({ ...u, drills: [] })),
            })
          }
        />
        <TextInput
          label={t("console.curricula.level")}
          maxLength={40}
          placeholder={t("console.curricula.anyLevel")}
          value={d.level}
          onChange={(v) => setD({ ...d, level: v })}
        />
        <TextInput
          label={t("console.curricula.ageGroup")}
          maxLength={12}
          placeholder={t("console.curricula.anyAge")}
          value={d.ageGroup}
          onChange={(v) => setD({ ...d, ageGroup: v })}
        />
        <SelectInput
          label={t("console.curricula.statusLabel")}
          options={[
            { id: "draft", label: t("console.curricula.status.draft") },
            { id: "published", label: t("console.curricula.status.published") },
          ]}
          value={d.status}
          onChange={(v) => setD({ ...d, status: v as CurriculumStatus })}
        />
      </div>
      <TextArea
        label={t("console.curricula.summary")}
        maxLength={500}
        rows={2}
        value={d.summary}
        onChange={(v) => setD({ ...d, summary: v })}
      />
      <ol className="space-y-3">
        {d.units.map((u, i) => (
          <li key={u.id} className="space-y-3 rounded-surface border border-default p-4">
            <div className="flex flex-wrap items-end gap-2">
              <TextInput
                className="min-w-48 flex-1"
                label={t("console.curricula.unitName", { n: i + 1 })}
                maxLength={80}
                value={u.title}
                onChange={(v) => setUnit(i, { title: v })}
              />
              <Button
                isIconOnly
                aria-label={t("console.curricula.moveUp", { n: i + 1 })}
                isDisabled={i === 0}
                size="sm"
                variant="tertiary"
                onPress={() => setD({ ...d, units: move(d.units, i, -1) })}
              >
                <ArrowUp aria-hidden className="size-4" />
              </Button>
              <Button
                isIconOnly
                aria-label={t("console.curricula.moveDown", { n: i + 1 })}
                isDisabled={i === d.units.length - 1}
                size="sm"
                variant="tertiary"
                onPress={() => setD({ ...d, units: move(d.units, i, 1) })}
              >
                <ArrowDown aria-hidden className="size-4" />
              </Button>
              <Button
                isIconOnly
                aria-label={t("console.curricula.removeUnit", { n: i + 1 })}
                isDisabled={d.units.length === 1}
                size="sm"
                variant="danger-soft"
                onPress={() => setD({ ...d, units: d.units.filter((_, k) => k !== i) })}
              >
                <TrashBin aria-hidden className="size-4" />
              </Button>
            </div>
            <TextArea
              label={t("console.curricula.focus")}
              maxLength={300}
              rows={2}
              value={u.focus}
              onChange={(v) => setUnit(i, { focus: v })}
            />
            <ol className="space-y-1">
              {u.drills.map((x, j) => (
                <li key={`${x.drillId}-${j}`} className="flex items-center justify-between gap-2">
                  <span className="type-small">
                    {j + 1}. {titleOf(x.drillId)}
                  </span>
                  <span className="flex gap-1">
                    <Button
                      isIconOnly
                      aria-label={t("console.curricula.drillUp", { title: titleOf(x.drillId) })}
                      isDisabled={j === 0}
                      size="sm"
                      variant="tertiary"
                      onPress={() => setUnit(i, { drills: move(u.drills, j, -1) })}
                    >
                      <ArrowUp aria-hidden className="size-4" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={t("console.curricula.drillDown", { title: titleOf(x.drillId) })}
                      isDisabled={j === u.drills.length - 1}
                      size="sm"
                      variant="tertiary"
                      onPress={() => setUnit(i, { drills: move(u.drills, j, 1) })}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={t("console.curricula.drillRemove", { title: titleOf(x.drillId) })}
                      size="sm"
                      variant="danger-soft"
                      onPress={() => setUnit(i, { drills: u.drills.filter((_, k) => k !== j) })}
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  </span>
                </li>
              ))}
            </ol>
            {u.drills.length < CURRICULUM_MAX_UNIT_DRILLS ? (
              drills.isError ? (
                <ErrorNote error={drills.error} onRetry={() => void drills.refetch()} />
              ) : drillOptions.length === 0 ? (
                <p className="type-small text-muted">{t("console.curricula.noDrills")}</p>
              ) : (
                <SelectInput
                  label={t("console.curricula.addDrill")}
                  options={[{ id: "", label: t("console.curricula.pickDrill") }, ...drillOptions]}
                  value=""
                  onChange={(v) =>
                    v &&
                    setUnit(i, {
                      drills: [...u.drills, { drillId: v, durationMin: null, notes: null }],
                    })
                  }
                />
              )
            ) : null}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          isDisabled={d.units.length >= CURRICULUM_MAX_UNITS}
          size="sm"
          variant="secondary"
          onPress={() =>
            setD({
              ...d,
              units: [...d.units, { id: newUnitId(), title: "", focus: "", drills: [] }],
            })
          }
        >
          <Plus aria-hidden className="size-4" /> {t("console.curricula.addUnit")}
        </Button>
        <span className="flex gap-2">
          <Button size="sm" variant="tertiary" onPress={onCancel}>
            {t("console.curricula.cancel")}
          </Button>
          <Button isPending={save.isPending} size="sm" onPress={submit}>
            {t("console.curricula.save")}
          </Button>
        </span>
      </div>
    </Card>
  );
}
