import { useT } from "@/lib/i18n";
import type { ParticipantWire, RoomView } from "@academorix/collaboration";
import { Tooltip } from "@heroui/react";

/*
 * Who else is here (spec 047, 1.3): up to five avatars plus "+N", the name on hover / focus,
 * an editing badge in text (never colour alone). While the connection is down the row says
 * "Presence unknown" (1.7); a degraded fan-out says "Presence partial" (3.4).
 */

/** Participant colours (index = `colour` from the server); readable with white initials. */
export const PARTICIPANT_COLOURS = [
  "oklch(0.55 0.17 255)",
  "oklch(0.55 0.17 150)",
  "oklch(0.58 0.19 30)",
  "oklch(0.52 0.2 300)",
  "oklch(0.56 0.15 200)",
  "oklch(0.55 0.19 350)",
  "oklch(0.56 0.14 90)",
  "oklch(0.5 0.12 50)",
] as const;

export const participantColour = (i: number) =>
  PARTICIPANT_COLOURS[((i % PARTICIPANT_COLOURS.length) + PARTICIPANT_COLOURS.length) % 8]!;

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0]![0] ?? "") + (parts.length > 1 ? (parts.at(-1)![0] ?? "") : "")).toUpperCase();
}

const SHOWN = 5;

export function PresenceAvatars({ view, className }: { view: RoomView; className?: string }) {
  const t = useT();
  if (view.status === "unavailable") return null;
  if (view.status === "unknown")
    return (
      <span className={`type-small text-muted ${className ?? ""}`} role="status">
        {t("console.presence.presenceAvatars.presenceUnknown")}
      </span>
    );
  const others = view.others;
  // Over 50 the server lists five and a total (7.2): count the rest from the total.
  const hidden = Math.max(0, (view.truncated ? view.total - 1 : others.length) - SHOWN);
  if (!others.length && !hidden) return null;
  return (
    <div
      aria-label={t(hidden ? "console.presence.alsoHereMore" : "console.presence.alsoHere", {
        names: others
          .map((p) =>
            p.state === "editing" ? t("console.presence.editingSuffix", { name: p.name }) : p.name,
          )
          .join(", "),
        count: hidden,
      })}
      className={`flex items-center gap-2 ${className ?? ""}`}
      role="group"
    >
      <ul className="flex -space-x-2">
        {others.slice(0, SHOWN).map((p) => (
          <li key={p.userId}>
            <ParticipantAvatar p={p} />
          </li>
        ))}
        {hidden ? (
          <li>
            <span
              aria-hidden
              className="inline-flex size-8 items-center justify-center rounded-full bg-surface-secondary type-caption font-medium ring-2 ring-background"
            >
              +{hidden}
            </span>
          </li>
        ) : null}
      </ul>
      {view.status === "partial" ? (
        <span className="type-small text-muted">
          {t("console.presence.presenceAvatars.presencePartial")}
        </span>
      ) : null}
    </div>
  );
}

function ParticipantAvatar({ p }: { p: ParticipantWire }) {
  const t = useT();
  const editing = p.state === "editing";
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={`${p.name}${editing ? ", editing" : ", viewing"}`}
        className="relative inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <span
          aria-hidden
          className="inline-flex size-8 items-center justify-center rounded-full type-caption font-semibold text-white ring-2 ring-background"
          style={{ background: participantColour(p.colour) }}
        >
          {initials(p.name)}
        </span>
        {editing ? (
          <span
            aria-hidden
            className="absolute -bottom-1 -end-1 rounded-control bg-warning px-1 text-[9px] font-semibold leading-3 text-warning-foreground"
          >
            {t("console.care.care.documents.edit")}
          </span>
        ) : null}
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">
        {p.name} · {editing ? "editing" : "viewing"}
      </Tooltip.Content>
    </Tooltip>
  );
}
