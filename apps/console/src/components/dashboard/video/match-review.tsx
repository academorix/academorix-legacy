import {
  formationsFor,
  formatsForSport,
  planVsActual,
  sidePlayers,
  VIDEO_STAGES,
  VIDEO_MAX_UPLOAD_BYTES,
  VIDEO_UPLOAD_MIMES,
  videoMetricDisplay,
  type Id,
  type VideoMetricKey,
} from "@academorix/domain";
import {
  isApiError,
  isVideoUploadRefusal,
  newIdempotencyKey,
  type VideoIdentities,
  type VideoIdentityView,
  type VideoMatchView,
  type VideoMetricView,
  type VideoUploadStatus,
} from "@academorix/api";
import {
  useApproveMatch,
  useCreateVideoMatch,
  useFixture,
  useFlag,
  useDeleteVideoMatch,
  useMatchIdentities,
  useRetryMatchAnalysis,
  useSetTrackIdentity,
  useUploadMatchVideo,
  useVideoMatch,
  useVideoMatches,
} from "@academorix/api/react";
import { CircleCheck, CircleExclamation, Clock, ShieldCheck } from "@gravity-ui/icons";
import { Button, Chip, ProgressBar } from "@heroui/react";
import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { AiMark } from "@/components/platform/ai-mark";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { formatDate, formatNumber } from "../format";
import { SelectField } from "../pickers/select-field";
import { DetailSkeleton, ErrorNote, PageHeader, Panel } from "../ui";
import { CalibrationPanel } from "./calibration";
import { EventsTimelinePanel } from "./events-timeline";
import { AskAboutMatch, StudioMomentPanel } from "./moment";
import { PlayerStatsPanel } from "./player-stats";

/*
 * /competition/video/:fixtureId — the coach's match video review (phase 5a, ADR 0041; artboard
 * CoachReport). Upload the recorded match, follow the stages, confirm who is who ("Confirm #14 and
 * #6": shirt numbers, never faces; only players with video analysis consent can be picked), read
 * every number with its confidence, compare the plan with average positions, then "Review and
 * share". Behind `video.analysis` (the server answers not_found while it is off) and shown only to
 * the fixture's coach (the server decides; this screen only hides).
 *
 * One Volt action per view: "Review and share" (or "Start analysis" before there is a match).
 */

const pct = (n: number) => formatNumber(n, { style: "percent", maximumFractionDigits: 0 });

export function MatchReviewRoute() {
  const { fixtureId } = useParams();
  return <MatchReview fixtureId={fixtureId as Id<"fixture">} />;
}

export function MatchReview({ fixtureId }: { fixtureId: Id<"fixture"> }) {
  const t = useT();
  const on = useFlag("video.analysis") === true;
  const fixture = useFixture(on ? fixtureId : null);
  const matches = useVideoMatches(fixtureId, on);
  const matchId = matches.data?.[0]?.id;
  const match = useVideoMatch(matchId);
  const create = useCreateVideoMatch();
  // Player highlight reels (video.highlights): approved matches link to the approval queue.
  const highlightsOn = useFlag("video.highlights") === true;
  const navigate = useNavigate();

  if (!on)
    return <EmptyState title={t("console.video.off.title")} why={t("console.video.off.body")} />;
  const f = fixture.data;
  const title = t("console.video.title");
  const description = f
    ? t("console.video.subtitle", {
        team: f.team?.name ?? "",
        opponent: (f.ourSide === "home" ? f.away?.name : f.home.name) ?? "",
        date: formatDate(f.startsAt),
      })
    : undefined;

  if (matches.isError)
    return (
      <div className="space-y-6">
        <PageHeader description={description} title={title} />
        <Panel title={title}>
          <ErrorNote error={matches.error} onRetry={() => void matches.refetch()} />
        </Panel>
      </div>
    );
  if (matches.isPending || (matchId && match.isPending))
    return (
      <div className="space-y-6">
        <PageHeader description={description} title={title} />
        <DetailSkeleton label={t("console.video.loading")} rows={6} />
      </div>
    );

  const start = async () => {
    try {
      await create.mutateAsync({ fixtureId });
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.startFailed"));
    }
  };

  const m = match.data;
  return (
    <div className="space-y-6">
      <PageHeader
        description={description}
        title={title}
        actions={
          !m ? (
            <Button isPending={create.isPending} variant="primary" onPress={() => void start()}>
              {t("console.video.start")}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {m.status === "approved" && highlightsOn ? (
                <Button
                  variant="secondary"
                  onPress={() => void navigate("/competition/video/highlights")}
                >
                  {t("console.video.highlights.open")}
                </Button>
              ) : null}
              <AskAboutMatch fixtureId={fixtureId} label={description ?? title} />
            </div>
          )
        }
      />
      {!m ? (
        <Panel title={t("console.video.howTitle")}>
          <p className="type-small text-muted">{t("console.video.howBody")}</p>
        </Panel>
      ) : (
        <>
          <CalibrationPanel match={m} />
          {m.status === "awaiting_upload" ? <UploadPanel match={m} /> : null}
          {m.status === "failed" ? <RetryPanel match={m} /> : null}
          <StagesPanel match={m} />
          {m.status === "review" || m.status === "approved" ? <ReviewPanels match={m} /> : null}
          <EventsTimelinePanel match={m} />
          <StudioMomentPanel match={m} />
        </>
      )}
    </div>
  );
}

/** "3.2 GB" / "850 MB", in the member's number format. */
const sizeWords = (bytes: number) =>
  bytes >= 1024 ** 3
    ? formatNumber(bytes / 1024 ** 3, { style: "unit", unit: "gigabyte", maximumFractionDigits: 1 })
    : formatNumber(bytes / 1024 ** 2, {
        style: "unit",
        unit: "megabyte",
        maximumFractionDigits: 0,
      });

/*
 * The idempotency key of an upload stays in this browser per match and file (size and date, never
 * the name, which a coach may have given players' names), so
 * reloading the page and choosing the same file again resumes it: the server replays the request
 * and signs links for the missing parts only. Wrapped in try/catch: storage can be blocked.
 */
const uploadKeyName = (matchId: string, f: File) =>
  `academorix:video-upload:${matchId}:${f.size}:${f.lastModified}`;
function savedUploadKey(matchId: string, f: File): string {
  const name = uploadKeyName(matchId, f);
  try {
    const saved = globalThis.localStorage?.getItem(name);
    if (saved) return saved;
    const fresh = newIdempotencyKey();
    globalThis.localStorage?.setItem(name, fresh);
    return fresh;
  } catch {
    return newIdempotencyKey();
  }
}
function forgetUploadKey(matchId: string, f: File): void {
  try {
    globalThis.localStorage?.removeItem(uploadKeyName(matchId, f));
  } catch {
    // nothing to forget
  }
}

function UploadPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const upload = useUploadMatchVideo();
  const input = useRef<HTMLInputElement>(null);
  // One key per file selection: "Try again" resumes the same upload instead of starting over.
  const [attempt, setAttempt] = useState<{ file: File; key: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [status, setStatus] = useState<VideoUploadStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const run = async (file: File, key: string) => {
    setAttempt({ file, key });
    setFailed(false);
    setProgress(0);
    try {
      await upload.mutateAsync({
        id: m.id,
        file,
        idempotencyKey: key,
        onProgress: setProgress,
        onStatus: setStatus,
      });
      forgetUploadKey(m.id, file);
      setAttempt(null);
      notify.success(t("console.video.uploaded"));
    } catch (e) {
      if (isVideoUploadRefusal(e)) {
        forgetUploadKey(m.id, file);
        setAttempt(null);
        notify.danger(
          t(`console.video.upload.refused.${e.reason}`, {
            limit: sizeWords(VIDEO_MAX_UPLOAD_BYTES),
          }),
        );
      } else {
        // A server answer that resuming cannot fix (the match already has its video, the pending
        // upload was replaced elsewhere) must not keep a key that would replay it for a day; only a
        // lapse of the connection keeps the key.
        if (!isApiError(e) || e.code !== "unavailable") forgetUploadKey(m.id, file);
        setFailed(true);
        notify.danger(isApiError(e) ? e.message : t("console.video.uploadFailed"));
      }
    } finally {
      setProgress(null);
      setStatus(null);
    }
  };
  const pick = (file: File | undefined) => {
    if (!file) return;
    void run(file, savedUploadKey(m.id, file));
  };
  const again = () => {
    if (attempt) void run(attempt.file, attempt.key);
  };
  const file = attempt?.file;
  const busy = upload.isPending;
  return (
    <Panel description={t("console.video.uploadHelp")} title={t("console.video.uploadTitle")}>
      <input
        ref={input}
        accept={VIDEO_UPLOAD_MIMES.join(",")}
        aria-label={t("console.video.uploadPick")}
        className="sr-only"
        type="file"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button isDisabled={busy} variant="secondary" onPress={() => input.current?.click()}>
          {t("console.video.uploadPick")}
        </Button>
        {failed && file ? (
          <Button isDisabled={busy} variant="primary" onPress={again}>
            {t("console.video.upload.resume")}
          </Button>
        ) : null}
        {progress !== null ? (
          <ProgressBar
            aria-label={t("console.video.uploadProgress")}
            className="min-w-48 flex-1"
            value={Math.round(progress * 100)}
          >
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        ) : null}
      </div>
      {file && (busy || failed) ? (
        <p aria-live="polite" className="type-small mt-3 text-muted">
          {failed
            ? t("console.video.upload.stopped", { name: file.name })
            : status?.renewing
              ? t("console.video.upload.renewing")
              : status?.retrying
                ? t("console.video.upload.retrying")
                : t("console.video.upload.parts", {
                    name: file.name,
                    size: sizeWords(file.size),
                    done: status?.partsDone ?? 0,
                    total: status?.partsTotal ?? 0,
                    percent: Math.round((progress ?? 0) * 100),
                  })}
        </p>
      ) : null}
      <p className="type-small mt-3 flex items-center gap-1.5 text-muted">
        <ShieldCheck aria-hidden className="size-3.5" />
        {t("console.video.privacyNote")}
      </p>
    </Panel>
  );
}

/** A failed analysis: say so in words and offer one more try while the raw video is still kept. */
function RetryPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const retry = useRetryMatchAnalysis();
  const remove = useDeleteVideoMatch();
  const [asking, setAsking] = useState(false);
  const kept = m.videoState === "stored";
  // The video is gone (30 days): the way on is to delete this analysis and start a new one.
  const deleteIt = async () => {
    try {
      await remove.mutateAsync({ id: m.id });
      setAsking(false);
      notify.success(t("console.video.retry.deleted"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.retry.deleteFailed"));
    }
  };
  const again = async () => {
    try {
      await retry.mutateAsync({ id: m.id });
      notify.success(t("console.video.retry.started"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.retry.failed"));
    }
  };
  return (
    <Panel
      description={kept ? t("console.video.retry.body") : t("console.video.retry.gone")}
      title={t("console.video.retry.title")}
    >
      {kept ? (
        <Button isPending={retry.isPending} variant="primary" onPress={() => void again()}>
          {t("console.video.retry.action")}
        </Button>
      ) : (
        <Button variant="secondary" onPress={() => setAsking(true)}>
          {t("console.video.retry.delete")}
        </Button>
      )}
      <ConfirmDialog
        isOpen={asking}
        spec={{
          title: t("console.video.retry.confirmTitle"),
          body: t("console.video.retry.confirmBody"),
          confirmLabel: t("console.video.retry.delete"),
        }}
        onConfirm={() => deleteIt()}
        onOpenChange={setAsking}
      />
    </Panel>
  );
}

function StagesPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const job = m.job;
  const reached = job ? VIDEO_STAGES.indexOf(job.stage as (typeof VIDEO_STAGES)[number]) : -1;
  return (
    <Panel
      description={
        m.creditsPerMatchMinute !== null && job
          ? t("console.video.credits", {
              credits: job.credits,
              perMinute: formatNumber(m.creditsPerMatchMinute, { maximumFractionDigits: 1 }),
            })
          : t(`console.video.status.${m.status}`)
      }
      title={t("console.video.stagesTitle")}
    >
      <ol className="flex flex-wrap gap-2">
        {VIDEO_STAGES.map((s, i) => {
          const done = job?.status === "succeeded" || (job ? i < reached : false);
          const failed = job?.status === "failed" && i === reached;
          const Icon = failed ? CircleExclamation : done ? CircleCheck : Clock;
          return (
            <li key={s}>
              <Chip
                color={failed ? "danger" : done ? "success" : "default"}
                size="sm"
                variant="soft"
              >
                <Icon aria-hidden className="size-3.5" />
                <Chip.Label>
                  {t(`console.video.stage.${s}`)}
                  <span className="sr-only">
                    {" "}
                    {failed
                      ? t("console.video.stageFailed")
                      : done
                        ? t("console.video.stageDone")
                        : t("console.video.stageWaiting")}
                  </span>
                </Chip.Label>
              </Chip>
            </li>
          );
        })}
      </ol>
      {m.videoState === "stored" && m.retentionUntil ? (
        <p className="type-small mt-3 text-muted">
          {t("console.video.retention", { date: formatDate(m.retentionUntil) })}
        </p>
      ) : m.videoState === "purged" ? (
        <p className="type-small mt-3 text-muted">{t("console.video.purged")}</p>
      ) : null}
    </Panel>
  );
}

function ReviewPanels({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const q = useMatchIdentities(m.id);
  const approve = useApproveMatch();
  if (q.isError)
    return (
      <Panel title={t("console.video.identitiesTitle")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (q.isPending) return <DetailSkeleton label={t("console.video.loading")} rows={5} />;
  const d = q.data;
  const ours = d.identities.filter((x) => x.ours);
  const toConfirm = ours.filter((x) => !x.confirmed && x.shirtNumber !== null);
  const share = async () => {
    try {
      await approve.mutateAsync({ id: m.id });
      notify.success(t("console.video.shared"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.shareFailed"));
    }
  };
  return (
    <>
      <Panel
        description={
          d.notConsented > 0
            ? t("console.video.notConsented", { count: d.notConsented })
            : t("console.video.identitiesHelp")
        }
        title={
          toConfirm.length
            ? t("console.video.confirmNumbers", {
                numbers: toConfirm.map((x) => `#${x.shirtNumber}`).join(", "),
              })
            : t("console.video.identitiesTitle")
        }
        bodyClassName="px-0 pb-0"
      >
        <ul>
          {ours.map((x) => (
            <IdentityRow key={x.trackId} data={d} identity={x} match={m} />
          ))}
        </ul>
      </Panel>
      <PlayerStatsPanel data={d} />
      <PlanVsActualCard data={d} match={m} />
      <Panel
        action={
          m.status === "approved" ? (
            <Chip color="success" size="sm" variant="soft">
              <CircleCheck aria-hidden className="size-3.5" />
              <Chip.Label>{t("console.video.approvedChip")}</Chip.Label>
            </Chip>
          ) : (
            <Button isPending={approve.isPending} variant="primary" onPress={() => void share()}>
              {t("console.video.reviewAndShare")}
            </Button>
          )
        }
        description={t("console.video.shareHelp", { threshold: pct(m.confidenceThreshold) })}
        title={t("console.video.shareTitle")}
      >
        <p className="type-small text-muted">{t("console.video.shareBody")}</p>
      </Panel>
    </>
  );
}

function IdentityRow({
  identity: x,
  data,
  match: m,
}: {
  identity: VideoIdentityView;
  data: VideoIdentities;
  match: VideoMatchView;
}) {
  const t = useT();
  const set = useSetTrackIdentity();
  const [pick, setPick] = useState<string | null>(x.athleteId ?? x.suggestedAthleteId);
  const options = data.roster.map((r) => ({
    id: r.athleteId,
    label: r.shirtNumber !== null ? `#${r.shirtNumber} ${r.name}` : r.name,
    description: r.consented ? undefined : t("console.video.noConsent"),
    isDisabled: !r.consented,
  }));
  const save = async (athleteId: string | null) => {
    try {
      await set.mutateAsync({ id: m.id, trackId: x.trackId, athleteId: athleteId as never });
      notify.success(athleteId ? t("console.video.confirmed") : t("console.video.cleared"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.confirmFailed"));
    }
  };
  const lowNumber = x.numberConfidence < m.confidenceThreshold;
  return (
    <li className="border-t border-separator px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-medium tabular-nums">
            {x.shirtNumber !== null
              ? t("console.video.shirt", { number: x.shirtNumber })
              : t("console.video.noNumber")}
            <span className="type-small ms-2 font-normal text-muted">
              {t(`console.video.role.${x.role}`)} ·{" "}
              {t("console.video.numberConfidence", { value: pct(x.numberConfidence) })}
              {lowNumber ? ` · ${t("console.video.checkNumber")}` : ""}
            </span>
          </p>
          {x.confirmed ? (
            <p className="type-small flex items-center gap-1.5">
              <CircleCheck aria-hidden className="size-3.5 text-success" />
              {t("console.video.isAthlete", { name: x.athleteName ?? "" })}
            </p>
          ) : x.suggestedName ? (
            <p className="type-small text-muted">
              {t("console.video.suggested", { name: x.suggestedName })}
            </p>
          ) : null}
          <MetricList metrics={x.metrics} />
        </div>
        <div className="flex w-full max-w-72 flex-col gap-2 sm:w-auto">
          <SelectField
            clearable
            label={t("console.video.whoIsThis", { number: x.shirtNumber ?? "?" })}
            options={options}
            placeholder={t("console.video.pickPlayer")}
            value={pick}
            onChange={setPick}
          />
          <div className="flex justify-end gap-2">
            {x.athleteId ? (
              <Button size="sm" variant="tertiary" onPress={() => void save(null)}>
                {t("console.video.clear")}
              </Button>
            ) : null}
            <Button
              isDisabled={!pick || pick === x.athleteId}
              isPending={set.isPending}
              size="sm"
              variant="secondary"
              onPress={() => void save(pick)}
            >
              {t("console.video.confirm")}
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}

function MetricList({ metrics }: { metrics: readonly VideoMetricView[] }) {
  const t = useT();
  if (!metrics.length) return null;
  return (
    <ul aria-label={t("console.video.metricsLabel")} className="mt-2 flex flex-wrap gap-2">
      {metrics.map((v) => {
        const d = videoMetricDisplay(v.metric, v.value);
        return (
          <li
            key={v.metric}
            className="type-small rounded-md border border-separator px-2 py-1 tabular-nums"
          >
            <AiMark className="me-1 align-[-2px]" size={12} />
            <span className="text-muted">
              {t(`console.video.metric.${v.metric as VideoMetricKey}`)}
            </span>{" "}
            <span className="font-medium">
              {formatNumber(d.value, { maximumFractionDigits: d.decimals })}
              {d.unit === "count" ? "" : ` ${t(`console.video.unit.${d.unit}`)}`}
            </span>{" "}
            <span className={v.confident ? "text-muted" : "text-warning"}>
              ({v.confident ? t("console.video.confident") : t("console.video.lowConfidence")}{" "}
              {pct(v.confidence)})
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PlanVsActualCard({ data, match: m }: { data: VideoIdentities; match: VideoMatchView }) {
  const t = useT();
  const ours = data.identities.filter((x) => x.ours);
  const formats = formatsForSport(m.sportKey);
  const format = formats.find((f) => sidePlayers(f) === ours.length) ?? formats[0];
  const formations = format ? formationsFor(format) : [];
  const [formationId, setFormationId] = useState<string | null>(formations[0]?.id ?? null);
  const formation = formations.find((x) => x.id === formationId) ?? null;
  // The React Compiler memoises this; a manual useMemo over a fresh `ours` array could not.
  const r =
    formation && data.pitch
      ? planVsActual({
          slots: formation.slots,
          tracks: ours.map((x) => ({
            trackId: x.trackId,
            shirtNumber: x.shirtNumber,
            avgXM: x.avgXM,
            avgYM: x.avgYM,
          })),
          pitch: data.pitch,
          attacksPositiveX: m.teamSide === "home",
        })
      : null;
  if (!formations.length || !data.pitch) return null;
  const m1 = (n: number | null) =>
    n === null
      ? "—"
      : `${formatNumber(n, { maximumFractionDigits: 1 })} ${t("console.video.unit.m")}`;
  return (
    <Panel description={t("console.video.planHelp")} title={t("console.video.planTitle")}>
      <SelectField
        label={t("console.video.planFormation")}
        options={formations.map((x) => ({ id: x.id, label: x.name }))}
        value={formationId}
        onChange={setFormationId}
      />
      {r ? (
        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <dt className="type-small text-muted">{t("console.video.planOffset")}</dt>
            <dd className="font-medium tabular-nums">{m1(r.meanOffsetM)}</dd>
          </div>
          <div>
            <dt className="type-small text-muted">{t("console.video.planWidth")}</dt>
            <dd className="font-medium tabular-nums">
              {t("console.video.plannedActual", {
                planned: m1(r.width.plannedM),
                actual: m1(r.width.actualM),
              })}
            </dd>
          </div>
          <div>
            <dt className="type-small text-muted">{t("console.video.planDepth")}</dt>
            <dd className="font-medium tabular-nums">
              {t("console.video.plannedActual", {
                planned: m1(r.depth.plannedM),
                actual: m1(r.depth.actualM),
              })}
            </dd>
          </div>
        </dl>
      ) : null}
    </Panel>
  );
}
