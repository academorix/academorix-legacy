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
import { Button, Card, Chip, toast } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useLeaveGuard } from "@/components/dashboard/drawer";
import { ALL, FilterSelect, SearchFilter } from "@/components/dashboard/filters";
import { EmptyNote, ErrorNote, PageHeader, RowsSkeleton } from "@/components/dashboard/ui";

import { NumberInput, SelectInput, StudioNav, TextArea, TextInput, toastError } from "./studio-kit";
import { SurfaceSvg } from "./surface-svg";

const SOURCE_LABEL: Record<DrillSource, string> = {
  own: "Mine",
  academy: "Academy",
  template: "Template",
};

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
  const q = useStudioBoard(boardId);
  if (!q.data)
    return <div className="aspect-[3/2] animate-pulse rounded-lg bg-surface-secondary" />;
  return q.data.content.mode === "field" ? (
    <SurfaceSvg className="rounded-lg" content={q.data.content} label={`Diagram: ${title}`} />
  ) : (
    <p className="type-small text-muted">
      A {q.data.content.mode === "sets" ? "set" : "technique sequence"} diagram.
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
          toast.success(f.id ? "Drill saved" : "Drill added to your library");
          onDirtyChange(false);
          onClose();
        },
        onError: (e) => toastError("Couldn't save the drill", e),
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
      <TextInput label="Title" maxLength={80} value={f.title} onChange={(v) => set("title", v)} />
      {err("title")}
      <div className="grid grid-cols-2 gap-2">
        <SelectInput
          label="Category"
          options={DRILL_CATEGORIES.map((c) => ({ id: c, label: DRILL_CATEGORY_LABEL[c] }))}
          value={f.category}
          onChange={(v) => set("category", v)}
        />
        <SelectInput
          label="Intensity"
          options={([1, 2, 3, 4, 5] as const).map((i) => ({
            id: String(i),
            label: `${i} · ${INTENSITY_LABEL[i]}`,
          }))}
          value={String(f.intensity)}
          onChange={(v) => set("intensity", Number(v))}
        />
        <NumberInput
          label="Minutes"
          max={120}
          min={1}
          value={f.durationMin}
          onChange={(v) => set("durationMin", Math.round(v))}
        />
        <div />
        <NumberInput
          label="Min players"
          max={60}
          min={1}
          value={f.minPlayers}
          onChange={(v) => set("minPlayers", Math.round(v))}
        />
        <NumberInput
          label="Max players"
          max={60}
          min={1}
          value={f.maxPlayers ?? Number.NaN}
          onChange={(v) => set("maxPlayers", v ? Math.round(v) : null)}
        />
      </div>
      {err("durationMin")}
      {err("maxPlayers")}
      <TextArea
        label="Objective"
        maxLength={300}
        rows={2}
        value={f.objective}
        onChange={(v) => set("objective", v)}
      />
      <TextInput
        label="Equipment (comma-separated)"
        value={f.equipment}
        onChange={(v) => set("equipment", v)}
      />
      <TextArea
        label="Coaching points (one per line)"
        rows={3}
        value={f.coachingPoints}
        onChange={(v) => set("coachingPoints", v)}
      />
      <TextInput label="Tags (comma-separated)" value={f.tags} onChange={(v) => set("tags", v)} />
      <div className="flex gap-2">
        <Button isDisabled={save.isPending} size="sm" type="submit">
          {f.id ? "Save drill" : "Add drill"}
        </Button>
        <Button size="sm" variant="tertiary" onPress={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Route: /studio/drills — own + academy + template drills. */
export function DrillLibraryRoute() {
  const navigate = useNavigate();
  const teams = useStudioTeams();
  const sports = useMemo(
    () => [...new Set((teams.data ?? []).map((t) => t.sportKey))],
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
        onError: (e) => toastError("Couldn't create the diagram", e),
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
      <title>Drill library · Coach Studio</title>
      <PageHeader
        actions={
          <Button size="sm" onPress={() => leave.guard(newDrill)}>
            <Plus aria-hidden className="size-4" /> New drill
          </Button>
        }
        description="Your drills, the academy's shared drills and built-in templates. Copy a template to make it yours."
        title="Drill library"
      />
      <StudioNav />
      <div className="flex flex-wrap items-end gap-3">
        <SearchFilter
          label="Search"
          placeholder="Search drills, tags, coaching points"
          value={q}
          onChange={setQ}
        />
        <FilterSelect
          allLabel="All sports"
          label="Sport"
          options={sports.map((s) => ({ id: s, label: sport(s).name }))}
          value={sportKey}
          onChange={setSportKey}
        />
        <FilterSelect
          allLabel="All categories"
          label="Category"
          options={DRILL_CATEGORIES.map((c) => ({ id: c, label: DRILL_CATEGORY_LABEL[c] }))}
          value={category}
          onChange={setCategory}
        />
        <FilterSelect
          allLabel="All sources"
          label="Source"
          options={DRILL_SOURCES.map((s) => ({ id: s, label: SOURCE_LABEL[s] }))}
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
            <EmptyNote title="No drills match">Clear a filter, or add your own drill.</EmptyNote>
          ) : (
            <ul aria-label="Drills" className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {drills.data.map((d) => (
                <li key={d.id}>
                  <button
                    aria-pressed={openId === d.id}
                    className={clsx(
                      "flex h-full w-full flex-col gap-2 rounded-xl border bg-surface p-3 text-start transition-colors",
                      openId === d.id
                        ? "border-accent"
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
                        <Chip.Label>{SOURCE_LABEL[d.source]}</Chip.Label>
                      </Chip>
                      {d.boardId ? <span className="type-small text-muted">· Diagram</span> : null}
                    </span>
                    <span className="font-semibold">{d.title}</span>
                    <span className="type-small line-clamp-2 text-muted">{d.objective || "—"}</span>
                    <span className="type-small mt-auto text-muted tabular-nums">
                      {sport(d.sportKey).name} · {d.durationMin} min ·{" "}
                      {INTENSITY_LABEL[d.intensity as IntensityLevel]} · {d.minPlayers}
                      {d.maxPlayers ? `–${d.maxPlayers}` : "+"} players
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <aside aria-label="Drill detail" className="min-w-0">
          {editing ? (
            <Card className="gap-3 p-4">
              <h2 className="type-h3">{editing.id ? "Edit drill" : "New drill"}</h2>
              {!editing.id ? (
                <SelectInput
                  label="Sport"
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
              <p className="text-sm">{open.objective}</p>
              {open.coachingPoints.length ? (
                <div>
                  <p className="type-label text-muted">Coaching points</p>
                  <ul className="list-disc ps-5 text-sm">
                    {open.coachingPoints.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {open.equipment.length ? (
                <p className="type-small text-muted">Equipment: {open.equipment.join(", ")}</p>
              ) : null}
              {open.tags.length ? (
                <p className="type-small text-muted">Tags: {open.tags.join(", ")}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {open.canEdit ? (
                  <>
                    <Button size="sm" variant="secondary" onPress={() => setEditing(toForm(open))}>
                      <Pencil aria-hidden className="size-4" /> Edit
                    </Button>
                    {open.boardId ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void navigate(`/studio/boards/${open.boardId}`)}
                      >
                        Edit diagram
                      </Button>
                    ) : (
                      <Button
                        isDisabled={saveBoard.isPending}
                        size="sm"
                        variant="secondary"
                        onPress={() => drawDiagram(open)}
                      >
                        Draw diagram
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="danger-soft"
                      onPress={() =>
                        archive.mutate(
                          { kind: "drill", id: open.id },
                          {
                            onSuccess: () => {
                              setOpenId(null);
                              toast.success("Drill archived");
                            },
                            onError: (e) => toastError("Couldn't archive", e),
                          },
                        )
                      }
                    >
                      Archive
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
                              toast.success("Copied to your drills");
                            },
                            onError: (e) => toastError("Couldn't copy the drill", e),
                          },
                        )
                      }
                    >
                      <Copy aria-hidden className="size-4" /> Copy to my drills
                    </Button>
                    {open.boardId ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void navigate(`/studio/boards/${open.boardId}`)}
                      >
                        View diagram
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </Card>
          ) : (
            <EmptyNote title="Pick a drill">
              See its diagram and coaching points, copy a template, or add it to a session plan.
            </EmptyNote>
          )}
        </aside>
      </div>
      {leave.prompt}
    </div>
  );
}
