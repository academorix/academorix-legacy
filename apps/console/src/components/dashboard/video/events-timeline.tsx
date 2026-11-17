// Academorix file contract:
// Purpose: the review timeline: the run's events in time order, where the coach corrects one, removes one or adds one the run missed, before sharing.
// Boundary: standard console parts only (Panel, rows, Chip, fields, ConfirmDialog) until the VideoEvents board lands; the server decides who may and when (review only); tracks are shirt numbers, never a name or an athlete.
// Runtime: browser
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { videoClock } from "@academorix/domain";
import { isApiError, type VideoEventView, type VideoMatchView } from "@academorix/api";
import {
  useAddVideoEvent,
  useRemoveVideoEvent,
  useUpdateVideoEvent,
  useVideoEvents,
} from "@academorix/api/react";
import { Pencil, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { SelectField } from "../pickers/select-field";
import { ErrorNote, Panel } from "../ui";
import {
  checkDraft,
  countByKind,
  draftOf,
  editedCount,
  emptyDraft,
  type EventDraft,
} from "./events-model";

/*
 * Review timeline (lead's queue; board VideoEvents). In review the run's events are a draft:
 * the coach moves one in time, changes its kind or track, takes a wrong one away, adds one the run
 * missed. Only the fixture's coach, only in review: the server answers `editable` and refuses the
 * rest. Words say what happened to each event (Detected / Corrected / Added), colour never does.
 */

const KINDS = ["sprint", "pass", "shot", "possession", "press"] as const;

export function EventsTimelinePanel({ match: m }: { match: VideoMatchView }) {
  const on = m.status === "review" || m.status === "approved";
  const q = useVideoEvents(m.id, on);
  const t = useT();
  if (!on) return null;
  if (q.isError)
    return (
      <Panel title={t("console.video.events.title")}>
        <ErrorNote error={q.error} />
      </Panel>
    );
  const view = q.data;
  if (!view) return null;
  return <Timeline match={m} view={view} />;
}

function Timeline({
  match: m,
  view,
}: {
  match: VideoMatchView;
  view: NonNullable<ReturnType<typeof useVideoEvents>["data"]>;
}) {
  const t = useT();
  const add = useAddVideoEvent();
  const update = useUpdateVideoEvent();
  const remove = useRemoveVideoEvent();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof EventDraft, string>>>({});
  const [asking, setAsking] = useState<VideoEventView | null>(null);
  const kindLabel = (k: VideoEventView["kind"]) => t(`console.video.events.kind.${k}`);
  const trackLabel = (id: string | null) => {
    if (!id) return t("console.video.events.team");
    const n = view.tracks.find((x) => x.trackId === id)?.shirtNumber;
    return n == null
      ? t("console.video.events.trackUnnumbered")
      : t("console.video.events.shirt", { number: n });
  };
  const counts = countByKind(view.events);
  const edited = editedCount(view.events);

  const open = (e: VideoEventView | "new") => {
    setErrors({});
    setEditing(e === "new" ? "new" : e.id);
    setDraft(e === "new" ? emptyDraft(0, view.pitch, videoClock) : draftOf(e, videoClock));
  };
  const close = () => {
    setEditing(null);
    setDraft(null);
    setErrors({});
  };
  const save = async () => {
    if (!draft) return;
    const checked = checkDraft(draft, view);
    if (!checked.ok) {
      setErrors(
        Object.fromEntries(
          Object.entries(checked.errors).map(([k, v]) => [k, t(`console.video.events.error.${v}`)]),
        ),
      );
      return;
    }
    try {
      if (editing === "new") await add.mutateAsync({ id: m.id, ...checked.value });
      else await update.mutateAsync({ id: m.id, eventId: editing!, ...checked.value });
      notify.success(
        t(editing === "new" ? "console.video.events.added" : "console.video.events.corrected"),
      );
      close();
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.events.saveFailed"));
    }
  };
  const drop = async (e: VideoEventView) => {
    try {
      await remove.mutateAsync({ id: m.id, eventId: e.id });
      notify.success(t("console.video.events.removed"));
      setAsking(null);
    } catch (err) {
      notify.danger(isApiError(err) ? err.message : t("console.video.events.removeFailed"));
    }
  };
  const field = (k: keyof EventDraft, v: string) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const editor = draft ? (
    <li className="rounded-lg border border-border p-3" key={editing ?? "new"}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SelectField
          errorMessage={errors.kind}
          label={t("console.video.events.field.kind")}
          options={KINDS.map((k) => ({ id: k, label: kindLabel(k) }))}
          value={draft.kind}
          onChange={(v) => field("kind", String(v ?? ""))}
        />
        <TextField
          isInvalid={!!errors.clock}
          name="clock"
          value={draft.clock}
          onChange={(v) => field("clock", v)}
        >
          <Label>{t("console.video.events.field.clock")}</Label>
          <Input inputMode="numeric" />
          {errors.clock ? <p className="type-small text-danger">{errors.clock}</p> : null}
        </TextField>
        <SelectField
          label={t("console.video.events.field.track")}
          options={[
            { id: "", label: t("console.video.events.team") },
            ...view.tracks.map((x) => ({ id: x.trackId, label: trackLabel(x.trackId) })),
          ]}
          value={draft.trackId}
          onChange={(v) => field("trackId", String(v ?? ""))}
        />
        <TextField
          isInvalid={!!errors.xM}
          name="xM"
          value={draft.xM}
          onChange={(v) => field("xM", v)}
        >
          <Label>{t("console.video.events.field.x")}</Label>
          <Input inputMode="decimal" />
          {errors.xM ? <p className="type-small text-danger">{errors.xM}</p> : null}
        </TextField>
        <TextField
          isInvalid={!!errors.yM}
          name="yM"
          value={draft.yM}
          onChange={(v) => field("yM", v)}
        >
          <Label>{t("console.video.events.field.y")}</Label>
          <Input inputMode="decimal" />
          {errors.yM ? <p className="type-small text-danger">{errors.yM}</p> : null}
        </TextField>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="tertiary" onPress={close}>
          {t("console.drawer.cancel")}
        </Button>
        <Button
          isPending={add.isPending || update.isPending}
          variant="primary"
          onPress={() => void save()}
        >
          {t(editing === "new" ? "console.video.events.add" : "console.video.events.save")}
        </Button>
      </div>
    </li>
  ) : null;

  return (
    <Panel
      action={
        view.editable ? (
          <Button size="sm" variant="secondary" onPress={() => open("new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.video.events.addAction")}
          </Button>
        ) : undefined
      }
      description={
        view.editable ? t("console.video.events.help") : t("console.video.events.locked")
      }
      title={t("console.video.events.title")}
    >
      <div aria-live="polite" className="mb-3 flex flex-wrap items-center gap-2">
        {counts.map((c) => (
          <Chip key={c.kind} size="sm" variant="soft">
            <Chip.Label>{`${kindLabel(c.kind)} · ${c.count}`}</Chip.Label>
          </Chip>
        ))}
        {edited ? (
          <span className="type-small text-muted">
            {t("console.video.events.edited", { count: edited })}
          </span>
        ) : null}
      </div>
      {!view.events.length && editing !== "new" ? (
        <p className="type-small text-muted">{t("console.video.events.none")}</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {editing === "new" ? editor : null}
          {view.events.map((e) =>
            editing === e.id ? (
              editor
            ) : (
              <li
                className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border px-3 py-2"
                key={e.id}
              >
                <span className="w-16 font-medium tabular-nums">{videoClock(e.tMs)}</span>
                <span className="min-w-24 font-medium">{kindLabel(e.kind)}</span>
                <span className="type-small min-w-20 text-muted">{trackLabel(e.trackId)}</span>
                <Chip size="sm" variant={e.source === "detected" ? "soft" : "primary"}>
                  <Chip.Label>{t(`console.video.events.source.${e.source}`)}</Chip.Label>
                </Chip>
                {view.editable ? (
                  <span className="ms-auto flex gap-1">
                    <Button
                      aria-label={t("console.video.events.correctLabel", {
                        time: videoClock(e.tMs),
                      })}
                      isIconOnly
                      size="sm"
                      variant="tertiary"
                      onPress={() => open(e)}
                    >
                      <Pencil aria-hidden className="size-4" />
                    </Button>
                    <Button
                      aria-label={t("console.video.events.removeLabel", {
                        time: videoClock(e.tMs),
                      })}
                      isIconOnly
                      size="sm"
                      variant="tertiary"
                      onPress={() => setAsking(e)}
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  </span>
                ) : null}
              </li>
            ),
          )}
        </ol>
      )}
      <ConfirmDialog
        isOpen={!!asking}
        spec={{
          title: t("console.video.events.removeTitle"),
          body: t("console.video.events.removeBody"),
          confirmLabel: t("console.video.events.remove"),
        }}
        onConfirm={() => (asking ? drop(asking) : undefined)}
        onOpenChange={(o) => !o && setAsking(null)}
      />
    </Panel>
  );
}
