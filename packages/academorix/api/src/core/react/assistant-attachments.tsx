import { ASSISTANT_ATTACHMENT_PURPOSE, type Id } from "@academorix/domain";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";

import {
  admitAttachments,
  attachmentFailure,
  attachmentsReducer,
  attachmentsToSend,
  type AttachmentDraft,
} from "../insights/assistant-attachments";
import { isUploadAborted, type UploadSource } from "../platform/files";
import { useFileUpload } from "./files";

/*
 * The assistant composer's attachments (ACA-1513), for the console panel and the mobile sheet:
 * `add(files)` checks each file against the server's rule, then uploads it to the files service
 * (purpose `assistant_attachment`) with progress and follows its virus scan; `remove(key)` stops an
 * upload and drops the chip before the question is sent; `clear()` after sending. `send` says
 * which file ids the next question carries, or why Send waits. Nothing here is cached or stored:
 * the chips live in the composer, the server keeps the file for a day and checks it again on
 * every question.
 */

/** How many back-off rounds a scan is followed before the chip says it is not ready. */
const SCAN_ROUNDS = 3;

export interface UseAssistantAttachments {
  drafts: readonly AttachmentDraft[];
  /** Check and upload the picked files (refused ones stay as failed chips saying why). */
  add(files: readonly UploadSource[]): void;
  /** Stop the upload (if running) and drop the chip. */
  remove(key: string): void;
  /** Drop every chip (after the question went). */
  clear(): void;
  /** The ids the next question carries, or why Send waits (`web`: files on a web question). */
  send: ReturnType<typeof attachmentsToSend>;
}

let seq = 0;

export function useAssistantAttachments(
  /** "Search the web" is on: a web question never carries files. */
  opts: { web?: boolean } = {},
): UseAssistantAttachments {
  const web = opts.web === true;
  const upload = useFileUpload({ purpose: ASSISTANT_ATTACHMENT_PURPOSE });
  const [drafts, dispatch] = useReducer(attachmentsReducer, []);
  // The chips as `add` last saw them (kept current by each change and by the render's result).
  const held = useRef<readonly AttachmentDraft[]>(drafts);
  useEffect(() => {
    held.current = drafts;
  }, [drafts]);
  const live = useRef(new Map<string, AbortController>());

  // Leaving the composer stops every upload still running.
  useEffect(() => {
    const running = live.current;
    return () => {
      for (const c of running.values()) c.abort();
      running.clear();
    };
  }, []);

  const run = useCallback(
    async (key: string, file: UploadSource) => {
      const ctl = new AbortController();
      live.current.set(key, ctl);
      try {
        const ref = await upload.upload(file, {
          signal: ctl.signal,
          onProgress: (fraction) => dispatch({ t: "progress", key, fraction }),
        });
        dispatch({ t: "uploaded", key, fileId: ref.id, status: ref.status });
        let status = ref.status;
        for (
          let round = 0;
          round < SCAN_ROUNDS && (status === "scanning" || status === "pending");
          round++
        ) {
          status = await upload.pollStatus(ref.id as Id<"file">, { signal: ctl.signal });
        }
        if (status === "scanning" || status === "pending")
          dispatch({ t: "failed", key, notice: "notReady" });
        else dispatch({ t: "scanned", key, status });
      } catch (e) {
        if (isUploadAborted(e) || ctl.signal.aborted) return;
        dispatch({ t: "failed", key, ...attachmentFailure(e) });
      } finally {
        live.current.delete(key);
      }
    },
    [upload],
  );

  const add = useCallback(
    (files: readonly UploadSource[]) => {
      const { accepted, refused } = admitAttachments(held.current, files, () => `att-${++seq}`);
      const added = [...accepted.map((a) => a.draft), ...refused];
      // Two picks before the next render still share the five a question carries.
      held.current = [...held.current, ...added];
      dispatch({ t: "add", drafts: added });
      for (const a of accepted) void run(a.draft.key, a.file);
    },
    [run],
  );

  const remove = useCallback((key: string) => {
    live.current.get(key)?.abort();
    live.current.delete(key);
    held.current = held.current.filter((d) => d.key !== key);
    dispatch({ t: "remove", key });
  }, []);

  const clear = useCallback(() => {
    for (const c of live.current.values()) c.abort();
    live.current.clear();
    held.current = [];
    dispatch({ t: "clear" });
  }, []);

  const send = useMemo(() => attachmentsToSend(drafts, { web }), [drafts, web]);
  return useMemo(() => ({ drafts, add, remove, clear, send }), [drafts, add, remove, clear, send]);
}
