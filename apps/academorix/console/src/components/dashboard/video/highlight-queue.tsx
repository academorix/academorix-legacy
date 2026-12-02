import { isApiError, type HighlightReelView } from "@academorix/api";
import {
  useApproveHighlight,
  useFlag,
  useHighlightQueue,
  useHighlightReview,
  usePlayHighlight,
  useRejectHighlight,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { CircleCheck, EyeSlash, Play, ShieldCheck } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { AiMark } from "@/components/platform/ai-mark";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useT, useTn } from "@/components/i18n/i18n";

import { formatDate, formatNumber } from "../format";
import { DetailSkeleton, ErrorNote, PageHeader, Panel } from "../ui";
import { ProcessedInNotice } from "./processed-in-notice";
import { SampleResultNotice } from "./sample-result-notice";

/*
 * /competition/video/highlights — the coach's highlight reel approval queue (video.highlights).
 * Each reel shows one player; everyone who isn't a confirmed, video-consented player is blurred
 * by the clip step. The coach previews the reel (a five-minute signed link) and approves it for
 * the player's family with the single-use token of this review, or keeps it from them (its files
 * are deleted). Behind `video.highlights`; the server decides who may approve, this screen only
 * hides. One Volt action per reel: "Share with the family".
 */

const seconds = (ms: number) => formatNumber(ms / 1000, { maximumFractionDigits: 0 });

export function HighlightQueueRoute() {
  const t = useT();
  const tn = useTn();
  const highlights = useFlag("video.highlights") === true;
  const analysis = useFlag("video.analysis") === true;
  const on = highlights && analysis;
  const q = useHighlightQueue(on);
  const title = t("console.video.highlights.title");
  if (!on)
    return (
      <EmptyState
        title={t("console.video.highlights.off.title")}
        why={t("console.video.highlights.off.body")}
      />
    );
  return (
    <div className="space-y-6">
      <PageHeader description={t("console.video.highlights.subtitle")} title={title} />
      <p className="type-small flex items-center gap-1.5 text-muted">
        <ShieldCheck aria-hidden className="size-3.5" />
        {tn("console.video.highlights.privacyNote")}
      </p>
      {q.isError ? (
        <Panel title={title}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : q.isPending ? (
        <DetailSkeleton label={t("console.video.highlights.loading")} rows={4} />
      ) : q.data.length === 0 ? (
        <EmptyState
          title={t("console.video.highlights.empty.title")}
          why={t("console.video.highlights.empty.body")}
        />
      ) : (
        <ul aria-label={t("console.video.highlights.listLabel")} className="space-y-4">
          {q.data.map((r) => (
            <li key={r.id}>
              <ReelCard reel={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReelCard({ reel: r }: { reel: HighlightReelView }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Panel
      action={
        open ? null : (
          <Button variant="secondary" onPress={() => setOpen(true)}>
            {t("console.video.highlights.review")}
          </Button>
        )
      }
      description={t("console.video.highlights.summary", {
        date: formatDate(r.startsAt),
        clips: r.clipCount,
        seconds: seconds(r.durationMs),
      })}
      title={t("console.video.highlights.reelOf", { name: r.firstName })}
    >
      {/* A section notice: each reel carries its own server marker. */}
      <SampleResultNotice className="mb-3" sample={r.sample} />
      {/* Where this reel was processed (its analysis and its cut): the server's answer. */}
      <ProcessedInNotice className="mb-3" processedIn={r.processedIn} />
      <ul aria-label={t("console.video.highlights.clipsLabel")} className="flex flex-wrap gap-2">
        {r.clips.map((c) => (
          <li key={c.id}>
            <Chip size="sm" variant="soft">
              <Chip.Label>
                {t(`console.video.highlights.kind.${c.kind}`)} ·{" "}
                {t("console.video.highlights.at", { minute: Math.floor(c.eventTMs / 60_000) + 1 })}
              </Chip.Label>
            </Chip>
          </li>
        ))}
      </ul>
      <p className="type-small mt-3 flex items-center gap-1.5 text-muted">
        <EyeSlash aria-hidden className="size-3.5" />
        {t("console.video.highlights.blurred", { count: r.blurredTracks })}{" "}
        {t("console.video.highlights.othersVisible", { count: r.othersVisible })}
      </p>
      {open ? <ReelReview reelId={r.id} onDone={() => setOpen(false)} /> : null}
    </Panel>
  );
}

function ReelReview({ reelId, onDone }: { reelId: Id<"highlightReel">; onDone: () => void }) {
  const t = useT();
  const review = useHighlightReview(reelId);
  const play = usePlayHighlight();
  const approve = useApproveHighlight();
  const reject = useRejectHighlight();
  const [url, setUrl] = useState<string | null>(null);

  if (review.isError)
    return <ErrorNote error={review.error} onRetry={() => void review.refetch()} />;
  if (review.isPending)
    return <DetailSkeleton label={t("console.video.highlights.loading")} rows={2} />;
  const token = review.data.approvalToken;

  const preview = async () => {
    try {
      setUrl((await play.mutateAsync(reelId)).url);
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.highlights.previewFailed"));
    }
  };
  const share = async () => {
    if (!token) return;
    try {
      await approve.mutateAsync({ id: reelId, approvalToken: token });
      notify.success(t("console.video.highlights.shared"));
      onDone();
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.highlights.shareFailed"));
      void review.refetch();
    }
  };
  const keepBack = async () => {
    try {
      await reject.mutateAsync({ id: reelId });
      notify.success(t("console.video.highlights.rejected"));
      onDone();
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.highlights.rejectFailed"));
    }
  };

  return (
    <div className="mt-4 space-y-3 border-t border-separator pt-4">
      {url ? (
        // No audio track (the clip step drops it), so there is nothing to caption.
        <video
          aria-label={t("console.video.highlights.player")}
          className="aspect-video w-full max-w-xl rounded-surface bg-surface-secondary"
          controls
          playsInline
          preload="metadata"
          src={url}
        />
      ) : (
        <Button isPending={play.isPending} variant="secondary" onPress={() => void preview()}>
          <Play aria-hidden className="size-4" />
          {t("console.video.highlights.preview")}
        </Button>
      )}
      <p className="type-small text-muted">{t("console.video.highlights.checkNote")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          isDisabled={!token}
          isPending={approve.isPending}
          variant="primary"
          onPress={() => void share()}
        >
          <AiMark className="me-1" size={16} />
          {t("console.video.highlights.share")}
        </Button>
        <Button isPending={reject.isPending} variant="tertiary" onPress={() => void keepBack()}>
          {t("console.video.highlights.reject")}
        </Button>
      </div>
      {!token ? (
        <p className="type-small flex items-center gap-1.5 text-muted">
          <CircleCheck aria-hidden className="size-3.5" />
          {t("console.video.highlights.decided")}
        </p>
      ) : null}
    </div>
  );
}
