import { usePresenceRoom } from "@academorix/api/react";
import { roomId, type RoomId, type RoomView } from "@academorix/collaboration";
import { useTenant } from "@academorix/tenancy";
import { PersonAvatar } from "@academorix/ui/web";
import { Pencil } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { createContext, useContext, type ReactNode } from "react";

import { PresenceLiveRegion } from "@/components/dashboard/presence/live-region";
import {
  PresenceAvatars,
  participantColour,
} from "@/components/dashboard/presence/presence-avatars";
import { useT } from "@/components/i18n/i18n";

import { sectionEditors } from "./coedit-model";
import { useCoeditPeers } from "./coedit-context";

/*
 * Who else has the Website editor open (plan sites-builder-2026-11-12 §3 "Presence (3a only)";
 * ui.md §5d "Presence markers"). One `site:<tenant id>` Room per academy, admitted by marketing
 * (`site.content.edit` + `sites.builder`, re-checked every minute), joined while the editor is
 * open. A member reads as "editing" while they have something selected. A Presence Event carries
 * identity and state only (`isContentFree`), never which section: so the marker says who is
 * editing the website, not where. No shared draft, no cursors: the save's version guard is the
 * real protection, and it reloads with a notice on a conflict.
 *
 * With `sites.coedit` (Stage 3b, plan §18.7) the shared draft's own awareness says which section
 * each member has selected (an id only), and `SiteSectionMarker` shows it on the section's row.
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
/** How many small avatars a section row's marker shows (canvas EditorCoedit: three). */
const SHOWN = 3;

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
          className="type-caption hidden min-w-0 items-center gap-1 truncate text-muted lg:inline-flex"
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

/**
 * A section row's marker on the shared live draft (`sites.coedit`, plan §18.7; ui.md §5d): the
 * small avatar of each other member who has this section selected and the word "Editing" (never
 * colour alone). Nothing outside the shared draft, so the 3a editor is unchanged.
 */
export function SiteSectionMarker({ sectionId }: { sectionId: string }) {
  const t = useT();
  const peers = useCoeditPeers();
  if (!peers) return null;
  const on = sectionEditors(peers, sectionId);
  if (!on.length) return null;
  const names = on
    .slice(0, NAMED)
    .map((p) => p.name)
    .join(", ");
  const sentence =
    on.length > NAMED
      ? t("console.website.coedit.editingSectionMore", { names, count: on.length - NAMED })
      : t("console.website.coedit.editingSection", { names, count: on.length });
  return (
    <Chip
      className="h-6 shrink-0 gap-1.5 bg-default ps-0.5 pe-2 text-default-foreground ring-1 ring-border"
      data-testid="site-section-editing"
      size="sm"
      title={sentence}
      variant="soft"
    >
      <span aria-hidden className="flex -space-x-0.5 rtl:space-x-reverse">
        {on.slice(0, SHOWN).map((p) => (
          // A person, so their cast character (CTO, 27 Nov); the ring keeps their presence colour.
          <span
            key={p.userId}
            className="inline-flex size-5 rounded-full"
            style={{ boxShadow: `0 0 0 2px ${participantColour(p.colour)}` }}
          >
            <PersonAvatar decorative kind="staff" name={p.name} publicId={p.userId} size={20} />
          </span>
        ))}
      </span>
      <Chip.Label aria-hidden className="font-semibold!">
        {t("console.website.coedit.editingShort")}
      </Chip.Label>
      <span className="sr-only">{sentence}</span>
    </Chip>
  );
}
