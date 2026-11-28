import { EmptyState } from "@/components/platform/empty-state";
import type { StudioDrillView } from "@academorix/api";
import {
  useArchiveStudioItem,
  useForkStudioDrill,
  useSaveStudioBoard,
  useSaveStudioDrill,
  useStudioBoard,
  useStudioDrills,
  useStudioTeams,
} from "@academorix/api/react";
import {
  DRILL_CATEGORIES,
  DRILL_CATEGORY_LABEL,
  DRILL_SOURCES,
  emptyBoardContent,
  INTENSITY_LABEL,
  sport,
  validateDrillDraft,
  type DrillCategory,
  type DrillSource,
  type Id,
  type IntensityLevel,
  type SportKey,
} from "@academorix/domain";
import { Copy, Pencil, Plus } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { SelectedMark } from "@/components/platform/selected-mark";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useLeaveGuard } from "@/components/dashboard/drawer";
import { ALL, FilterSelect, SearchFilter } from "@/components/dashboard/filters";
import { notify } from "@/components/platform/notify";
import { ErrorNote, PageHeader, RowsSkeleton, SkeletonBlock } from "@/components/dashboard/ui";
import { useT } from "@/lib/i18n";

import { NumberInput, SelectInput, StudioNav, TextArea, TextInput, toastError } from "./studio-kit";
import { BoardPlayer } from "./board-player";

/** Catalog key per drill source. */
const SOURCE_LABEL = {
  own: "console.studio.drills.source.own",
  academy: "console.studio.drills.source.academy",
  template: "console.studio.drills.source.template",
} as const satisfies Record<DrillSource, string>;

type Form = {
  id?: Id<"drill">;
  version?: number;
  sportKey: SportKey;
  title: string;
  category: DrillCategory;
  objective: string;
  durationMin: number;
  intensity: number;
  minPlayers: number;
  maxPlayers: number | null;
  equipment: string;
  coachingPoints: string;
  tags: string;
};

const toForm = (d: StudioDrillView): Form => ({
  id: d.id,
  version: d.version,
  sportKey: d.sportKey,
  title: d.title,
  category: d.category,
  objective: d.objective,
  durationMin: d.durationMin,
  intensity: d.intensity,
  minPlayers: d.minPlayers,
  maxPlayers: d.maxPlayers,
  equipment: d.equipment.join(", "),
  coachingPoints: d.coachingPoints.join("\n"),
  tags: d.tags.join(", "),
});

const list = (s: string, sep: RegExp) =>
  s
    .split(sep)
    .map((x) => x.trim())
    .filter(Boolean);

function DiagramPreview({ boardId, title }: { boardId: Id<"board">; title: string }) {
  const t = useT();
  const q = useStudioBoard(boardId);
  if (!q.data) return <SkeletonBlock className="aspect-[3/2] w-full rounded-surface" />;
  return q.data.content.mode === "field" ? (
    <BoardPlayer
      className="rounded-surface"
      content={q.data.content}
      label={t("console.studio.drills.diagramLabel", { title })}
    />
  ) : (
    <p className="type-small text-muted">
      {q.data.content.mode === "sets"
        ? t("console.studio.drills.setDiagram")
        : t("console.studio.drills.techniqueDiagram")}
    </p>
  );
}

function DrillEditor({
  form,
  onClose,
  onCancel,
  onDirtyChange,
}: {
  form: Form;
  /** After a successful save: closes without asking. */
  onClose: () => void;
  /** Cancel: the parent asks first when there are unsaved edits. */
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const [f, setF] = useState(form);
  const dirty = JSON.stringify(f) !== JSON.stringify(form);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSaveStudioDrill();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF({ ...f, [k]: v });
  const submit = () => {
    const draft = {
      title: f.title,
      category: f.category,
      objective: f.objective,
      durationMin: f.durationMin,
      intensity: f.intensity,
      minPlayers: f.minPlayers,
      maxPlayers: f.maxPlayers,
      equipment: list(f.equipment, /,/),
      coachingPoints: list(f.coachingPoints, /\n/),
      tags: list(f.tags, /,/),
      ageGroups: [],
    };
    const v = validateDrillDraft(draft);
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors({});
    save.mutate(
      { ...v.draft, id: f.id, version: f.version, sportKey: f.sportKey },
      {
        onSuccess: () => {
          notify.success(
            f.id ? t("console.studio.drills.saved") : t("console.studio.drills.added"),
          );
          onDirtyChange(false);
          onClose();
        },
        onError: (e) => toastError(t("console.studio.drills.saveFailed"), e),
      },
    );
  };
  const err = (k: string) =>
    errors[k] ? (
      <p className="type-small text-danger" role="alert">
        {errors[k]}
      </p>
    ) : null;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextInput
        label={t("console.studio.drills.title")}
        maxLength={80}
        value={f.title}
        onChange={(v) => set("title", v)}
      />
      {err("title")}
      <div className="grid grid-cols-2 gap-2">
        <SelectInput
          label={t("console.studio.drills.category")}
          options={DRILL_CATEGORIES.map((c) => ({ id: c, label: DRILL_CATEGORY_LABEL[c] }))}
          value={f.category}
          onChange={(v) => set("category", v)}
        />
        <SelectInput
          label={t("console.studio.drills.intensity")}
          options={([1, 2, 3, 4, 5] as const).map((i) => ({
            id: String(i),
            label: `${i} · ${INTENSITY_LABEL[i]}`,
          }))}
          value={String(f.intensity)}
          onChange={(v) => set("intensity", Number(v))}
        />
        <NumberInput
          label={t("console.studio.drills.minutes")}
          max={120}
          min={1}
          value={f.durationMin}
          onChange={(v) => set("durationMin", Math.round(v))}
        />
        <div />
        <NumberInput
          label={t("console.studio.drills.minPlayers")}
          max={60}
          min={1}
          value={f.minPlayers}
          onChange={(v) => set("minPlayers", Math.round(v))}
        />
        <NumberInput
          label={t("console.studio.drills.maxPlayers")}
          max={60}
          min={1}
          value={f.maxPlayers ?? Number.NaN}
          onChange={(v) => set("maxPlayers", v ? Math.round(v) : null)}
        />
      </div>
      {err("durationMin")}
      {err("maxPlayers")}
      <TextArea
        label={t("console.studio.drills.objective")}
        maxLength={300}
        rows={2}
        value={f.objective}
        onChange={(v) => set("objective", v)}
      />
      <TextInput
        label={t("console.studio.drills.equipmentInput")}
        value={f.equipment}
        onChange={(v) => set("equipment", v)}
      />
      <TextArea
        label={t("console.studio.drills.coachingPointsInput")}
        rows={3}
        value={f.coachingPoints}
        onChange={(v) => set("coachingPoints", v)}
      />
      <TextInput
        label={t("console.studio.drills.tagsInput")}
        value={f.tags}
        onChange={(v) => set("tags", v)}
      />
      <div className="flex gap-2">
        <Button isDisabled={save.isPending} size="sm" type="submit">
          {f.id ? t("console.studio.drills.saveDrill") : t("console.studio.drills.addDrill")}
        </Button>
        <Button size="sm" variant="tertiary" onPress={onCancel}>
          {t("console.studio.drills.cancel")}
        </Button>
      </div>
    </form>
  );
}

/** Route: /development/drills (Development › Drills & curriculum, outside the Studio) — own + academy + template drills. */
export function DrillLibraryRoute() {
  const t = useT();
  const navigate = useNavigate();
  const teams = useStudioTeams();
  const sports = useMemo(
    () => [...new Set((teams.data ?? []).map((tm) => tm.sportKey))],
    [teams.data],
  );
  const [q, setQ] = useState("");
  const [sportKey, setSportKey] = useState(ALL);
  const [category, setCategory] = useState(ALL);
  const [source, setSource] = useState(ALL);
  const drills = useStudioDrills({
    q: q || undefined,
    sportKey: sportKey === ALL ? undefined : (sportKey as SportKey),
    category: category === ALL ? undefined : (category as DrillCategory),
    source: source === ALL ? undefined : (source as DrillSource),
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Form | null>(null);
  // Cancel, picking another drill, switching the new drill's sport, leaving the page or
  // closing the tab with unsaved edits in the editor asks first.
  const [editorDirty, setEditorDirty] = useState(false);
  const leave = useLeaveGuard(editorDirty);
  const fork = useForkStudioDrill();
  const archive = useArchiveStudioItem();
  const saveBoard = useSaveStudioBoard();
  const open = drills.data?.find((d) => d.id === openId) ?? null;

  const drawDiagram = (d: StudioDrillView) => {
    const cfg = sport(d.sportKey).studio;
    saveBoard.mutate(
      {
        title: d.title,
        sportKey: d.sportKey,
        teamId: null,
        content: emptyBoardContent(cfg.mode, cfg.surfaces[0] ?? null, { title: d.title }),
        sharedWithAthletes: false,
        drillId: d.id,
      },
      {
        onSuccess: (b) => void navigate(`/studio/boards/${b.id}`),
        onError: (e) => toastError(t("console.studio.drills.diagramFailed"), e),
      },
    );
  };

  const newDrill = () =>
    setEditing({
      sportKey: (sportKey !== ALL ? sportKey : (sports[0] ?? "football")) as SportKey,
      title: "",
      category: "technical",
      objective: "",
      durationMin: 10,
      intensity: 3,
      minPlayers: 2,
      maxPlayers: null,
      equipment: "",
      coachingPoints: "",
      tags: "",
    });

  return (
    <div className="space-y-5">
      <title>{t("console.studio.drills.documentTitle")}</title>
      <PageHeader
        actions={
          <Button size="sm" onPress={() => leave.guard(newDrill)}>
            <Plus aria-hidden className="size-4" /> {t("console.studio.drills.newDrill")}
          </Button>
        }
        description={t("console.studio.drills.description")}
        title={t("console.studio.kit.drillLibrary")}
      />
      <StudioNav />
      <div className="flex flex-wrap items-end gap-3">
        <SearchFilter
          label={t("console.studio.drills.search")}
          placeholder={t("console.studio.drills.searchPlaceholder")}
          value={q}
          onChange={setQ}
        />
        <FilterSelect
          allLabel={t("console.studio.drills.allSports")}
          label={t("console.studio.drills.sport")}
          options={sports.map((s) => ({ id: s, label: sport(s).name }))}
          value={sportKey}
          onChange={setSportKey}
        />
        <FilterSelect
          allLabel={t("console.studio.drills.allCategories")}
          label={t("console.studio.drills.category")}
          options={DRILL_CATEGORIES.map((c) => ({ id: c, label: DRILL_CATEGORY_LABEL[c] }))}
          value={category}
          onChange={setCategory}
        />
        <FilterSelect
          allLabel={t("console.studio.drills.allSources")}
          label={t("console.studio.drills.source")}
          options={DRILL_SOURCES.map((s) => ({ id: s, label: t(SOURCE_LABEL[s]) }))}
          value={source}
          onChange={setSource}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          {drills.isLoading ? (
            <RowsSkeleton rows={8} />
          ) : drills.error ? (
            <ErrorNote error={drills.error} onRetry={() => void drills.refetch()} />
          ) : !drills.data?.length ? (
            <EmptyState
              title={t("console.studio.drills.noMatch")}
              why={t("console.studio.drills.noMatchBody")}
            />
          ) : (
            <ul
              aria-label={t("console.studio.plan.drills")}
              className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3"
            >
              {drills.data.map((d) => (
                <li key={d.id}>
                  <button
                    aria-pressed={openId === d.id}
                    className={clsx(
                      "flex h-full w-full flex-col gap-2 rounded-control border bg-surface p-3 text-start transition-colors",
                      openId === d.id
                        ? "border-(--lit-edge) aria-pressed:bg-accent-soft"
                        : "border-border hover:bg-surface-secondary",
                    )}
                    type="button"
                    onClick={() =>
                      leave.guard(() => {
                        setOpenId(d.id);
                        setEditing(null);
                      })
                    }
                  >
                    <span className="flex flex-wrap items-center gap-1">
                      <Chip size="sm" variant="soft">
                        <Chip.Label>{DRILL_CATEGORY_LABEL[d.category]}</Chip.Label>
                      </Chip>
                      <Chip
                        color={d.source === "own" ? "accent" : "default"}
                        size="sm"
                        variant="soft"
                      >
                        <Chip.Label>{t(SOURCE_LABEL[d.source])}</Chip.Label>
                      </Chip>
                      {d.boardId ? (
                        <span className="type-small text-muted">
                          · {t("console.studio.drills.diagram")}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex items-start justify-between gap-2">
                      <span className="font-semibold">{d.title}</span>
                      <SelectedMark className="mt-0.5" shown={openId === d.id} />
                    </span>
                    <span className="type-small line-clamp-2 text-muted">{d.objective || "—"}</span>
                    <span className="type-small mt-auto text-muted tabular-nums">
                      {sport(d.sportKey).name} · {d.durationMin} min ·{" "}
                      {INTENSITY_LABEL[d.intensity as IntensityLevel]} ·{" "}
                      {d.maxPlayers
                        ? t("console.studio.drills.playersRange", {
                            min: d.minPlayers,
                            max: d.maxPlayers,
                          })
                        : t("console.studio.drills.playersMin", { min: d.minPlayers })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <aside aria-label={t("console.studio.drills.detail")} className="min-w-0">
          {editing ? (
            <Card className="gap-3 p-4">
              <h2 className="type-h3">
                {editing.id
                  ? t("console.studio.drills.editDrill")
                  : t("console.studio.drills.newDrill")}
              </h2>
              {!editing.id ? (
                <SelectInput
                  label={t("console.studio.drills.sport")}
                  options={(sports.length ? sports : (["football"] as SportKey[])).map((s) => ({
                    id: s,
                    label: sport(s).name,
                  }))}
                  value={editing.sportKey}
                  onChange={(v) => leave.guard(() => setEditing({ ...editing, sportKey: v }))}
                />
              ) : null}
              <DrillEditor
                key={editing.id ?? `new-${editing.sportKey}`}
                form={editing}
                onCancel={() => leave.guard(() => setEditing(null))}
                onClose={() => setEditing(null)}
                onDirtyChange={setEditorDirty}
              />
            </Card>
          ) : open ? (
            <Card className="gap-3 p-4">
              <h2 className="type-h3">{open.title}</h2>
              {open.boardId ? <DiagramPreview boardId={open.boardId} title={open.title} /> : null}
              <p className="type-small">{open.objective}</p>
              {open.coachingPoints.length ? (
                <div>
                  <p className="type-label text-muted">
                    {t("console.studio.drills.coachingPoints")}
                  </p>
                  <ul className="list-disc ps-5 type-small">
                    {open.coachingPoints.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {open.equipment.length ? (
                <p className="type-small text-muted">
                  {t("console.studio.drills.equipmentList", { list: open.equipment.join(", ") })}
                </p>
              ) : null}
              {open.tags.length ? (
                <p className="type-small text-muted">
                  {t("console.studio.drills.tagsList", { list: open.tags.join(", ") })}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {open.canEdit ? (
                  <>
                    <Button size="sm" variant="secondary" onPress={() => setEditing(toForm(open))}>
                      <Pencil aria-hidden className="size-4" /> {t("console.studio.drills.edit")}
                    </Button>
                    {open.boardId ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void navigate(`/studio/boards/${open.boardId}`)}
                      >
                        {t("console.studio.drills.editDiagram")}
                      </Button>
                    ) : (
                      <Button
                        isDisabled={saveBoard.isPending}
                        size="sm"
                        variant="secondary"
                        onPress={() => drawDiagram(open)}
                      >
                        {t("console.studio.drills.drawDiagram")}
                      </Button>
                    )}
                    <Button
                      isPending={archive.isPending}
                      size="sm"
                      variant="danger-soft"
                      onPress={() =>
                        archive.mutate(
                          { kind: "drill", id: open.id },
                          {
                            onSuccess: () => {
                              setOpenId(null);
                              notify.success(t("console.studio.drills.archived"));
                            },
                            onError: (e) => toastError(t("console.studio.common.archiveFailed"), e),
                          },
                        )
                      }
                    >
                      {t("console.studio.common.archive")}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      isDisabled={fork.isPending}
                      size="sm"
                      onPress={() =>
                        fork.mutate(
                          { id: open.id },
                          {
                            onSuccess: (d) => {
                              setOpenId(d.id);
                              notify.success(t("console.studio.drills.copied"));
                            },
                            onError: (e) => toastError(t("console.studio.drills.copyFailed"), e),
                          },
                        )
                      }
                    >
                      <Copy aria-hidden className="size-4" />{" "}
                      {t("console.studio.drills.copyToMine")}
                    </Button>
                    {open.boardId ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void navigate(`/studio/boards/${open.boardId}`)}
                      >
                        {t("console.studio.drills.viewDiagram")}
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </Card>
          ) : (
            <EmptyState
              title={t("console.studio.drills.pickDrill")}
              why={t("console.studio.drills.pickDrillBody")}
            />
          )}
        </aside>
      </div>
      {leave.prompt}
    </div>
  );
}
