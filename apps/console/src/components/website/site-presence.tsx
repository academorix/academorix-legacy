import { usePresenceRoom } from "@academorix/api/react";
import { roomId, type RoomId, type RoomView } from "@academorix/collaboration";
import { useTenant } from "@academorix/tenancy";
import { Pencil } from "@gravity-ui/icons";
import { createContext, useContext, type ReactNode } from "react";

import { PresenceLiveRegion } from "@/components/dashboard/presence/live-region";
import { PresenceAvatars } from "@/components/dashboard/presence/presence-avatars";
import { useT } from "@/lib/i18n";

/*
 * Who else has the Website editor open (plan sites-builder-2026-11-12 §3 "Presence (3a only)";
 * ui.md §5d "Presence markers"). One `site:<tenant id>` Room per academy, admitted by marketing
 * (`site.content.edit` + `sites.builder`, re-checked every minute), joined while the editor is
 * open. A member reads as "editing" while they have something selected. A Presence Event carries
 * identity and state only (`isContentFree`), never which section: so the marker says who is
 * editing the website, not where. No shared draft, no cursors: the save's version guard is the
 * real protection, and it reloads with a notice on a conflict.
 */

interface SitePresence {
  room: RoomId | null;
  view: RoomView | null;
}

const SitePresenceContext = createContext<SitePresence>({ room: null, view: null });

export function SitePresenceProvider({
  editing,
  children,
}: {
  editing: boolean;
  children: ReactNode;
}) {
  const { tenant } = useTenant();
  const room = tenant ? roomId("site", tenant.id) : null;
  const view = usePresenceRoom(room, { editing });
  return (
    <SitePresenceContext.Provider value={{ room, view }}>{children}</SitePresenceContext.Provider>
  );
}

/** How many names the "editing" marker spells out before "and N more". */
const NAMED = 2;

/** The top bar's presence: the avatars, then who is editing in words, announced politely. */
export function SitePresenceAvatars() {
  const t = useT();
  const { room, view } = useContext(SitePresenceContext);
  if (!room || !view) return null;
  const editors = view.others.filter((p) => p.state === "editing");
  const names = editors
    .slice(0, NAMED)
    .map((p) => p.name)
    .join(", ");
  return (
    <div className="flex min-w-0 items-center gap-2">
      <PresenceAvatars view={view} />
      {editors.length ? (
        <span
          className="type-small hidden min-w-0 items-center gap-1 truncate text-muted xl:inline-flex"
          data-testid="site-presence-editing"
        >
          <Pencil aria-hidden className="size-3.5 shrink-0" />
          {editors.length > NAMED
            ? t("console.website.presence.editingMore", { names, count: editors.length - NAMED })
            : t("console.website.presence.editing", { names, count: editors.length })}
        </span>
      ) : null}
      <PresenceLiveRegion room={room} view={view} />
    </div>
  );
}
