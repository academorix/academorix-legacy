import {
  checkVideoCalibration,
  VIDEO_CALIBRATION_MIN_POINTS,
  VIDEO_UPLOAD_MIMES,
  type Id,
} from "@academorix/domain";
import { isApiError, type VideoCalibrationPoint, type VideoMatchView } from "@academorix/api";
import { useFlag, useMatchCalibration, useSetMatchCalibration } from "@academorix/api/react";
import { CircleCheck, CircleExclamation, Xmark } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { formatDate, formatNumber } from "../format";
import { ErrorNote, Panel } from "../ui";
import { calibrationStatus, splitLandmarks } from "./calibration-model";

/*
 * Venue pitch calibration (`video.analysis.calibration`, AI scope wave 2). The coach opens the
 * recorded match from their own computer — it plays only in this browser tab, nothing is uploaded
 * from here — picks a landmark (corner, halfway line, centre spot, penalty spot …) and clicks where
 * it is in the picture. Four or more landmarks are saved for the venue as shares of the frame
 * (never the frame); later analyses at that venue turn positions into metres with them. Without a
 * calibration the numbers stay below the family threshold. Shown only while the flag is on (the
 * server answers not_found otherwise).
 */

/** Landmark keys with words in the catalog (VIDEO_BASE_LANDMARKS plus football's own). */
type LandmarkKey =
  | "corner_far_left"
  | "corner_far_right"
  | "corner_near_right"
  | "corner_near_left"
  | "halfway_far"
  | "halfway_near"
  | "centre_spot"
  | "penalty_spot_left"
  | "penalty_spot_right"
  | "box_left_far"
  | "box_left_near"
  | "box_right_far"
  | "box_right_near";

export function CalibrationPanel({ match: m }: { match: VideoMatchView }) {
  const on = useFlag("video.analysis.calibration") === true;
  if (!on) return null;
  return <Calibration matchId={m.id} sportKey={m.sportKey} />;
}

function Calibration({ matchId, sportKey }: { matchId: Id<"videoMatch">; sportKey: string }) {
  const t = useT();
  const q = useMatchCalibration(matchId);
  const save = useSetMatchCalibration();
  const [editing, setEditing] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [landmark, setLandmark] = useState<string | null>(null);
  const [points, setPoints] = useState<VideoCalibrationPoint[]>([]);
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // The local object URL lives only while the panel does.
  useEffect(() => () => (src ? URL.revokeObjectURL(src) : undefined), [src]);

  if (q.isError)
    return (
      <Panel title={t("console.video.calibration.title")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (q.isPending) return null;
  const d = q.data;
  const label = (key: string) => t(`console.video.calibration.landmark.${key as LandmarkKey}`);
  // The server's own rule, so the screen never says "enough" for marks the server will refuse.
  const status = calibrationStatus(
    points,
    d.landmarks,
    VIDEO_CALIBRATION_MIN_POINTS,
    points.length >= VIDEO_CALIBRATION_MIN_POINTS
      ? checkVideoCalibration(sportKey, points, d.pitch)
      : null,
  );
  const { marked, free } = splitLandmarks(d.landmarks, points);
  const atWords = (l: { xM: number; yM: number }) =>
    t("console.video.calibration.at", {
      x: formatNumber(l.xM, { maximumFractionDigits: 1 }),
      y: formatNumber(l.yM, { maximumFractionDigits: 1 }),
    });

  const mark = (e: MouseEvent<HTMLDivElement>) => {
    const el = video.current;
    if (!el || !landmark || !el.videoWidth) return;
    // The picture inside the element (object-fit: contain leaves bars on two sides).
    const box = el.getBoundingClientRect();
    const scale = Math.min(box.width / el.videoWidth, box.height / el.videoHeight);
    const w = el.videoWidth * scale;
    const h = el.videoHeight * scale;
    const u = (e.clientX - box.left - (box.width - w) / 2) / w;
    const v = (e.clientY - box.top - (box.height - h) / 2) / h;
    if (u < 0 || u > 1 || v < 0 || v > 1) return;
    setPoints((ps) => [
      ...ps.filter((p) => p.landmark !== landmark),
      { landmark, u: Math.round(u * 10000) / 10000, v: Math.round(v * 10000) / 10000 },
    ]);
    setLandmark(null);
  };

  const submit = async () => {
    try {
      await save.mutateAsync({ id: matchId, points });
      notify.success(t("console.video.calibration.saved"));
      setEditing(false);
      setPoints([]);
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.calibration.saveFailed"));
    }
  };

  return (
    <Panel
      action={
        d.calibration && !editing ? (
          <Chip color="success" size="sm" variant="soft">
            <CircleCheck aria-hidden className="size-3.5" />
            <Chip.Label>{t("console.video.calibration.setChip")}</Chip.Label>
          </Chip>
        ) : null
      }
      description={
        d.calibration
          ? t("console.video.calibration.setOn", {
              venue: d.venue,
              date: formatDate(d.calibration.setAt),
              count: d.calibration.points.length,
            })
          : t("console.video.calibration.missing", { venue: d.venue })
      }
      title={t("console.video.calibration.title")}
    >
      {!editing ? (
        <Button variant="secondary" onPress={() => setEditing(true)}>
          {d.calibration
            ? t("console.video.calibration.redo")
            : t("console.video.calibration.start")}
        </Button>
      ) : (
        <div className="space-y-4">
          <p className="type-small text-muted">{t("console.video.calibration.help")}</p>
          <input
            ref={input}
            accept={VIDEO_UPLOAD_MIMES.join(",")}
            aria-label={t("console.video.calibration.open")}
            className="sr-only"
            type="file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setSrc(URL.createObjectURL(f));
            }}
          />
          <div className="flex flex-wrap items-end gap-3">
            <Button variant="tertiary" onPress={() => input.current?.click()}>
              {t("console.video.calibration.open")}
            </Button>
            <p className="type-small text-muted">
              {src
                ? landmark
                  ? t("console.video.calibration.clickFor", { landmark: label(landmark) })
                  : t("console.video.calibration.pickFirst")
                : t("console.video.calibration.openFirst")}
            </p>
          </div>
          {src ? (
            <div className="space-y-2">
              {/* A click marks the chosen landmark; the keyboard path is the list below (remove, re-mark). */}
              <div
                aria-label={
                  landmark
                    ? t("console.video.calibration.clickFor", { landmark: label(landmark) })
                    : t("console.video.calibration.pickFirst")
                }
                className={`relative overflow-hidden rounded-md border border-separator bg-black ${landmark ? "cursor-crosshair" : ""}`}
                role="group"
                onClick={mark}
              >
                <video
                  ref={video}
                  controls={!landmark}
                  muted
                  className="aspect-video w-full object-contain"
                  src={src}
                />
                {points.map((p, i) => (
                  <span
                    key={p.landmark}
                    aria-hidden
                    className="pointer-events-none absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-accent text-[10px] font-semibold tabular-nums text-accent-foreground"
                    // rtl-physical: a point in the video picture, which never mirrors.
                    style={{ left: `${p.u * 100}%`, top: `${p.v * 100}%` }}
                  >
                    {i + 1}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          <section aria-label={t("console.video.calibration.landmarks")} className="space-y-3">
            <p className="font-medium">
              {t("console.video.calibration.progress", {
                marked: status.marked,
                needed: VIDEO_CALIBRATION_MIN_POINTS,
              })}
            </p>
            {marked.length ? (
              <div>
                <p className="type-small mb-1 text-muted">
                  {t("console.video.calibration.marked")}
                </p>
                <ul className="flex flex-col gap-1.5">
                  {marked.map(({ landmark: l, number }) => (
                    <li
                      className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${landmark === l.key ? "border-accent" : "border-border"}`}
                      key={l.key}
                    >
                      <span className="grid size-5 place-items-center rounded-full bg-accent text-[10px] font-semibold tabular-nums text-accent-foreground">
                        {number}
                      </span>
                      <button
                        className="text-start font-medium"
                        disabled={!src}
                        type="button"
                        onClick={() => setLandmark(l.key)}
                      >
                        {label(l.key)}
                      </button>
                      <span className="type-small text-muted">{atWords(l)}</span>
                      <button
                        aria-label={t("console.video.calibration.remove", {
                          landmark: label(l.key),
                        })}
                        className="ms-auto inline-flex"
                        type="button"
                        onClick={() => setPoints((ps) => ps.filter((x) => x.landmark !== l.key))}
                      >
                        <Xmark aria-hidden className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="type-small mt-1 text-muted">
                  {t("console.video.calibration.markAgain")}
                </p>
              </div>
            ) : null}
            {free.length ? (
              <div>
                <p className="type-small mb-1 text-muted">
                  {t("console.video.calibration.stillToMark")}
                  {status.marked >= VIDEO_CALIBRATION_MIN_POINTS
                    ? ` · ${t("console.video.calibration.optional")}`
                    : ""}
                </p>
                <ul className="flex flex-col gap-1.5">
                  {free.map((l) => (
                    <li key={l.key}>
                      <button
                        className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-start ${landmark === l.key ? "border-accent" : "border-border"}`}
                        disabled={!src}
                        type="button"
                        onClick={() => setLandmark(l.key)}
                      >
                        <span className="font-medium">{label(l.key)}</span>
                        <span className="type-small ms-auto text-muted">{atWords(l)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p aria-live="polite" className="type-small flex items-start gap-1.5">
              {status.enough ? (
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
              ) : (
                <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
              )}
              <span>
                {status.onOneLine
                  ? t("console.video.calibration.onOneLine", { count: status.marked })
                  : status.enough
                    ? t("console.video.calibration.enough", { count: status.marked })
                    : t("console.video.calibration.needMore", { count: status.needed })}
              </span>
            </p>
            <p className="type-small text-muted">
              {t("console.video.calibration.laterMatches", { venue: d.venue })}
            </p>
            <p className="type-small text-muted">{t("console.video.calibration.localOnly")}</p>
          </section>
          <div className="flex justify-end gap-2">
            <Button
              variant="tertiary"
              onPress={() => {
                setEditing(false);
                setPoints([]);
              }}
            >
              {t("console.video.calibration.cancel")}
            </Button>
            <Button
              isDisabled={!status.enough}
              isPending={save.isPending}
              variant="secondary"
              onPress={() => void submit()}
            >
              {t("console.video.calibration.save", { count: points.length })}
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}
