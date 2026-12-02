import { PageState } from "@/components/platform/page-states";
import {
  anySampleResult,
  processedAbroadOf,
  isApiError,
  isUploadsUnavailable,
  type TrialCandidateId,
  type TrialCandidateView,
  type TrialClipView,
  type TrialistVideo,
  type TrialSlotId,
  type TrialVideoSlot,
} from "@academorix/api";
import {
  useAssessTrialVideo,
  useCreateTrialVideo,
  useDeleteTrialVideo,
  useFlag,
  usePlayTrialClip,
  useRecordTrialVideoConsent,
  useSaveTrialVideoSettings,
  useSetTrialTrack,
  useTrialistVideo,
  useTrialVideoSettings,
  useTrialVideoSlot,
  useUploadTrialVideo,
} from "@academorix/api/react";
import {
  VIDEO_UPLOAD_MIMES,
  videoMetricDisplay,
  type RegistrationId,
  type VideoMetricKey,
} from "@academorix/domain";
import {
  CircleCheck,
  EyeSlash,
  FileArrowUp,
  FileText,
  Play,
  ShieldCheck,
  Video,
} from "@gravity-ui/icons";
import { Button, Chip, Label, NumberField, ProgressBar } from "@heroui/react";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";

import { AiMark } from "@/components/platform/ai-mark";
import { notify } from "@/components/platform/notify";
import { useT, useTn } from "@/components/i18n/i18n";

import { DrawerSection, ResourceDrawer, RouteDrawer, useStackedOverlay } from "../drawer";
import { formatDate, formatNumber } from "../format";
import { SelectField } from "../pickers";
import { PaperFormDrawer, TrialPaperScanLink } from "../safety/paper-consent";
import { ToneChip } from "../tone-chip";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ProcessedInNotice } from "../video/processed-in-notice";
import { SampleResultNotice } from "../video/sample-result-notice";

/*
 * Trial-day assessment from video (video.trialDay, on top of video.analysis). Three pieces:
 *
 * - `TrialVideoConsentSection` (the trialist drawer): the video consent on the trial registration
 *   (the guardian's for a child, the trialist's own from 18). ACA-2584 (CTO ruling, FIG-88): staff
 *   never record the family's yes; they put the family's signed paper form on file ("Paper form on
 *   file", which the family confirms or withdraws in the app) or record a refusal the family made.
 *   Both follow the server's `canRecordVideoConsent`.
 * - `TrialistVideoSection` (the trialist drawer and the registration review): the trialist's clips
 *   and video stats next to the coach's outcome. The server answers not_found to anyone who
 *   doesn't review registrations at the team, and this section then shows nothing.
 * - `TrialVideoRoute` (/teams/trials/sessions/:slotId/video): the trial session's footage: upload,
 *   which track is which consented trialist, cutting clips, the retention, deleting it.
 *
 * A trialist without a valid consent is blurred and gets nothing; the copy says so in words, never
 * by colour alone. AI-derived numbers carry the Academorix AI mark (brand lime, no sparkles).
 */

/** Both flags on (the server enforces them too; this only hides). */
export function useTrialVideoOn(): boolean {
  const trialDay = useFlag("video.trialDay") === true;
  const analysis = useFlag("video.analysis") === true;
  return trialDay && analysis;
}

const notFound = (e: unknown) => isApiError(e) && e.code === "not_found";
const seconds = (ms: number) => formatNumber(ms / 1000, { maximumFractionDigits: 0 });

// --- consent on the trial registration ------------------------------------------------------------

export function TrialVideoConsentSection({ c }: { c: TrialCandidateView }) {
  const t = useT();
  const on = useTrialVideoOn();
  const record = useRecordTrialVideoConsent();
  const stack = useStackedOverlay();
  if (!on) return null;
  const v = c.videoConsent ?? null;
  const adult = c.child.age >= 18;
  const giver = adult ? "trialist" : "guardian";
  const state = trialConsentWord(v);
  const stackId = `trial-paper-form-${c.id}`;
  const refuse = async () => {
    try {
      await record.mutateAsync({ candidateId: c.id, granted: false, givenBy: giver });
      notify.success(t("console.trialVideo.consent.refusedSaved"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.trialVideo.consent.failed"));
    }
  };
  return (
    <DrawerSection title={t("console.trialVideo.consent.title")}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <ToneChip
            icon={
              state === "paper" || state === "legacy" || state === "pending" ? FileText : undefined
            }
            label={t(TRIAL_CONSENT_STATE[state])}
            tone={TRIAL_CONSENT_TONE[state]}
          />
          {v && v.givenBy !== "paper_form" ? (
            <span className="type-small text-muted">
              {t(`console.trialVideo.consent.by.${v.givenBy}`)} · {formatDate(v.recordedAt)}
            </span>
          ) : null}
        </div>
        {v?.givenBy === "paper_form" && v.paperForm ? (
          <div className="space-y-1">
            <p className="type-small text-muted">
              {!v.paperForm.legacy && v.paperForm.formVersion !== null
                ? t("console.paperForm.metaTrial", {
                    date: formatDate(v.paperForm.attestedAt),
                    version: v.paperForm.formVersion,
                  })
                : t("console.paperForm.metaLegacy", { date: formatDate(v.paperForm.attestedAt) })}
            </p>
            {v.paperForm.hasFile ? <TrialPaperScanLink candidateId={c.id} /> : null}
          </div>
        ) : null}
        <p className="type-small text-muted">
          {state === "valid" || state === "paper"
            ? t("console.trialVideo.consent.validHelp")
            : state === "pending"
              ? t("console.trialVideo.consent.pending")
              : t("console.trialVideo.consent.blurredHelp")}
        </p>
        {c.canRecordVideoConsent ? (
          <p className="type-small text-muted">{t("console.trialVideo.consent.paperHelp")}</p>
        ) : null}
        {c.canRecordVideoConsent ? (
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11 sm:min-h-9"
              isDisabled={state === "valid"}
              variant="secondary"
              onPress={() => stack.setIsOpen(stackId, true)}
            >
              <FileArrowUp aria-hidden className="size-4" />
              {t("console.paperForm.action")}
            </Button>
            <Button
              className="min-h-11 sm:min-h-9"
              isDisabled={state === "refused" || state === "none"}
              isPending={record.isPending}
              variant="tertiary"
              onPress={() => void refuse()}
            >
              {t("console.trialVideo.consent.withdraw")}
            </Button>
          </div>
        ) : null}
      </div>
      {c.canRecordVideoConsent ? (
        <PaperFormDrawer
          id={stackId}
          kinds={null}
          subtitle={`${c.child.firstName} ${c.child.lastName}`}
          onSave={async (f) => {
            const out = await record.mutateAsync({
              candidateId: c.id,
              granted: true,
              givenBy: giver,
              paperForm: {
                fileId: f.fileId,
                formTemplateId: f.formTemplateId,
                formVersion: f.formVersion,
              },
              attest: true,
              attestationVersion: f.attestationVersion,
            });
            return out.videoConsent?.pending === true ? "pending" : "on_file";
          }}
        />
      ) : null}
    </DrawerSection>
  );
}

/**
 * Where a trial video consent stands, in the words the drawer shows (ACA-2584 adds paper, and R2
 * a paper form received after the guardian's own no: waiting for the guardian, video off).
 */
type TrialConsentWord = "valid" | "paper" | "pending" | "legacy" | "stale" | "refused" | "none";

function trialConsentWord(v: TrialCandidateView["videoConsent"]): TrialConsentWord {
  if (!v) return "none";
  if (v.pending === true) return "pending";
  if (!v.granted) return "refused";
  if (v.givenBy === "paper_form")
    return v.valid ? "paper" : v.paperForm?.legacy ? "legacy" : "stale";
  return v.valid ? "valid" : "stale";
}

const TRIAL_CONSENT_STATE = {
  valid: "console.trialVideo.consent.state.valid",
  paper: "console.paperForm.onFile",
  pending: "console.paperForm.pending",
  legacy: "console.paperForm.legacy",
  stale: "console.trialVideo.consent.state.stale",
  refused: "console.trialVideo.consent.state.refused",
  none: "console.trialVideo.consent.state.none",
} as const satisfies Record<TrialConsentWord, string>;

const TRIAL_CONSENT_TONE = {
  valid: "success",
  paper: "success",
  pending: "warning",
  legacy: "warning",
  stale: "warning",
  refused: "warning",
  none: "default",
} as const satisfies Record<TrialConsentWord, string>;

// --- one trialist's clips and stats ---------------------------------------------------------------

export function TrialistVideoSection(
  props: { candidateId: TrialCandidateId } | { registrationId: RegistrationId },
) {
  const t = useT();
  const on = useTrialVideoOn();
  const q = useTrialistVideo(props, on);
  if (!on || (q.isError && notFound(q.error))) return null;
  return (
    <DrawerSection title={t("console.trialVideo.trialist.title")}>
      <PageState
        error={q.error}
        isPending={q.isPending}
        label={t("console.trialVideo.loading")}
        onRetry={() => void q.refetch()}
        rows={2}
      >
        {q.data ? (
          <div className="space-y-3">
            {/* A section notice: this trialist's stats or clips carry the server's marker. */}
            <SampleResultNotice sample={q.data.trialist.sample} />
            <ProcessedInNotice processedIn={q.data.trialist.processedIn} />
            <TrialistBody trialist={q.data.trialist} hasSession={q.data.sessionId !== null} />
          </div>
        ) : null}
      </PageState>
    </DrawerSection>
  );
}

/**
 * Why a trialist without a valid consent is blurred, in the words of where the consent actually
 * stands (ACA-2158): never asked, asked again after a consent text change, or refused.
 */
const NO_CONSENT_BODY = {
  missing: "console.trialVideo.trialist.noConsent",
  ask_again: "console.trialVideo.trialist.askAgain",
  refused: "console.trialVideo.trialist.refused",
} as const satisfies Record<Exclude<TrialistVideo["consent"], "valid">, string>;

const NO_CONSENT_OPTION = {
  missing: "console.trialVideo.noConsentOption",
  ask_again: "console.trialVideo.askAgainOption",
  refused: "console.trialVideo.refusedOption",
} as const satisfies Record<Exclude<TrialistVideo["consent"], "valid">, string>;

function TrialistBody({
  trialist: x,
  hasSession,
}: {
  trialist: TrialistVideo;
  hasSession: boolean;
}) {
  const t = useT();
  if (x.consent !== "valid")
    return (
      <p className="type-small flex items-start gap-1.5 text-muted">
        <EyeSlash aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t(NO_CONSENT_BODY[x.consent])}
      </p>
    );
  if (!hasSession || !x.trackId)
    return (
      <p className="type-small text-muted">
        {hasSession
          ? t("console.trialVideo.trialist.notLinked")
          : t("console.trialVideo.trialist.noVideo")}
      </p>
    );
  return (
    <div className="space-y-3">
      <p className="type-small text-muted">
        {x.bibNumber !== null
          ? t("console.trialVideo.trialist.bib", { number: x.bibNumber })
          : t("console.trialVideo.trialist.noBib")}
      </p>
      <StatList stats={x.stats} />
      <ClipList clips={x.clips} />
      {x.assessment ? (
        <p className="type-small flex items-center gap-1.5 text-muted">
          <ShieldCheck aria-hidden className="size-3.5" />
          {t("console.trialVideo.trialist.deletedOn", { date: formatDate(x.assessment.purgeAt) })}
        </p>
      ) : (
        <p className="type-small text-muted">{t("console.trialVideo.trialist.noClips")}</p>
      )}
    </div>
  );
}

function StatList({ stats }: { stats: TrialistVideo["stats"] }) {
  const t = useT();
  if (!stats.length)
    return <p className="type-small text-muted">{t("console.trialVideo.trialist.noStats")}</p>;
  return (
    <ul aria-label={t("console.trialVideo.trialist.statsLabel")} className="flex flex-wrap gap-2">
      {stats.map((s) => {
        const d = videoMetricDisplay(s.metric, s.value);
        return (
          <li
            key={s.metric}
            className="type-small rounded-surface border border-separator px-2 py-1 tabular-nums"
          >
            <AiMark className="me-1 align-[-2px]" size={12} />
            <span className="text-muted">
              {t(`console.video.metric.${s.metric as VideoMetricKey}`)}
            </span>{" "}
            <span className="font-medium">
              {formatNumber(d.value, { maximumFractionDigits: d.decimals })}
              {d.unit === "count" ? "" : ` ${t(`console.video.unit.${d.unit}`)}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ClipList({ clips }: { clips: readonly TrialClipView[] }) {
  const t = useT();
  const play = usePlayTrialClip();
  const [open, setOpen] = useState<{ id: string; url: string } | null>(null);
  if (!clips.length) return null;
  const watch = async (c: TrialClipView) => {
    try {
      setOpen({ id: c.id, url: (await play.mutateAsync(c.id)).url });
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.trialVideo.trialist.playFailed"));
    }
  };
  return (
    <div className="space-y-2">
      <ul aria-label={t("console.trialVideo.trialist.clipsLabel")} className="flex flex-wrap gap-2">
        {clips.map((c) => (
          <li key={c.id}>
            <Button
              aria-label={t("console.trialVideo.trialist.playClip", {
                kind: t(`console.video.highlights.kind.${c.kind}`),
                minute: Math.floor(c.eventTMs / 60_000) + 1,
              })}
              aria-pressed={open?.id === c.id}
              className="min-h-11 sm:min-h-9"
              isPending={play.isPending && play.variables === c.id}
              size="sm"
              variant={open?.id === c.id ? "primary" : "secondary"}
              onPress={() => void watch(c)}
            >
              <Play aria-hidden className="size-3.5" />
              {t(`console.video.highlights.kind.${c.kind}`)} ·{" "}
              {t("console.video.highlights.at", { minute: Math.floor(c.eventTMs / 60_000) + 1 })}
              <span className="text-muted">({seconds(c.endMs - c.startMs)} s)</span>
            </Button>
          </li>
        ))}
      </ul>
      {open ? (
        // No audio track (the clip step drops it), so there is nothing to caption.
        <video
          key={open.id}
          aria-label={t("console.trialVideo.trialist.player")}
          className="aspect-video w-full rounded-surface bg-surface-secondary"
          controls
          playsInline
          preload="metadata"
          src={open.url}
        />
      ) : null}
      <p className="type-small flex items-center gap-1.5 text-muted">
        <EyeSlash aria-hidden className="size-3.5" />
        {t("console.trialVideo.trialist.othersBlurred")}
      </p>
    </div>
  );
}

// --- the session card's entry point -----------------------------------------------------------------

/** "Trial video" on a session card (both flags on; the drawer asks the server who may see it). */
export function TrialVideoLink({ slotId }: { slotId: TrialSlotId }) {
  const t = useT();
  if (!useTrialVideoOn()) return null;
  return (
    <Link
      className="type-small inline-flex min-h-11 items-center gap-1.5 font-medium text-link sm:min-h-9"
      to={`sessions/${slotId}/video`}
    >
      <Video aria-hidden className="size-3.5" />
      {t("console.trialVideo.open")}
    </Link>
  );
}

// --- the trial session's footage ------------------------------------------------------------------

export function TrialVideoRoute() {
  const { slotId } = useParams();
  const t = useT();
  const on = useTrialVideoOn();
  const q = useTrialVideoSlot(slotId as TrialSlotId | undefined, on);
  const title = t("console.trialVideo.title");
  return (
    <RouteDrawer kind="trial-video" ariaLabel={title} size="lg">
      {!on ? (
        <ResourceDrawer hideCancel title={title}>
          <p className="type-small text-muted">{t("console.trialVideo.off")}</p>
        </ResourceDrawer>
      ) : q.isError ? (
        <ResourceDrawer hideCancel title={title}>
          {notFound(q.error) ? (
            <p className="type-small text-muted">{t("console.trialVideo.reviewersOnly")}</p>
          ) : (
            <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
          )}
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer hideCancel title={title}>
          <RowsSkeleton label={t("console.trialVideo.loading")} rows={4} />
        </ResourceDrawer>
      ) : (
        <SessionDrawer slot={q.data} />
      )}
    </RouteDrawer>
  );
}

function SessionDrawer({ slot: s }: { slot: TrialVideoSlot }) {
  const t = useT();
  const tn = useTn();
  const create = useCreateTrialVideo();
  const assess = useAssessTrialVideo();
  const remove = useDeleteTrialVideo();
  const session = s.session;
  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      notify.success(done);
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.trialVideo.failed"));
    }
  };
  const cut = async () => {
    if (!session) return;
    try {
      const r = await assess.mutateAsync({ id: session.id });
      if (r.failed) notify.danger(t("console.trialVideo.cutRefused", { count: r.failed }));
      else
        notify.success(
          t("console.trialVideo.cutDone", { count: r.created, without: r.withoutMoments }),
        );
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.trialVideo.failed"));
    }
  };
  const linked = s.tracks.filter((x) => x.candidateId).length;
  return (
    <ResourceDrawer
      cancelLabel={t("console.trialVideo.close")}
      meta={
        session ? (
          <ToneChip
            label={t(`console.trialVideo.status.${session.status}`)}
            tone={
              session.status === "review"
                ? "success"
                : session.status === "failed"
                  ? "danger"
                  : "default"
            }
          />
        ) : undefined
      }
      primary={
        !session
          ? {
              label: t("console.trialVideo.start"),
              isPending: create.isPending,
              onPress: () =>
                void run(
                  () => create.mutateAsync({ slotId: s.slotId }),
                  t("console.trialVideo.started"),
                ),
            }
          : session.status === "review" && session.videoState === "stored" && linked > 0
            ? {
                label: t("console.trialVideo.cut"),
                isPending: assess.isPending,
                onPress: () => void cut(),
              }
            : undefined
      }
      secondary={
        session
          ? [
              {
                label: t("console.trialVideo.delete"),
                variant: "danger-soft" as const,
                isPending: remove.isPending,
                onPress: () =>
                  void run(
                    () => remove.mutateAsync({ id: session.id }),
                    t("console.trialVideo.deleted"),
                  ),
              },
            ]
          : undefined
      }
      subtitle={`${s.teamName} · ${formatDate(s.startsAt)}`}
      title={t("console.trialVideo.title")}
    >
      <div className="space-y-6">
        {/* The drawer's notice, first in its body: the session's tracks, stats and every
            trialist's clips below come from a run the server marked. */}
        <SampleResultNotice
          sample={anySampleResult([
            s.session,
            ...s.trialists,
            ...s.trialists.map((x) => x.assessment),
          ])}
        />
        {/* Where those results were processed: the server's answers, folded the same way. */}
        <ProcessedInNotice
          processedIn={processedAbroadOf([
            s.session,
            ...s.trialists,
            ...s.trialists.map((x) => x.assessment),
          ])}
        />
        <p className="type-small flex items-start gap-1.5 text-muted">
          <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {tn("console.trialVideo.privacyNote", { days: s.retentionDays })}
        </p>
        {s.withoutConsent ? (
          <p className="type-small flex items-start gap-1.5 text-muted">
            <EyeSlash aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t("console.trialVideo.withoutConsent", { count: s.withoutConsent })}
          </p>
        ) : null}
        {session && session.videoState === "none" ? <UploadSection sessionId={session.id} /> : null}
        {session && session.status === "review" ? <TracksSection slot={s} /> : null}
        {session && session.status === "review" ? (
          <DrawerSection title={t("console.trialVideo.trialists")}>
            <ul className="space-y-4">
              {s.trialists.map((x) => (
                <li key={x.candidateId} className="space-y-2 border-t border-separator pt-3">
                  <p className="font-medium">
                    {x.firstName} {x.lastName}
                  </p>
                  <TrialistBody hasSession trialist={x} />
                </li>
              ))}
            </ul>
          </DrawerSection>
        ) : null}
        {session?.videoState === "purged" ? (
          <p className="type-small text-muted">{t("console.trialVideo.rawPurged")}</p>
        ) : session?.retentionUntil ? (
          <p className="type-small text-muted">
            {t("console.trialVideo.rawUntil", { date: formatDate(session.retentionUntil) })}
          </p>
        ) : null}
        <RetentionSection />
      </div>
    </ResourceDrawer>
  );
}

function UploadSection({ sessionId }: { sessionId: NonNullable<TrialVideoSlot["session"]>["id"] }) {
  const t = useT();
  const upload = useUploadTrialVideo();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setProgress(0);
    try {
      await upload.mutateAsync({ id: sessionId, file, onProgress: setProgress });
      notify.success(t("console.trialVideo.uploaded"));
    } catch (e) {
      // No scanner here (ACA-2192, ACA-2224): the catalogue's sentence, not the server's English.
      notify.danger(
        isUploadsUnavailable(e)
          ? t("console.video.upload.unavailable")
          : isApiError(e)
            ? e.message
            : t("console.trialVideo.uploadFailed"),
      );
    } finally {
      setProgress(null);
    }
  };
  return (
    <DrawerSection title={t("console.trialVideo.uploadTitle")}>
      <p className="type-small mb-3 text-muted">{t("console.trialVideo.uploadHelp")}</p>
      <input
        ref={input}
        accept={VIDEO_UPLOAD_MIMES.join(",")}
        aria-label={t("console.trialVideo.uploadPick")}
        className="sr-only"
        type="file"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          className="min-h-11 sm:min-h-9"
          isPending={upload.isPending}
          variant="secondary"
          onPress={() => input.current?.click()}
        >
          {t("console.trialVideo.uploadPick")}
        </Button>
        {progress !== null ? (
          <ProgressBar
            aria-label={t("console.trialVideo.uploadProgress")}
            className="min-w-48 flex-1"
            value={Math.round(progress * 100)}
          >
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        ) : null}
      </div>
    </DrawerSection>
  );
}

function TracksSection({ slot: s }: { slot: TrialVideoSlot }) {
  const t = useT();
  const players = s.tracks.filter((x) => x.role !== "referee");
  return (
    <DrawerSection title={t("console.trialVideo.tracksTitle")}>
      <p className="type-small mb-3 text-muted">{t("console.trialVideo.tracksHelp")}</p>
      <ul className="space-y-3">
        {players.map((x) => (
          <TrackRow key={x.trackId} slot={s} track={x} />
        ))}
      </ul>
    </DrawerSection>
  );
}

function TrackRow({
  slot: s,
  track: x,
}: {
  slot: TrialVideoSlot;
  track: TrialVideoSlot["tracks"][number];
}) {
  const t = useT();
  const set = useSetTrialTrack();
  const [pick, setPick] = useState<string | null>(x.candidateId);
  const sessionId = s.session!.id;
  const options = s.trialists.map((c) => ({
    id: c.candidateId,
    label: `${c.firstName} ${c.lastName}`,
    description: c.consent === "valid" ? undefined : t(NO_CONSENT_OPTION[c.consent]),
    isDisabled: c.consent !== "valid",
  }));
  const save = async (candidateId: string | null) => {
    try {
      await set.mutateAsync({
        id: sessionId,
        trackId: x.trackId,
        candidateId: candidateId as TrialCandidateId | null,
      });
      notify.success(
        candidateId ? t("console.trialVideo.linked") : t("console.trialVideo.unlinked"),
      );
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.trialVideo.failed"));
    }
  };
  const who = s.trialists.find((c) => c.candidateId === x.candidateId);
  return (
    <li className="flex flex-wrap items-end justify-between gap-3 border-t border-separator pt-3">
      <div className="min-w-0">
        <p className="font-medium tabular-nums">
          {x.bibNumber !== null
            ? t("console.trialVideo.bib", { number: x.bibNumber })
            : t("console.trialVideo.noBibTrack", { track: x.trackId })}
        </p>
        {who ? (
          <p className="type-small flex items-center gap-1.5">
            <CircleCheck aria-hidden className="size-3.5 text-success" />
            {t("console.trialVideo.isTrialist", { name: `${who.firstName} ${who.lastName}` })}
          </p>
        ) : (
          <Chip size="sm" variant="soft">
            <Chip.Label>{t("console.trialVideo.blurredTrack")}</Chip.Label>
          </Chip>
        )}
      </div>
      <div className="flex w-full max-w-72 flex-col gap-2 sm:w-auto">
        <SelectField
          clearable
          label={t("console.trialVideo.whoIsThis", { track: x.bibNumber ?? x.trackId })}
          options={options}
          placeholder={t("console.trialVideo.pickTrialist")}
          value={pick}
          onChange={setPick}
        />
        <div className="flex justify-end gap-2">
          {x.candidateId ? (
            <Button size="sm" variant="tertiary" onPress={() => void save(null)}>
              {t("console.trialVideo.clear")}
            </Button>
          ) : null}
          <Button
            isDisabled={!pick || pick === x.candidateId}
            isPending={set.isPending}
            size="sm"
            variant="secondary"
            onPress={() => void save(pick)}
          >
            {t("console.trialVideo.link")}
          </Button>
        </div>
      </div>
    </li>
  );
}

function RetentionSection() {
  const t = useT();
  const q = useTrialVideoSettings();
  const save = useSaveTrialVideoSettings();
  const [days, setDays] = useState<number | null>(null);
  if (!q.data) return null;
  const value = days ?? q.data.retentionDays;
  return (
    <DrawerSection title={t("console.trialVideo.retention.title")}>
      <p className="type-small mb-3 text-muted">
        {t("console.trialVideo.retention.help", { days: q.data.retentionDays })}
      </p>
      {q.data.canEdit ? (
        <div className="flex flex-wrap items-end gap-3">
          <NumberField
            className="w-40"
            maxValue={q.data.maxDays}
            minValue={q.data.minDays}
            value={value}
            onChange={(n) => setDays(Number.isNaN(n) ? null : n)}
          >
            <Label>{t("console.trialVideo.retention.days")}</Label>
            <NumberField.Group>
              <NumberField.DecrementButton />
              <NumberField.Input className="w-full" />
              <NumberField.IncrementButton />
            </NumberField.Group>
          </NumberField>
          <Button
            className="min-h-11 sm:min-h-9"
            isDisabled={value === q.data.retentionDays}
            isPending={save.isPending}
            variant="secondary"
            onPress={() =>
              void save
                .mutateAsync({ retentionDays: value })
                .then(() => {
                  setDays(null);
                  notify.success(t("console.trialVideo.retention.saved"));
                })
                .catch((e: unknown) =>
                  notify.danger(isApiError(e) ? e.message : t("console.trialVideo.failed")),
                )
            }
          >
            {t("console.trialVideo.retention.save")}
          </Button>
        </div>
      ) : null}
    </DrawerSection>
  );
}
