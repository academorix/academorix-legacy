import {
  ASSISTANT_ATTACHMENT_LIMITS,
  attachmentNoticeKey,
  attachmentPercent,
  attachmentProblem,
  attachmentStateKey,
  attachmentWaitKey,
  type AttachmentDraft,
  type AttachmentNotice,
  type AttachmentsBlocked,
  type TurnAttachment,
} from "./assistant-attachments";
import type { Turn } from "./assistant-turns";

/*
 * What the assistant composers show about attachments (ACA-1513), pure and shared by the console
 * panel and the mobile sheet (assistant-attachment-view.test.ts): each chip's size and state line,
 * the words under a refused chip, the line beside Send while it waits, the typed refusal under a
 * sent question, the sent bubble's files and the limits hint. The apps format sizes and percents
 * in the person's language (`AttachmentFormat`) and look the keys up in their own catalogue.
 */

/** How an app writes a file size ("2.4 MB") and a whole percent ("40%") in the person's language. */
export interface AttachmentFormat {
  size(bytes: number): string;
  percent(whole: number): string;
}

/** A catalogue key this view hands back. */
export type AttachmentWordKey =
  | ReturnType<typeof attachmentNoticeKey>
  | ReturnType<typeof attachmentStateKey>
  | ReturnType<typeof attachmentWaitKey>;

/** One line of words: a catalogue key with its values, or the server's own words. */
export type AttachmentLine =
  | { key: AttachmentWordKey; vars: Readonly<Record<string, string | number>> }
  | { text: string };

/** The words of a notice, with the limits it names (size and count are the server's numbers). */
export function attachmentNoticeLine(
  notice: AttachmentNotice,
  f: AttachmentFormat,
): AttachmentLine {
  const key = attachmentNoticeKey(notice);
  if (notice === "size")
    return { key, vars: { size: f.size(ASSISTANT_ATTACHMENT_LIMITS.maxBytes) } };
  if (notice === "count") return { key, vars: { count: ASSISTANT_ATTACHMENT_LIMITS.maxFiles } };
  return { key, vars: {} };
}

/** One chip as the composer draws it. */
export interface AttachmentChipView {
  key: string;
  name: string;
  mime: string;
  /** "2.4 MB". */
  size: string;
  state: AttachmentDraft["state"];
  /** "Uploading… 40%", "Checking for viruses…", "Ready to send", "Not attached". */
  stateLine: { key: ReturnType<typeof attachmentStateKey>; vars: Readonly<Record<string, string>> };
  /** Why a refused chip can't go (danger text under the chips); null while it can. */
  problem: AttachmentLine | null;
}

export function attachmentChipView(d: AttachmentDraft, f: AttachmentFormat): AttachmentChipView {
  const p = attachmentProblem(d);
  return {
    key: d.key,
    name: d.name,
    mime: d.mime,
    size: f.size(d.sizeBytes),
    state: d.state,
    stateLine: {
      key: attachmentStateKey(d.state),
      vars: d.state === "uploading" ? { percent: f.percent(attachmentPercent(d)) } : {},
    },
    problem: p ? (p.notice ? attachmentNoticeLine(p.notice, f) : { text: p.message }) : null,
  };
}

/** The line beside Send while it waits for the files (null when it doesn't). */
export function attachmentWaitLine(
  blocked: AttachmentsBlocked | null,
  f: AttachmentFormat,
): AttachmentLine | null {
  if (!blocked) return null;
  return blocked === "web"
    ? attachmentNoticeLine("web", f)
    : { key: attachmentWaitKey(blocked), vars: {} };
}

/**
 * The server's typed refusal of a sent question's files, shown under it as a danger notice
 * ("Academorix AI didn't read these files") in our own words, with no retry. Null for any other
 * answer (a credit stop keeps its paused state).
 */
export function attachmentRefusalView(
  turn: Pick<Turn, "status" | "attachmentRefusal">,
  f: AttachmentFormat,
): { title: "ai.attach.refusedTitle"; body: AttachmentLine } | null {
  if (turn.status !== "failed" || !turn.attachmentRefusal) return null;
  return { title: "ai.attach.refusedTitle", body: attachmentNoticeLine(turn.attachmentRefusal, f) };
}

/** The sent bubble's files: name and size, no preview. */
export function sentAttachmentsView(
  turn: Pick<Turn, "attachments">,
  f: AttachmentFormat,
): { count: number; items: { name: string; mime: string; size: string }[] } | null {
  const list = turn.attachments ?? [];
  if (!list.length) return null;
  return {
    count: list.length,
    items: list.map((a: TurnAttachment) => ({
      name: a.name,
      mime: a.mime,
      size: f.size(a.sizeBytes),
    })),
  };
}

/** The limits hint's values: the server's size and count. */
export function attachmentHintVars(f: AttachmentFormat): { size: string; count: number } {
  return {
    size: f.size(ASSISTANT_ATTACHMENT_LIMITS.maxBytes),
    count: ASSISTANT_ATTACHMENT_LIMITS.maxFiles,
  };
}

/**
 * A turn as it may be kept between reloads: the files' names stay in memory only (never in a
 * saved conversation or session storage), so they are dropped here.
 */
export function turnWithoutAttachmentNames<T extends Pick<Turn, "attachments">>(
  turn: T,
): Omit<T, "attachments"> {
  const { attachments: _names, ...kept } = turn;
  return kept;
}
