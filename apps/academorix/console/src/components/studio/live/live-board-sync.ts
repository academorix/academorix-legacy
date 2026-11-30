import { BOARD_SHAPE, isEmptyDoc, readJson, writeJson, type Y } from "@academorix/collaboration";

/** The origin a relayed update is applied with; the editor's binding loads it from here, lazily. */
export { REMOTE } from "@academorix/collaboration";
import type { BoardContent } from "@academorix/domain";

/*
 * The editor ↔ Live Board document binding, without React (use-live-board.ts wires it to the
 * session and the editor, importing this module only once a Live Board session exists, so Yjs
 * never loads for a solo editor; scripts/__tests__/live-board-sync.test.mjs drives it with plain Yjs
 * documents).
 *
 *   schedule  batch the editor's changes: one flush per BATCH_MS (a drag stays under the
 *             server's rate limit)
 *   flush     the editor's edits since the last sync → the document, as one diff (origin "local")
 *   pull      after a sync or a remote update: flush first, then read the merged document back
 *
 * flush and pull drop a queued batch: pull has written the pending edits itself, and a batch
 * firing after it — before the editor re-renders with the merged board — would diff the merged
 * board against the editor's pre-merge content and undo the remote change (delete another
 * coach's new player, restore old values) on every client.
 *
 * The editor is usable while the socket connects, so the first pull may find edits that were
 * never synced: they are the difference between the board as loaded (`base`) and the editor's
 * content now, and are written as such — otherwise reading the document back would drop them.
 */
/** One flush per this many ms while the editor changes. */
export const BATCH_MS = 50;

/** setTimeout / clearTimeout, injectable for tests. */
export interface BatchTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: BatchTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class LiveBoardSync {
  private lastSynced: BoardContent | null = null;
  private pending: unknown = null;

  constructor(
    private readonly base: BoardContent,
    private readonly timers: BatchTimers = realTimers,
  ) {}

  /** Queue `run` (the editor's flush) unless a batch is already queued. */
  schedule(run: () => void): void {
    if (this.pending !== null) return;
    this.pending = this.timers.set(() => {
      this.pending = null;
      run();
    }, BATCH_MS);
  }

  /** Drop a queued batch (unmount, or its edits were just written). */
  cancel(): void {
    if (this.pending === null) return;
    this.timers.clear(this.pending);
    this.pending = null;
  }

  /** Nothing to send: the editor shows what the document last held. */
  inSync(present: BoardContent): boolean {
    return present === this.lastSynced;
  }

  /** Write the editor's edits since the last sync into `doc`. No-op before the first pull. */
  flush(doc: Y.Doc, present: BoardContent): void {
    this.cancel();
    if (!this.lastSynced || present === this.lastSynced) return;
    writeJson(doc, BOARD_SHAPE, this.lastSynced, present, "local");
    this.lastSynced = present;
  }

  /**
   * The document's content for the editor after a sync or a remote update, with this editor's
   * own edits merged in (editors only). Null while the document has not been seeded.
   */
  pull(doc: Y.Doc, present: BoardContent, canEdit: boolean): BoardContent | null {
    if (isEmptyDoc(doc)) return null;
    this.cancel();
    if (canEdit && !this.lastSynced && present !== this.base) this.lastSynced = this.base;
    if (canEdit) this.flush(doc, present);
    const next = readJson<BoardContent>(doc, BOARD_SHAPE);
    this.lastSynced = next;
    return next;
  }
}
