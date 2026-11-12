import { isApiError, type MessageView } from "@academorix/api";
import { useFileDownloadUrl } from "@academorix/api/react";
import {
  formatDuration,
  formatFileSize,
  isImageFile,
  isVoiceNote,
  type DeliveryState,
  type Id,
  type LinkPreview,
  type StoredFile,
} from "@academorix/domain";
import { Check, CheckDouble, Globe, Microphone, Paperclip, Picture, Play } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";

/*
 * What a message carries besides its text, in the console thread (row 2.70): pictures from the
 * files service's 1024 px WebP variant (never the original, EXIF stripped), voice messages with
 * a player that asks for a signed URL only on Play, other files as links signed per read, link
 * previews (the page's own title and a thumbnail the server copied into the academy's private
 * files — the browser never loads a third-party URL), and sent / delivered / read ticks.
 */

/** A message's attachments, each in the form its type calls for. */
export function MessageAttachments({ files }: { files: MessageView["attachments"] }) {
  return (
    <>
      {files.map((f) =>
        isVoiceNote(f) ? (
          <VoiceNote key={f.id} file={f} />
        ) : isImageFile(f) ? (
          <ImageAttachment key={f.id} file={f} />
        ) : (
          <FileAttachment key={f.id} file={f} />
        ),
      )}
    </>
  );
}

/** Why a signed URL isn't there: still being checked, or not readable. */
function useFileProblem(error: unknown, isError: boolean): string | null {
  const tr = useT();
  if (!isError) return null;
  return isApiError(error, "failed_precondition")
    ? tr("console.care.care.messages.fileChecking")
    : tr("console.care.care.messages.fileUnavailable");
}

function FileAttachment({ file }: { file: StoredFile }) {
  const tr = useT();
  const url = useFileDownloadUrl(file.id);
  const problem = useFileProblem(url.error, url.isError);
  const cls = "type-small flex items-center gap-1.5 rounded-md bg-background px-2 py-1";
  return (
    <p className={cls}>
      <Paperclip aria-hidden className="size-3.5 shrink-0" />
      {url.data ? (
        <a
          aria-label={tr("console.care.care.messages.openFile", { name: file.name })}
          className="truncate text-link underline"
          href={url.data.url}
          rel="noopener noreferrer"
          target="_blank"
        >
          <bdi>{file.name}</bdi>
        </a>
      ) : (
        <bdi className="truncate">{file.name}</bdi>
      )}
      <span className="shrink-0 text-muted">· {formatFileSize(file.sizeBytes)}</span>
      {problem ? <span className="shrink-0 text-muted">· {problem}</span> : null}
    </p>
  );
}

/** A picture, drawn from the 1024 px variant; opens the same variant in a new tab. */
function ImageAttachment({ file }: { file: StoredFile }) {
  const tr = useT();
  const signed = useFileDownloadUrl(file.id, "1024");
  const problem = useFileProblem(signed.error, signed.isError);
  if (problem)
    return (
      <p className="type-small flex items-center gap-1.5 rounded-md bg-background px-2 py-1">
        <Picture aria-hidden className="size-3.5 shrink-0" />
        <bdi className="truncate">{file.name}</bdi>
        <span className="shrink-0 text-muted">· {problem}</span>
      </p>
    );
  if (!signed.data)
    return (
      <div
        aria-label={tr("console.care.care.messages.imageLoading", { name: file.name })}
        className="flex h-40 w-64 max-w-full items-center justify-center rounded-md bg-background"
        role="img"
      >
        <Picture aria-hidden className="size-5 text-muted" />
      </div>
    );
  return (
    <a
      aria-label={tr("console.care.care.messages.imageOpen", { name: file.name })}
      className="block overflow-hidden rounded-md bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      href={signed.data.url}
      rel="noopener noreferrer"
      target="_blank"
    >
      <img
        alt={tr("console.care.care.messages.imageAlt", { name: file.name })}
        className="max-h-64 w-auto max-w-full object-cover"
        decoding="async"
        loading="lazy"
        referrerPolicy="no-referrer"
        src={signed.data.url}
      />
    </a>
  );
}

/**
 * A voice message: Play asks for a signed URL (the files service refuses one until the malware
 * scan passed) and shows the browser's own audio player, which is keyboard and screen-reader
 * accessible. The URL is kept for the whole playback so a refresh never restarts the audio.
 */
function VoiceNote({ file }: { file: StoredFile }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const signed = useFileDownloadUrl(open && !url ? file.id : null);
  const problem = useFileProblem(signed.error, open && signed.isError);
  const length = formatDuration(file.durationSeconds ?? 0);
  const fresh = signed.data?.url ?? null;
  useEffect(() => {
    if (open && !url && fresh) setUrl(fresh);
  }, [open, url, fresh]);

  return (
    <div className="space-y-1 rounded-md bg-background px-2 py-1.5">
      {url ? (
        <audio
          autoPlay
          controls
          aria-label={tr("console.care.care.messages.voice.player", { duration: length })}
          className="h-9 w-64 max-w-full"
          preload="none"
          src={url}
          onEnded={() => {
            setOpen(false);
            setUrl(null);
          }}
        />
      ) : (
        <div className="flex items-center gap-2">
          <button
            aria-busy={open && !problem}
            aria-label={
              open && !problem
                ? tr("console.care.care.messages.voice.loading")
                : tr("console.care.care.messages.voice.play", { duration: length })
            }
            className="flex size-8 items-center justify-center rounded-full bg-surface-secondary hover:bg-surface-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            type="button"
            onClick={() => (problem ? setOpen(false) : setOpen(true))}
          >
            <Play aria-hidden className={clsx("size-4", open && !problem && "animate-pulse")} />
          </button>
          <Microphone aria-hidden className="size-3.5 text-muted" />
          <span className="type-small flex-1">{tr("console.care.care.messages.voice.label")}</span>
          <span className="type-small text-muted">{length}</span>
        </div>
      )}
      {problem ? (
        <p aria-live="polite" className="type-small text-muted">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** A link's preview: the page's own title, description and site, with a copied thumbnail. */
export function LinkCard({ link }: { link: LinkPreview }) {
  const tr = useT();
  const thumb = useFileDownloadUrl(link.imageFileId as Id<"file"> | null, "256");
  return (
    <a
      aria-label={tr("console.care.care.messages.linkLabel", {
        title: link.title,
        host: link.host,
      })}
      className="flex gap-2.5 rounded-md border border-border bg-background p-2 hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      href={link.url}
      rel="noopener noreferrer nofollow"
      target="_blank"
    >
      {thumb.data ? (
        <img
          alt=""
          className="size-14 shrink-0 rounded-md object-cover"
          decoding="async"
          loading="lazy"
          referrerPolicy="no-referrer"
          src={thumb.data.url}
        />
      ) : null}
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="type-small line-clamp-2 block font-medium">{link.title}</span>
        {link.description ? (
          <span className="type-small line-clamp-2 block text-muted">{link.description}</span>
        ) : null}
        <span className="type-small flex items-center gap-1 text-muted">
          <Globe aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{link.siteName ?? link.host}</span>
        </span>
      </span>
    </a>
  );
}

const DELIVERY_KEY = {
  sent: "console.care.care.messages.delivery.sent",
  delivered: "console.care.care.messages.delivery.delivered",
  read: "console.care.care.messages.delivery.read",
} as const;

/**
 * Where one of my messages stands: one tick (sent), two (delivered), two in the link colour
 * (read) — always with the words, so colour is never the only signal.
 */
export function DeliveryTicks({
  delivery,
  summary,
}: {
  delivery: DeliveryState | null;
  summary: string | null;
}) {
  const tr = useT();
  const state = delivery ?? "sent";
  const Tick = state === "sent" ? Check : CheckDouble;
  return (
    <span className="inline-flex items-center gap-1">
      <Tick aria-hidden className={clsx("size-3.5", state === "read" && "text-link")} />
      <span>{summary ?? tr(DELIVERY_KEY[state])}</span>
    </span>
  );
}
