import type { StudioPlayer } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { useDraggable } from "@dnd-kit/core";
import { Grip } from "@gravity-ui/icons";
import { clsx } from "clsx";

import { formatShortDate } from "@/components/dashboard/format";
import { InitialsAvatar } from "@/components/dashboard/ui";
import { useT } from "@/lib/i18n";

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
  const t = useT();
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
          "cursor-grab hover:border-border hover:bg-surface-secondary active:cursor-grabbing touch-none",
        isDragging && "opacity-40",
      )}
      {...attributes}
      {...listeners}
      aria-label={t("console.studio.roster.dragLabel", {
        player: `${player.name}${player.number !== null ? t("console.studio.roster.numberSuffix", { n: player.number }) : ""}${onBoard ? t("console.studio.roster.onBoardSuffix") : ""}`,
      })}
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
          {onBoard ? (
            <span className="type-small font-semibold text-success">
              {t("console.studio.roster.onBoard")}
            </span>
          ) : null}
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
  const t = useT();
  const { sessions } = useTeamSessions(teamId);
  if (!teamId)
    return <p className="type-small p-3 text-muted">{t("console.studio.roster.noTeam")}</p>;
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <SelectInput
        label={t("console.studio.roster.showRsvpsFor")}
        options={[
          { id: "", label: t("console.studio.roster.noSession") },
          ...sessions.map((s) => ({
            id: s.id as string,
            label: `${formatShortDate(s.startsAt)} · ${s.title}`,
          })),
        ]}
        value={eventId ?? ""}
        onChange={(v) => onEventChange(v ? (v as Id<"event">) : null)}
      />
      {loading ? (
        <p className="type-small text-muted">{t("console.studio.roster.loadingSquad")}</p>
      ) : (
        <ul
          aria-label={t("console.studio.roster.squad")}
          className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto"
        >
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
