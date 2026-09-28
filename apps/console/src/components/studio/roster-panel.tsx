import type { StudioPlayer } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { useDraggable } from "@dnd-kit/core";
import { Grip } from "@gravity-ui/icons";
import { clsx } from "clsx";

import { formatShortDate } from "@/components/dashboard/format";
import { InitialsAvatar } from "@/components/dashboard/ui";

import { PlayerStatus, SelectInput, useTeamSessions } from "./studio-kit";

/** Drag payload for a squad member dragged onto the board or into a lineup. */
export interface PlayerDragData {
  type: "player";
  player: StudioPlayer;
}

export function DraggablePlayer({
  player,
  onBoard,
  disabled,
  idPrefix = "roster",
}: {
  player: StudioPlayer;
  onBoard?: boolean;
  disabled?: boolean;
  idPrefix?: string;
}) {
  // The DragOverlay renders the moving copy; the list item stays put (dimmed).
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `${idPrefix}:${player.athleteId}`,
    data: { type: "player", player } satisfies PlayerDragData,
    disabled,
  });
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex items-center gap-2 rounded-lg border border-transparent px-2 py-1.5",
        !disabled &&
          "cursor-grab hover:border-border hover:bg-surface-secondary active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
      {...attributes}
      {...listeners}
      aria-label={`${player.name}${player.number !== null ? `, number ${player.number}` : ""}${onBoard ? ", on the board" : ""}. Drag onto the board.`}
    >
      {!disabled ? <Grip aria-hidden className="size-3.5 shrink-0 text-muted" /> : null}
      <InitialsAvatar
        className="size-7 shrink-0 text-[11px]"
        text={player.name
          .split(/\s+/)
          .map((w) => w[0] ?? "")
          .join("")
          .slice(0, 2)
          .toUpperCase()}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          {player.number !== null ? (
            <span className="type-data text-muted tabular-nums">#{player.number}</span>
          ) : null}
          <span className="truncate">{player.name}</span>
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1">
          {player.position ? (
            <span className="type-small text-muted">{player.position}</span>
          ) : null}
          {onBoard ? <span className="type-small font-semibold text-success">On board</span> : null}
          <PlayerStatus compact p={player} />
        </span>
      </span>
    </li>
  );
}

/** The squad sidebar: pick a session for RSVP context, drag players onto the board. */
export function RosterPanel({
  teamId,
  eventId,
  onEventChange,
  players,
  onBoard,
  readOnly,
  loading,
}: {
  teamId: Id<"team"> | null;
  eventId: Id<"event"> | null;
  onEventChange: (id: Id<"event"> | null) => void;
  players: readonly StudioPlayer[];
  onBoard: ReadonlySet<string>;
  readOnly: boolean;
  loading: boolean;
}) {
  const { sessions } = useTeamSessions(teamId);
  if (!teamId)
    return (
      <p className="type-small p-3 text-muted">
        This board isn't linked to a team. Pick a team in board settings to drag your squad on.
      </p>
    );
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <SelectInput
        label="Show RSVPs for"
        options={[
          { id: "", label: "No session (availability only)" },
          ...sessions.map((s) => ({
            id: s.id as string,
            label: `${formatShortDate(s.startsAt)} · ${s.title}`,
          })),
        ]}
        value={eventId ?? ""}
        onChange={(v) => onEventChange(v ? (v as Id<"event">) : null)}
      />
      {loading ? (
        <p className="type-small text-muted">Loading squad…</p>
      ) : (
        <ul aria-label="Squad" className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto">
          {players.map((p) => (
            <DraggablePlayer
              key={p.athleteId}
              disabled={readOnly}
              onBoard={onBoard.has(p.athleteId)}
              player={p}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
