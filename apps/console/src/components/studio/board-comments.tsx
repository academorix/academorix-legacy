import type { ActivityAnchor, ActivityComment } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { useMemo } from "react";

import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { useT } from "@/lib/i18n";

import type { BoardPin } from "./board-operations";

/*
 * The board's comments slot (X.76): the board's Activity thread (comments, replies, mentions,
 * reactions, resolve, pin) plus its audit history, in the studio shell's Comments tab. A new
 * comment is pinned to the selected element (or the last point clicked on the board); pinned
 * comments show their number, matching the pin drawn on the canvas, and jump to it.
 */
export function BoardComments({
  boardId,
  anchor,
  pins,
  focusId,
  onShowPin,
}: {
  boardId: Id<"board">;
  /** Where a new comment will be pinned, with what it's on; null = not pinned. */
  anchor: { value: ActivityAnchor; caption: string } | null;
  pins: readonly BoardPin[];
  focusId: string | null;
  onShowPin(comment: ActivityComment): void;
}) {
  const t = useT();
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
