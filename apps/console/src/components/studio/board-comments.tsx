import type { ActivityAnchor, ActivityComment } from "@academorix/api";
import { activityKeys } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { useT } from "@/lib/i18n";

import type { BoardPin } from "./board-operations";

/*
 * The board's comments slot (X.76): the board's Activity thread (comments, replies, mentions,
 * reactions, resolve, pin) plus its audit history, in the studio shell's Comments tab. A new
 * comment is pinned to the selected element (or the last point clicked on the board); pinned
 * comments show their number, matching the pin drawn on the canvas, and jump to it.
 * While other people are in the board's presence room the thread (and so the canvas pins)
 * refreshes on a short interval, so collaborators see each other's comments without reloading.
 */
export function BoardComments({
  boardId,
  anchor,
  pins,
  focusId,
  onShowPin,
  collaborating = false,
}: {
  boardId: Id<"board">;
  /** Someone else is in the board's presence room: keep the thread fresh. */
  collaborating?: boolean;
  /** Where a new comment will be pinned, with what it's on; null = not pinned. */
  anchor: { value: ActivityAnchor; caption: string } | null;
  pins: readonly BoardPin[];
  focusId: string | null;
  onShowPin(comment: ActivityComment): void;
}) {
  const t = useT();
  const qc = useQueryClient();
  useEffect(() => {
    if (!collaborating) return;
    // shortcut: polls while others are present; switch to a presence "activity changed" event if the relay grows one.
    const tick = setInterval(
      () => void qc.invalidateQueries({ queryKey: activityKeys.thread("board", boardId) }),
      COLLAB_REFRESH_MS,
    );
    return () => clearInterval(tick);
  }, [collaborating, boardId, qc]);
  const numbers = useMemo(() => new Map(pins.map((p) => [p.id, p.n])), [pins]);
  return (
    <div className="space-y-2 p-3">
      <p className="type-small text-muted">{t("console.studio.comments.hint")}</p>
      <ActivityPanel
        history="studio_board"
        id={boardId}
        pins={{
          anchor,
          focusId,
          onShowPin,
          pinNumber: (id) => numbers.get(id) ?? null,
        }}
        type="board"
      />
    </div>
  );
}

const COLLAB_REFRESH_MS = 15_000;
