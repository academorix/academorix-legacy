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
import {
  ArrowUpRightFromSquare,
  Check,
  CheckDouble,
  Globe,
  Microphone,
  Paperclip,
  Picture,
  Play,
} from "@gravity-ui/icons";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { ExternalLink } from "@/components/platform/external-link";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import { formatDateTime } from "@/components/dashboard/format";
import { useI18n, useT } from "@/components/i18n/i18n";

import { whenWords } from "./messages-model";
import { useNow } from "@/hooks/use-now";

/*
 * What a message carries besides its text, in the console thread (row 2.70): pictures from the
 * files service's 1024 px WebP variant (never the original, EXIF stripped), voice messages with
 * a player that asks for a signed URL only on Play, other files as links signed per read, link
 * previews (the page's own title and a thumbnail the server copied into the academy's private
 * files — the browser never loads a third-party URL), and sent / delivered / read ticks.
 */

/**
 * One message bubble: the author's name and the time in words above or below, one tight corner
 * toward the speaker (the allow-listed exception to the radius roles). Mine sit at the end side.
 */
export function MessageBubble({
  mine,
  author,
  sentAt,
  edited,
  children,
  footer,
}: {
  mine: boolean;
  author: string;
  sentAt: string;
  edited: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const openedAt = useNow();
  const tr = useT();
  const { formatLocale } = useI18n();
  const words = whenWords(sentAt, new Date(openedAt), formatLocale);
  return (
    <div
      className={clsx(
        "max-w-[85%] space-y-1.5 rounded-2xl px-3.5 py-2.5 md:max-w-[75%]",
        mine ? "rounded-ee-sm bg-surface-secondary" : "rounded-ss-sm border border-border",
      )}
    >
      <p className="type-label flex flex-wrap items-baseline gap-x-2 text-muted">
        <bdi className="font-medium text-foreground">
          {mine ? tr("console.care.care.messages.you") : author}
        </bdi>
        <time dateTime={sentAt} title={formatDateTime(sentAt)}>
          {words}
        </time>
        {edited ? <span>{tr("console.care.care.messages.edited")}</span> : null}
      </p>
      {children}
      {footer ? (
        <p className="type-small flex flex-wrap items-center justify-end gap-2 text-muted">
          {footer}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The scan state of an attachment and the id it may be opened with: a file opens only once the
 * scan says clean, so the signed link is never asked for before then.
 */
function useAttachment(file: StoredFile) {
  const scan = useFileScan(file.id);
  const helpKey = fileScanHelpKey(scan.state);
  return { scan, openId: scan.canOpen ? file.id : null, helpKey };
}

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
  const { scan, openId, helpKey } = useAttachment(file);
  const url = useFileDownloadUrl(openId);
  const problem = useFileProblem(url.error, url.isError);
  return (
    <div className="type-small space-y-1 rounded-md bg-background px-2 py-1">
      <p className="flex flex-wrap items-center gap-1.5">
        <Paperclip aria-hidden className="size-3.5 shrink-0" />
        {url.data ? (
          <ExternalLink className="truncate" href={url.data.url}>
            <bdi>{file.name}</bdi>
          </ExternalLink>
        ) : (
          <bdi className="truncate">{file.name}</bdi>
        )}
        <span className="shrink-0 text-muted">· {formatFileSize(file.sizeBytes)}</span>
        <FileScanChip state={scan.state} />
        {problem && scan.canOpen ? <span className="shrink-0 text-muted">· {problem}</span> : null}
      </p>
      {helpKey ? <p className="text-muted">{tr(helpKey)}</p> : null}
    </div>
  );
}

/** A picture, drawn from the 1024 px variant; opens the same variant in a new tab. */
function ImageAttachment({ file }: { file: StoredFile }) {
  const tr = useT();
  const { scan, openId, helpKey } = useAttachment(file);
  const signed = useFileDownloadUrl(openId, "1024");
  const problem = useFileProblem(signed.error, signed.isError);
  if (!scan.canOpen || problem)
    return (
      <div className="type-small space-y-1 rounded-md bg-background px-2 py-1">
        <p className="flex flex-wrap items-center gap-1.5">
          <Picture aria-hidden className="size-3.5 shrink-0" />
          <bdi className="truncate">{file.name}</bdi>
          <FileScanChip state={scan.state} />
          {problem && scan.canOpen ? (
            <span className="shrink-0 text-muted">· {problem}</span>
          ) : null}
        </p>
        {helpKey ? <p className="text-muted">{tr(helpKey)}</p> : null}
      </div>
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
  const { scan, openId, helpKey } = useAttachment(file);
  const signed = useFileDownloadUrl(open && !url ? openId : null);
  const problem = useFileProblem(signed.error, open && signed.isError);
  const length = formatDuration(file.durationSeconds ?? 0);
  const fresh = signed.data?.url ?? null;
  // Keep the first signed address while open (a guarded set while rendering: false after it).
  if (open && !url && fresh) setUrl(fresh);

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
            disabled={!scan.canOpen}
            onClick={() => (problem ? setOpen(false) : setOpen(true))}
          >
            <Play aria-hidden className={clsx("size-4", open && !problem && "animate-pulse")} />
          </button>
          <Microphone aria-hidden className="size-3.5 text-muted" />
          <span className="type-small flex-1">{tr("console.care.care.messages.voice.label")}</span>
          <span className="type-small text-muted">{length}</span>
          {scan.canOpen ? null : <FileScanChip state={scan.state} />}
        </div>
      )}
      {helpKey && !url ? <p className="type-small text-muted">{tr(helpKey)}</p> : null}
      {problem ? (
        <p aria-live="polite" className="type-small text-muted">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** True for an absolute https address (the only scheme a link preview may open). */
const isHttpsUrl = (url: string): boolean => {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

/** A link's preview: the page's own title, description and site, with a copied thumbnail. */
export function LinkCard({ link }: { link: LinkPreview }) {
  const tr = useT();
  const thumb = useFileDownloadUrl(link.imageFileId as Id<"file"> | null, "256");
  // The server unfurls https only; a preview with any other scheme is not drawn as a link.
  if (!isHttpsUrl(link.url)) return null;
  return (
    <a
      aria-label={tr("console.care.care.messages.linkLabel", {
        title: link.title,
        host: link.host,
      })}
      className="flex gap-2.5 rounded-md border border-border bg-background p-2 hover:bg-surface-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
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
          <ArrowUpRightFromSquare aria-hidden className="size-3 shrink-0 rtl:-scale-x-100" />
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
