import type { CommunityMedia, CommunitySharedPost } from "@academorix/api";
import { Clock, Play } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { AudienceLabel, Author } from "./kit";
import { canPlayNatively } from "./playback";

/*
 * A post's media. Photos come as short-lived signed URLs (`url` is null while the file is still
 * being checked: a "preparing" tile, never a broken image). Video plays only when this browser can
 * decode the URL's format itself; otherwise the tile says where to watch (no HLS library, spec 055).
 */

/** A `<video>` for a URL this browser can play, or the "open in the mobile app" tile. */
export function VideoPlayer({
  url,
  label,
  className,
}: {
  url: string | null;
  label: string;
  className?: string;
}) {
  const t = useT();
  // Each read signs a new link (15 minutes). The player keeps the one it started on, so a
  // refetch never restarts the video, and takes the newest only after the old one failed.
  const [src, setSrc] = useState(url);
  const [failed, setFailed] = useState(false);
  if (url && (!src || (failed && url !== src))) {
    setSrc(url);
    setFailed(false);
  }
  const playable = useMemo(() => {
    if (!src || typeof document === "undefined") return false;
    const probe = document.createElement("video");
    return canPlayNatively(src, (type) => probe.canPlayType(type));
  }, [src]);
  if (playable && src)
    return (
      <video
        aria-label={label}
        className={clsx("w-full rounded-surface bg-surface-secondary", className)}
        controls
        onError={() => setFailed(true)}
        playsInline
        preload="metadata"
        src={src}
      >
        <track kind="captions" />
      </video>
    );
  return (
    <div
      className={clsx(
        "flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-surface border border-separator bg-surface-secondary p-4 text-center",
        className,
      )}
      role="group"
      aria-label={label}
    >
      <Play aria-hidden className="size-6 text-muted" />
      <p className="font-medium">{t("console.community.media.openInApp")}</p>
      <p className="type-small max-w-xs text-muted">{t("console.community.media.openInAppWhy")}</p>
    </div>
  );
}

export function MediaGrid({ media }: { media: readonly CommunityMedia[] }) {
  const t = useT();
  if (media.length === 0) return null;
  const photos = media.filter((m) => m.kind === "image");
  const cols = photos.length === 1 ? "grid-cols-1" : "grid-cols-2";
  return (
    <div className="space-y-2">
      {media.some((m) => m.kind === "video")
        ? media
            .filter((m) => m.kind === "video")
            .map((m, i) =>
              m.ready && m.url ? (
                <VideoPlayer key={`v${i}`} label={t("console.community.media.clip")} url={m.url} />
              ) : (
                <Preparing key={`v${i}`} label={t("console.community.media.preparingClip")} />
              ),
            )
        : null}
      {photos.length ? (
        <ul className={clsx("grid gap-1", cols)}>
          {photos.map((m, i) => (
            <li key={i} className="overflow-hidden rounded-surface bg-surface-secondary">
              {m.ready && m.url ? (
                <img
                  alt={t("console.community.media.photoOf", { n: i + 1, total: photos.length })}
                  className={clsx(
                    "w-full object-cover",
                    photos.length === 1 ? "max-h-[28rem]" : "aspect-square",
                  )}
                  loading="lazy"
                  src={m.url}
                />
              ) : (
                <Preparing
                  label={t("console.community.media.preparing")}
                  square={photos.length > 1}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Preparing({ label, square }: { label: string; square?: boolean }) {
  return (
    <div
      className={clsx(
        "flex w-full flex-col items-center justify-center gap-2 p-4 text-muted",
        square ? "aspect-square" : "aspect-video",
      )}
      role="status"
    >
      <Clock aria-hidden className="size-5" />
      <span className="type-small">{label}</span>
    </div>
  );
}

/** A shared post inside a post: the original's author, words and media, or a plain "isn't available". */
export function SharedEmbed({ post }: { post: CommunitySharedPost }) {
  const t = useT();
  if (!post.available || !post.author)
    return (
      <div className="type-small rounded-surface border border-dashed border-separator p-3 text-muted">
        {t("console.community.shared.unavailable")}
      </div>
    );
  return (
    <div className="space-y-2 rounded-surface border border-separator p-3">
      <Author author={post.author} />
      {post.audience ? (
        <p className="type-small text-muted">
          <AudienceLabel label={post.audience.label} path={post.audience.scopePath} />
        </p>
      ) : null}
      {post.body ? (
        <p className="type-small whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
          {post.body}
        </p>
      ) : null}
      <MediaGrid media={post.media} />
    </div>
  );
}
