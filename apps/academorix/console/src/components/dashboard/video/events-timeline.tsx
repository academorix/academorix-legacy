// Academorix file contract:
// Purpose: the Events tab of a match video: the run's events on a timeline with marks, a list with the player and the confidence, and where the coach corrects, removes (with Undo) or adds an event before sharing.
// Boundary: follows the VideoEvents board on standard console parts; the video itself is the Moment panel's player (their own copy, in this browser) reached through the jump channel; the server decides who may and when (review only); a player's name shows only for a linked, consented player, never an athlete id.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import {
  VIDEO_EVENT_KINDS,
  videoClock,
  videoEventNeedsCheck,
  videoNeedsCoachConfirm,
  type VideoEventKind,
} from "@academorix/domain";
import {
  isApiError,
  type VideoEventsView,
  type VideoEventView,
  type VideoMatchView,
} from "@academorix/api";
import {
  useAddVideoEvent,
  useRemoveVideoEvent,
  useRestoreVideoEvent,
  useUpdateVideoEvent,
  useVideoEvents,
} from "@academorix/api/react";
import { Check, Pencil, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, TextField } from "@heroui/react";
import { useRef, useState } from "react";
import { usePress } from "react-aria";

import { notify } from "@/components/platform/notify";
import { Notice } from "@/components/platform/notice";
import { useT } from "@/components/i18n/i18n";
import { seekVideo, useVideoTime } from "@/functions/video-seek.function";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { SelectField } from "../pickers/select-field";
import { ViewSegment } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import {
  checkDraft,
  countByKind,
  draftOf,
  editedCount,
  emptyDraft,
  playerWords,
  spotFromClick,
  type EventDraft,
} from "./events-model";

/*
 * The Events tab (board VideoEvents). In review the run's events are a draft: the coach corrects
 * one (kind, player, time, spot), removes one that was not real (it stays 30 days, so Undo works),
 * adds one the run missed. Only the fixture's coach, only in review: the server answers `editable`
 * and refuses the rest. Words say what happened to each event (You corrected / You added / Not
 * shared), colour never does. Positions only, never an image.
 *
 * Goals and saves (G-10) are guesses from the ball's path at the goal: a detected one says "Needs
 * your check" and has a Confirm button (a correction that keeps its kind; the server sets
 * confidence 1). Only confirmed or added ones count for the player when the review is shared.
 */

const KINDS = VIDEO_EVENT_KINDS;
type Kind = VideoEventKind;

export function EventsTimelinePanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const on = m.status === "review" || m.status === "approved";
  const q = useVideoEvents(m.id, on);
  if (m.status === "processing")
    return (
      <Panel title={t("console.video.events.title")}>
        <p aria-live="polite" className="type-small text-muted">
          {t("console.video.events.finding")}
        </p>
      </Panel>
    );
  if (!on) return null;
  if (q.isPending)
    return (
      <Panel title={t("console.video.events.title")}>
        <RowsSkeleton label={t("console.video.events.loading")} rows={4} />
      </Panel>
    );
  if (q.isError)
    return (
      <Panel title={t("console.video.events.title")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  return q.data ? <Timeline match={m} view={q.data} /> : null;
}

/** The pitch seen from above, length along x: a click names a spot, a dot shows one. */
function PitchPlan({
  pitch,
  spot,
  onPick,
  label,
}: {
  pitch: { lengthM: number; widthM: number };
  spot: { xM: number; yM: number } | null;
  onPick: (s: { xM: number; yM: number }) => void;
  label: string;
}) {
  const box = useRef<SVGSVGElement>(null);
  // React Aria's press (ui.md: the shared pressable's hooks): `x` / `y` are relative to the pitch.
  // Only a pointer names a spot; the keyboard path is the event's own fields.
  const { pressProps } = usePress({
    onPress: (e) => {
      const r = box.current?.getBoundingClientRect();
      if (!r || e.pointerType === "keyboard" || e.pointerType === "virtual") return;
      onPick(spotFromClick({ x: e.x, y: e.y, width: r.width, height: r.height }, pitch));
    },
  });
  const { lengthM: L, widthM: W } = pitch;
  const line = { stroke: "currentColor", strokeOpacity: 0.4, strokeWidth: 0.4, fill: "none" };
  // The pitch is a place, not text: it is drawn left to right in Arabic too.
  return (
    <div dir="ltr">
      <svg
        ref={box}
        aria-label={label}
        className="h-auto w-full max-w-md cursor-crosshair rounded-control bg-surface-secondary"
        role="img"
        viewBox={`0 0 ${L} ${W}`}
        {...pressProps}
      >
        <rect height={W - 1} width={L - 1} x={0.5} y={0.5} {...line} />
        <line x1={L / 2} x2={L / 2} y1={0.5} y2={W - 0.5} {...line} />
        <circle cx={L / 2} cy={W / 2} r={Math.min(L, W) / 8} {...line} />
        {spot ? (
          <circle cx={spot.xM} cy={spot.yM} fill="currentColor" r={Math.min(L, W) / 40 + 0.6} />
        ) : null}
      </svg>
    </div>
  );
}

function Timeline({ match: m, view }: { match: VideoMatchView; view: VideoEventsView }) {
  const t = useT();
  const add = useAddVideoEvent();
  const update = useUpdateVideoEvent();
  const remove = useRemoveVideoEvent();
  const restore = useRestoreVideoEvent();
  const videoNow = useVideoTime();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof EventDraft, string>>>({});
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<VideoEventView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<Kind | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const kindLabel = (k: Kind) => t(`console.video.events.kind.${k}`);
  const who = (id: string | null) => {
    const w = playerWords(id, view.tracks);
    if (!w.linked) return t("console.video.events.noPlayer");
    const shirt = w.shirt == null ? null : t("console.video.events.shirt", { number: w.shirt });
    return [shirt, w.name].filter(Boolean).join(" ") || t("console.video.events.trackUnnumbered");
  };
  const counts = countByKind(view.events);
  const shown = filter ? view.events.filter((e) => e.kind === filter) : view.events;
  const picked = view.events.find((e) => e.id === selected) ?? null;
  const NEW = "new";

  const open = (e: VideoEventView | typeof NEW) => {
    setErrors({});
    setFailed(false);
    setEditing(e === NEW ? NEW : e.id);
    setDraft(e === NEW ? emptyDraft(videoNow ?? 0, videoClock) : draftOf(e, videoClock));
  };
  const close = () => {
    setEditing(null);
    setDraft(null);
    setErrors({});
    setFailed(false);
  };
  const field = (k: keyof EventDraft, v: string) => setDraft((d) => (d ? { ...d, [k]: v } : d));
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
      if (editing === NEW) await add.mutateAsync({ id: m.id, ...checked.value });
      else await update.mutateAsync({ id: m.id, eventId: editing!, ...checked.value });
      notify.success(
        t(editing === NEW ? "console.video.events.added" : "console.video.events.corrected"),
      );
      close();
    } catch (e) {
      setFailed(true);
      if (isApiError(e) && e.code !== "unavailable") notify.danger(e.message);
    }
  };
  // Confirming a detected goal or save is a correction that keeps its kind (events-api.ts).
  const confirm = async (e: VideoEventView) => {
    setConfirming(e.id);
    try {
      await update.mutateAsync({ id: m.id, eventId: e.id, kind: e.kind });
      notify.success(t("console.video.events.confirmed"));
    } catch (err) {
      notify.danger(isApiError(err) ? err.message : t("console.video.events.notSavedBody"));
    } finally {
      setConfirming(null);
    }
  };
  const bringBack = async (eventId: string) => {
    try {
      await restore.mutateAsync({ id: m.id, eventId });
      notify.success(t("console.video.events.restored"));
    } catch (err) {
      notify.danger(isApiError(err) ? err.message : t("console.video.events.restoreFailed"));
    }
  };
  const drop = async (e: VideoEventView) => {
    try {
      await remove.mutateAsync({ id: m.id, eventId: e.id });
      setAsking(null);
      notify.success(
        t("console.video.events.removedToast", {
          kind: kindLabel(e.kind),
          time: videoClock(e.tMs),
        }),
        {
          undo: {
            label: t("console.video.events.undoRemovalA11y"),
            onUndo: () => void bringBack(e.id),
          },
        },
      );
    } catch (err) {
      notify.danger(isApiError(err) ? err.message : t("console.video.events.removeFailed"));
    }
  };
  const jump = (e: VideoEventView) => {
    setSelected(e.id);
    seekVideo(e.tMs);
  };
  const spotOf = (d: EventDraft) =>
    d.xM.trim() !== "" &&
    d.yM.trim() !== "" &&
    Number.isFinite(Number(d.xM)) &&
    Number.isFinite(Number(d.yM))
      ? { xM: Number(d.xM), yM: Number(d.yM) }
      : null;

  const editor = draft ? (
    <li className="rounded-surface border border-border p-4" key={editing ?? NEW}>
      <p className="font-semibold">
        {t(editing === NEW ? "console.video.events.addTitle" : "console.video.events.correctTitle")}
      </p>
      <p className="type-small mb-3 text-muted">{t("console.video.events.savedWith")}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField
          errorMessage={errors.kind}
          label={t("console.video.events.field.kind")}
          options={KINDS.map((k) => ({ id: k, label: kindLabel(k) }))}
          value={draft.kind}
          onChange={(v) => field("kind", String(v ?? ""))}
        />
        <SelectField
          description={t("console.video.events.playerHint")}
          label={t("console.video.events.field.track")}
          options={[
            { id: "", label: t("console.video.events.noPlayer") },
            ...view.tracks.map((x) => ({ id: x.trackId, label: who(x.trackId) })),
          ]}
          value={draft.trackId}
          onChange={(v) => field("trackId", String(v ?? ""))}
        />
        <div className="space-y-1">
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
          {videoNow != null ? (
            <Button
              size="sm"
              variant="tertiary"
              onPress={() => field("clock", videoClock(videoNow))}
            >
              {t("console.video.events.useVideoTime", { time: videoClock(videoNow) })}
            </Button>
          ) : null}
        </div>
        <div className="space-y-2">
          <p className="type-small font-medium">
            {t("console.video.events.field.spot")}{" "}
            <span className="text-muted">{t("console.video.events.optional")}</span>
          </p>
          {view.pitch ? (
            <PitchPlan
              label={t("console.video.events.pitchPick")}
              pitch={view.pitch}
              spot={spotOf(draft)}
              onPick={(s) =>
                setDraft((d) => (d ? { ...d, xM: String(s.xM), yM: String(s.yM) } : d))
              }
            />
          ) : null}
          <p className="type-small text-muted">{t("console.video.events.spotHelp")}</p>
          {spotOf(draft) ? (
            <Button
              size="sm"
              variant="tertiary"
              onPress={() => setDraft((d) => (d ? { ...d, xM: "", yM: "" } : d))}
            >
              {t("console.video.events.clearSpot")}
            </Button>
          ) : null}
          {errors.xM || errors.yM ? (
            <p className="type-small text-danger">{errors.xM ?? errors.yM}</p>
          ) : null}
        </div>
      </div>
      {failed ? (
        <Notice className="mt-3" kind="danger" title={t("console.video.events.notSaved")}>
          {t("console.video.events.notSavedBody")}
        </Notice>
      ) : null}
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="tertiary" onPress={close}>
          {t(failed ? "console.video.events.discard" : "console.drawer.cancel")}
        </Button>
        <Button
          isPending={add.isPending || update.isPending}
          variant="primary"
          onPress={() => void save()}
        >
          {t(
            failed
              ? "console.video.events.tryAgain"
              : editing === NEW
                ? "console.video.events.add"
                : "console.video.events.save",
          )}
        </Button>
      </div>
    </li>
  ) : null;

  const filterOptions = [
    { id: "all", label: t("console.video.events.filterAll") },
    ...counts.map((c) => ({ id: c.kind, label: `${kindLabel(c.kind)} · ${c.count}` })),
  ];

  return (
    <Panel
      action={
        view.editable ? (
          <Button size="sm" variant="secondary" onPress={() => open(NEW)}>
            <Plus aria-hidden className="size-4" />
            {t("console.video.events.addAction")}
          </Button>
        ) : undefined
      }
      description={
        <span aria-live="polite">
          {t("console.video.events.summary", {
            found: view.events.length,
            changed: editedCount(view.events),
          })}
        </span>
      }
      title={t("console.video.events.title")}
    >
      {!view.editable ? (
        <p className="type-small mb-3 text-muted">{t("console.video.events.locked")}</p>
      ) : null}
      {view.events.some((e) => videoNeedsCoachConfirm(e.kind)) ? (
        <p className="type-small mb-3 text-muted">{t("console.video.events.guessHelp")}</p>
      ) : null}

      {view.events.length && view.durationS ? (
        <div className="mb-3">
          <p className="type-small mb-1 text-muted">{t("console.video.events.marksHelp")}</p>
          <div
            aria-label={t("console.video.events.marks")}
            className="relative h-8 rounded-surface bg-surface-secondary"
            dir="ltr"
            role="group"
          >
            {view.events.map((e) => (
              <Button
                key={e.id}
                isIconOnly
                aria-label={t("console.video.events.markLabel", {
                  kind: kindLabel(e.kind),
                  time: videoClock(e.tMs),
                })}
                className={`absolute top-1 h-6 w-1.5 min-w-0 rounded-control p-0 ${e.id === selected ? "bg-accent" : "bg-foreground/50"} ${filter && e.kind !== filter ? "opacity-20" : ""}`}
                size="sm"
                style={{
                  insetInlineStart: `${Math.min(99, (e.tMs / (view.durationS! * 1000)) * 100)}%`,
                }}
                variant="ghost"
                onPress={() => jump(e)}
              />
            ))}
          </div>
        </div>
      ) : null}

      {counts.length ? (
        <>
          {/* L21: a single-choice switch is the Segment while every label fits in equal parts; with
              more than four kinds it does not fit at phone width, so the same options are the
              Select there (never a sideways scroll, never a cut label). */}
          <div className={filterOptions.length > 4 ? "mb-3 hidden md:block" : "mb-3"}>
            <ViewSegment
              ariaLabel={t("console.video.events.filter")}
              options={filterOptions}
              value={filter ?? "all"}
              onChange={(v) => setFilter(v === "all" ? null : (v as Kind))}
            />
          </div>
          {filterOptions.length > 4 ? (
            <div className="mb-3 md:hidden">
              <SelectField
                label={t("console.video.events.filter")}
                options={filterOptions}
                value={filter ?? "all"}
                onChange={(v) => setFilter(!v || v === "all" ? null : (v as Kind))}
              />
            </div>
          ) : null}
        </>
      ) : null}

      {picked ? (
        <p aria-live="polite" className="type-small mb-3 text-muted">
          {picked.xM != null && picked.yM != null
            ? t("console.video.events.where", {
                x: Math.round(picked.xM),
                y: Math.round(picked.yM),
              })
            : t("console.video.events.noSpot")}
        </p>
      ) : null}

      {!view.events.length && editing !== NEW ? (
        <div className="rounded-surface border border-border p-4">
          <p className="font-semibold">{t("console.video.events.noneTitle")}</p>
          <p className="type-small text-muted">{t("console.video.events.none")}</p>
        </div>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {editing === NEW ? editor : null}
          {shown.map((e) =>
            editing === e.id ? (
              editor
            ) : (
              <li
                aria-current={e.id === selected}
                className={`group flex flex-wrap items-center gap-x-4 gap-y-1 rounded-surface border px-3 py-2 ${e.id === selected ? "border-(--lit-edge) bg-accent-soft" : "border-border"}`}
                key={e.id}
              >
                <Button
                  className="h-auto w-16 justify-start px-1 text-start font-medium tabular-nums"
                  size="sm"
                  variant="tertiary"
                  onPress={() => jump(e)}
                >
                  {videoClock(e.tMs)}
                </Button>
                <span className="min-w-24 font-medium group-aria-[current=true]:font-semibold">
                  {kindLabel(e.kind)}
                </span>
                <span className="type-small min-w-40 text-muted">{who(e.trackId)}</span>
                <span
                  aria-label={t("console.video.events.confidenceLabel", {
                    value: e.confidence.toFixed(2),
                  })}
                  className="type-small tabular-nums text-muted"
                >
                  {e.confidence.toFixed(2)}
                </span>
                {e.source !== "detected" ? (
                  <Chip size="sm" variant="primary">
                    <Chip.Label>{t(`console.video.events.source.${e.source}`)}</Chip.Label>
                  </Chip>
                ) : null}
                {view.editable && videoEventNeedsCheck(e) ? (
                  <Chip size="sm" variant="soft">
                    <Chip.Label>{t("console.video.events.needsCheck")}</Chip.Label>
                  </Chip>
                ) : null}
                {!playerWords(e.trackId, view.tracks).linked ? (
                  <Chip size="sm" variant="soft">
                    <Chip.Label>{t("console.video.events.notShared")}</Chip.Label>
                  </Chip>
                ) : null}
                {view.editable ? (
                  <span className="ms-auto flex gap-1">
                    {videoEventNeedsCheck(e) ? (
                      <Button
                        aria-label={t("console.video.events.confirmLabel", {
                          kind: kindLabel(e.kind),
                          time: videoClock(e.tMs),
                        })}
                        isPending={confirming === e.id}
                        size="sm"
                        variant="secondary"
                        onPress={() => void confirm(e)}
                      >
                        <Check aria-hidden className="size-4" />
                        {t("console.video.events.confirm")}
                      </Button>
                    ) : null}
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

      {view.editable && view.removed.length ? (
        <details className="mt-4">
          <summary className="type-small cursor-pointer text-muted">
            {t("console.video.events.removedSummary", { count: view.removed.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {view.removed.map((e) => (
              <li
                className="flex flex-wrap items-center gap-x-4 rounded-surface border border-border px-3 py-2"
                key={e.id}
              >
                <span className="w-16 tabular-nums">{videoClock(e.tMs)}</span>
                <span className="font-medium">{kindLabel(e.kind)}</span>
                <Button
                  className="ms-auto"
                  size="sm"
                  variant="tertiary"
                  onPress={() => void bringBack(e.id)}
                >
                  {t("console.video.events.undo")}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <ConfirmDialog
        isOpen={!!asking}
        spec={{
          title: asking
            ? t("console.video.events.removeTitle", {
                kind: kindLabel(asking.kind),
                time: videoClock(asking.tMs),
              })
            : "",
          body: t("console.video.events.removeBody"),
          confirmLabel: t("console.video.events.remove"),
        }}
        onConfirm={() => (asking ? drop(asking) : undefined)}
        onOpenChange={(o) => !o && setAsking(null)}
      />
    </Panel>
  );
}
