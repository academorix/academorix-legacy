import type { FileVariant, StudioPlayer } from "@academorix/api";
import { useFileDownloadUrl } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { clsx } from "clsx";

import { RoleAvatar } from "@/components/dashboard/role-avatar";
import { useT } from "@/components/i18n/i18n";

/*
 * Pictures on Coach Studio surfaces (row 12.25).
 *
 *   stylised avatars  a player's render (`avatarFileId`), which the server sends only while the
 *                     athlete's photo consent stands; signed per viewer, never cached past use.
 *   prop images       a placed prop's reference image (`studio_prop_image`, 256 px variant).
 *
 * The private bucket answers no browser CORS, so a signed picture can't be painted into the
 * Konva canvas or an exported SVG without tainting it: pictures are HTML drawn over the board,
 * and every export (PNG, video, a shared view) keeps the plain token or equipment glyph. While a
 * file is unsigned (loading, scanning, withdrawn) nothing is drawn and today's token shows.
 */

/** A squad member's picture: the stylised avatar once signed, else the role avatar. */
export function PlayerAvatar({ player, className }: { player: StudioPlayer; className?: string }) {
  const t = useT();
  const render = useFileDownloadUrl(player.avatarFileId ?? null);
  const url = render.data?.url;
  if (!url)
    return (
      <RoleAvatar className={className} name={player.name} role="athlete" seed={player.athleteId} />
    );
  return (
    <img
      alt={t("console.studio.avatar.alt", { name: player.name })}
      className={clsx("size-8 shrink-0 rounded-full bg-surface-secondary object-cover", className)}
      draggable={false}
      src={url}
    />
  );
}

/** One picture over the board, in board-wrapper pixels (centre + diameter). */
export interface BoardPicture {
  key: string;
  fileId: Id<"file">;
  variant?: FileVariant;
  x: number;
  y: number;
  size: number;
  shape: "round" | "square";
  alt: string;
  /** A short badge (a shirt number) drawn on the picture's corner. */
  badge?: string | null;
}

function Picture({ p }: { p: BoardPicture }) {
  const signed = useFileDownloadUrl(p.fileId, p.variant);
  const url = signed.data?.url;
  if (!url) return null;
  return (
    <span
      className="absolute -translate-x-1/2 -translate-y-1/2" // rtl-physical: board coordinates are physical
      style={{ left: p.x, top: p.y, width: p.size, height: p.size }} // rtl-physical: board coordinates are physical
    >
      <img
        alt={p.alt}
        className={clsx(
          "size-full object-cover shadow-md",
          p.shape === "round"
            ? "rounded-full border-2 border-white"
            : "rounded-control object-contain",
        )}
        draggable={false}
        src={url}
      />
      {p.badge ? (
        <span
          className="type-data absolute -right-1 -bottom-1 rounded-full bg-surface px-1 text-[10px] leading-4 font-bold text-foreground shadow" // rtl-physical: a corner of a picture on the physical board
        >
          {p.badge}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Pictures drawn over the board canvas. Pointer events pass through to the canvas, so selecting,
 * dragging and the context menu work exactly as on the plain tokens underneath.
 */
export function BoardPictures({ pictures }: { pictures: readonly BoardPicture[] }) {
  if (!pictures.length) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" dir="ltr">
      {pictures.map((p) => (
        <Picture key={p.key} p={p} />
      ))}
    </div>
  );
}
