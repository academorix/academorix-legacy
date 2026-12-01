import { VIDEO_UPLOAD_MIMES, videoClock, type Id } from "@academorix/domain";
import { aiNotForRole, isApiError, type VideoMatchView, type VideoMoment } from "@academorix/api";
import {
  useAssistantAvailability,
  useFlag,
  useMatchMoment,
  useOpenMomentInStudio,
} from "@academorix/api/react";
import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { AiAction } from "@/components/platform/ai-action";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";
import { registerVideoPlayer, reportVideoTime } from "@/functions/video-seek.function";

import { useAssistantContext, useOptionalAssistant } from "../assistant";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { Mark } from "@/components/platform/mark";

/*
 * AI scope wave 2, video core (slice w2-studio-moment-ask):
 *
 * - "Open this moment in Coach Studio" (`video.studioMoment`): the coach pauses their own copy of
 *   the match (it plays only in this tab, nothing is uploaded from here) or steps to a time or a
 *   shot, sees who was where, and opens it as a new Coach Studio board for the team. No model is
 *   involved. The server decides who may (the fixture's coach) and which names a token carries
 *   (confirmed, consented players of ours); this screen only shows its answer. A sample result
 *   (the server's `sample` mark; the page shows the "Sample result" notice) previews but never
 *   opens: the button is off and one line says why (the server refuses it too).
 * - "Ask about this match" (`ai.video.ask`): an AI action that opens the assistant on this match
 *   (the page registers the fixture as its record) with a question to edit. Shown only when the
 *   server's availability answer says so (`videoAsk`: the flag, the platform AI gate, the
 *   caller's grants and the server's region rule). The region rule is the server's alone: a US
 *   academy needs nothing more; an academy in any other data region only while its own setting
 *   `ai.video.ask.outsideUs` is on (an owner or admin turns it on in Settings → AI after reading
 *   the words, ACA-1422); an unknown region is always refused (dpia-ai-agent-addendum §1a, row
 *   12). This screen never reads a region or that setting, and names no region: when the answer
 *   is no, the action is simply not shown.
 */

const STEP_MS = 5000;

export function StudioMomentPanel({ match: m }: { match: VideoMatchView }) {
  const on = useFlag("video.studioMoment") === true;
  if (!on || (m.status !== "review" && m.status !== "approved") || !m.durationS) return null;
  return <Moment durationS={m.durationS} matchId={m.id} />;
}

function Moment({ matchId, durationS }: { matchId: Id<"videoMatch">; durationS: number }) {
  const t = useT();
  const navigate = useNavigate();
  const [tMs, setTMs] = useState(0);
  const [src, setSrc] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const q = useMatchMoment(matchId, tMs);
  const open = useOpenMomentInStudio();
  const end = durationS * 1000;

  // The local object URL lives only while the panel does.
  useEffect(() => () => (src ? URL.revokeObjectURL(src) : undefined), [src]);

  const go = (ms: number) => {
    const next = Math.min(end, Math.max(0, Math.round(ms)));
    setTMs(next);
    if (video.current) video.current.currentTime = next / 1000;
  };
  const time = videoClock(tMs);

  // An answer about this match ("Ask about this match") can jump here: its clip times become buttons.
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  useEffect(() => registerVideoPlayer((ms) => goRef.current(ms)), []);
  // The events timeline's "Use this time" reads where the player is.
  useEffect(() => {
    reportVideoTime(tMs);
    return () => reportVideoTime(null);
  }, [tMs]);

  const submit = async () => {
    try {
      const b = await open.mutateAsync({
        id: matchId,
        tMs,
        title: t("console.video.moment.boardTitle", { time }),
      });
      notify.success(t("console.video.moment.opened"));
      void navigate(`/studio/boards/${b.boardId}`);
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.moment.openFailed"));
    }
  };

  return (
    <Panel description={t("console.video.moment.help")} title={t("console.video.moment.title")}>
      <div className="space-y-4">
        <input
          ref={input}
          accept={VIDEO_UPLOAD_MIMES.join(",")}
          aria-label={t("console.video.moment.openVideo")}
          className="sr-only"
          type="file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setSrc(URL.createObjectURL(f));
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="tertiary" onPress={() => input.current?.click()}>
            {t("console.video.moment.openVideo")}
          </Button>
          <span className="type-small text-muted">{t("console.video.moment.videoNote")}</span>
        </div>
        {src ? (
          <video
            ref={video}
            controls
            muted
            aria-label={t("console.video.moment.videoLabel")}
            className="aspect-video w-full rounded-surface border border-separator bg-black object-contain"
            src={src}
            onPause={(e) => setTMs(Math.round(e.currentTarget.currentTime * 1000))}
            onSeeked={(e) => setTMs(Math.round(e.currentTarget.currentTime * 1000))}
          />
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            isIconOnly
            aria-label={t("console.video.moment.back")}
            size="sm"
            variant="tertiary"
            onPress={() => go(tMs - STEP_MS)}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
          <span aria-live="polite" className="type-data min-w-24 text-center">
            {t("console.video.moment.at", { time })}
          </span>
          <Button
            isIconOnly
            aria-label={t("console.video.moment.forward")}
            size="sm"
            variant="tertiary"
            onPress={() => go(tMs + STEP_MS)}
          >
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
        </div>
        {q.data?.keyMoments.length ? (
          <div className="space-y-1">
            <p className="type-small text-muted">{t("console.video.moment.keyMoments")}</p>
            <ul className="flex flex-wrap gap-2">
              {q.data.keyMoments.map((k) => (
                <li key={k.tMs}>
                  <Button size="sm" variant="tertiary" onPress={() => go(k.tMs)}>
                    {t("console.video.moment.keyMoment", { time: videoClock(k.tMs) })}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data ? (
          <MomentPreview moment={q.data} time={time} />
        ) : q.isFetching ? (
          <RowsSkeleton rows={2} />
        ) : null}
        {q.data?.sample ? (
          <p className="type-small text-muted" data-testid="video.moment.sampleRefused">
            {t("console.video.moment.sampleRefused")}
          </p>
        ) : null}
        <div className="flex justify-end">
          <Button
            isDisabled={!q.data || !q.data.surfaceId || q.data.sample}
            isPending={open.isPending}
            variant="secondary"
            onPress={() => void submit()}
          >
            {t("console.video.moment.open")}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** Who was where: a small pitch in brand tokens, with counts in words beside it. */
function MomentPreview({ moment: d, time }: { moment: VideoMoment; time: string }) {
  const t = useT();
  const ours = d.placements.filter((p) => p.kind === "player");
  const theirs = d.placements.filter((p) => p.kind === "opponent");
  const ball = d.placements.find((p) => p.kind === "ball");
  const { lengthM: L, widthM: W } = d.pitch;
  const label = t("console.video.moment.pitchLabel", {
    time,
    ours: ours.length,
    theirs: theirs.length,
  });
  return (
    <div className="space-y-2">
      <svg
        aria-label={label}
        className="w-full rounded-surface border border-separator bg-surface-secondary"
        role="img"
        viewBox={`-2 -2 ${L + 4} ${W + 4}`}
      >
        <rect
          className="fill-none stroke-border"
          height={W}
          strokeWidth={0.3}
          width={L}
          x={0}
          y={0}
        />
        <line className="stroke-border" strokeWidth={0.3} x1={L / 2} x2={L / 2} y1={0} y2={W} />
        {theirs.map((p) => (
          <rect
            key={p.trackId}
            className="fill-muted"
            height={1.6}
            width={1.6}
            x={p.xM - 0.8}
            y={p.yM - 0.8}
          />
        ))}
        {ours.map((p) => (
          <circle key={p.trackId} className="fill-accent" cx={p.xM} cy={p.yM} r={1} />
        ))}
        {ball ? (
          <circle
            className="fill-foreground stroke-background"
            cx={ball.xM}
            cy={ball.yM}
            r={0.6}
            strokeWidth={0.2}
          />
        ) : null}
      </svg>
      <ul className="flex flex-wrap gap-2" aria-label={t("console.video.moment.legend")}>
        <li>
          <Chip size="sm" variant="soft">
            <Mark className="size-2 bg-accent" />
            <Chip.Label>{t("console.video.moment.ours", { count: ours.length })}</Chip.Label>
          </Chip>
        </li>
        <li>
          <Chip size="sm" variant="soft">
            <span aria-hidden className="size-2 bg-muted" />
            <Chip.Label>{t("console.video.moment.theirs", { count: theirs.length })}</Chip.Label>
          </Chip>
        </li>
        <li>
          <Chip size="sm" variant="soft">
            <Chip.Label>
              {ball ? t("console.video.moment.ball") : t("console.video.moment.noBall")}
            </Chip.Label>
          </Chip>
        </li>
        {d.leftOut ? (
          <li>
            <Chip color="warning" size="sm" variant="soft">
              <Chip.Label>{t("console.video.moment.leftOut", { count: d.leftOut })}</Chip.Label>
            </Chip>
          </li>
        ) : null}
      </ul>
      {!d.surfaceId ? (
        <p className="type-small text-muted">{t("console.video.moment.noField")}</p>
      ) : null}
    </div>
  );
}

/**
 * "Ask about this match": registers the fixture as the page's record for the assistant, and opens
 * it with a question to edit. Only when the server says the feature is available to this person.
 */
export function AskAboutMatch({ fixtureId, label }: { fixtureId: Id<"fixture">; label: string }) {
  const t = useT();
  const assistant = useOptionalAssistant();
  const availability = useAssistantAvailability(!!assistant);
  const on = !!assistant && availability.data?.features?.videoAsk === true;
  useAssistantContext(on ? { kind: "fixture", recordId: fixtureId, label } : null);
  if (!on || aiNotForRole(availability.data)) return null;
  return (
    <AiAction
      action={t("console.video.ask.action")}
      data-testid="ask-about-match"
      onPress={() => assistant.open({ prompt: t("console.video.ask.prompt") })}
    />
  );
}
