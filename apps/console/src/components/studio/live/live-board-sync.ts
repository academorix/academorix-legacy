import { BOARD_SHAPE, isEmptyDoc, readJson, writeJson, type Y } from "@academorix/collaboration";
import type { BoardContent } from "@academorix/domain";

/*
 * The editor ↔ Live Board document binding, without React (use-live-board.ts wires it to the
 * session and the editor; scripts/live-board-sync.test.mjs drives it with plain Yjs documents).
 *
 *   flush   the editor's edits since the last sync → the document, as one diff (origin "local")
 *   pull    after a sync or a remote update: flush first, then read the merged document back
 *
 * The editor is usable while the socket connects, so the first pull may find edits that were
 * never synced: they are the difference between the board as loaded (`base`) and the editor's
 * content now, and are written as such — otherwise reading the document back would drop them.
 */
export class LiveBoardSync {
  private lastSynced: BoardContent | null = null;

  constructor(private readonly base: BoardContent) {}

  /** Nothing to send: the editor shows what the document last held. */
  inSync(present: BoardContent): boolean {
    return present === this.lastSynced;
  }

  /** Write the editor's edits since the last sync into `doc`. No-op before the first pull. */
  flush(doc: Y.Doc, present: BoardContent): void {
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
    if (canEdit && !this.lastSynced && present !== this.base) this.lastSynced = this.base;
    if (canEdit) this.flush(doc, present);
    const next = readJson<BoardContent>(doc, BOARD_SHAPE);
    this.lastSynced = next;
    return next;
  }
}
