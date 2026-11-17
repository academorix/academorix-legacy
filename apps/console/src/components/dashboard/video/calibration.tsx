import { VIDEO_CALIBRATION_MIN_POINTS, VIDEO_UPLOAD_MIMES, type Id } from "@academorix/domain";
import { isApiError, type VideoCalibrationPoint, type VideoMatchView } from "@academorix/api";
import { useFlag, useMatchCalibration, useSetMatchCalibration } from "@academorix/api/react";
import { CircleCheck, Xmark } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { formatDate, formatNumber } from "../format";
import { SelectField } from "../pickers/select-field";
import { ErrorNote, Panel } from "../ui";
import { Mark } from "@/components/platform/mark";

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
  return <Calibration matchId={m.id} />;
}

function Calibration({ matchId }: { matchId: Id<"videoMatch"> }) {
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
  const free = d.landmarks.filter((l) => !points.some((p) => p.landmark === l.key));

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
            <SelectField
              className="min-w-56"
              isDisabled={!src}
              label={t("console.video.calibration.pick")}
              options={free.map((l) => ({
                id: l.key,
                label: label(l.key),
                description: t("console.video.calibration.at", {
                  x: formatNumber(l.xM, { maximumFractionDigits: 1 }),
                  y: formatNumber(l.yM, { maximumFractionDigits: 1 }),
                }),
              }))}
              placeholder={t("console.video.calibration.pickPlaceholder")}
              value={landmark}
              onChange={setLandmark}
            />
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
                className={`relative overflow-hidden rounded-control border border-separator bg-black ${landmark ? "cursor-crosshair" : ""}`}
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
                {points.map((p) => (
                  <Mark
                    key={p.landmark}
                    className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 border-2 border-white bg-accent"
                    // rtl-physical: a point in the video picture, which never mirrors.
                    style={{ left: `${p.u * 100}%`, top: `${p.v * 100}%` }}
                  />
                ))}
              </div>
              <p className="type-small text-muted">
                {landmark
                  ? t("console.video.calibration.clickFor", { landmark: label(landmark) })
                  : t("console.video.calibration.pickFirst")}
              </p>
            </div>
          ) : null}
          {points.length ? (
            <ul aria-label={t("console.video.calibration.marked")} className="flex flex-wrap gap-2">
              {points.map((p) => (
                <li key={p.landmark}>
                  <Chip size="sm" variant="soft">
                    <Chip.Label>{label(p.landmark)}</Chip.Label>
                    <button
                      aria-label={t("console.video.calibration.remove", {
                        landmark: label(p.landmark),
                      })}
                      className="ms-1 inline-flex"
                      type="button"
                      onClick={() => setPoints((ps) => ps.filter((x) => x.landmark !== p.landmark))}
                    >
                      <Xmark aria-hidden className="size-3" />
                    </button>
                  </Chip>
                </li>
              ))}
            </ul>
          ) : null}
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
              isDisabled={points.length < VIDEO_CALIBRATION_MIN_POINTS}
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
