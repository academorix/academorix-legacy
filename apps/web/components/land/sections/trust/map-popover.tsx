"use client";

/**
 * The popover of a point on a data map (PAGE-TYPES 23, "the data map"): the place with its flag and
 * chip, what happens there (stored, or processed only and not kept), the provider's region and the
 * link to the Trust page. It is a non-modal dialog the map opens on hover, focus or tap; Escape or
 * the close button closes it (the map gives focus back to the point). Words come from the trust
 * documents (`card` and the place's `happens` and `providerRegion`); nothing is typed here.
 */
import { Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { Ref } from "react";

import type { TrustMapCard, TrustPlaceKind } from "@/lib/marketing/content";

import { More } from "../../kit/base";
import { Flag } from "./flag";
import type { FlagCode } from "./geo";
import { PlaceChip } from "./place-chip";

export function PointPopover({
  id,
  name,
  flag,
  kind,
  chip,
  happens,
  provider,
  card,
  onClose,
  closeRef,
  className,
  onPointerEnter,
  onPointerLeave,
}: {
  id: string;
  name: string;
  flag?: FlagCode;
  kind: TrustPlaceKind;
  chip?: string;
  happens?: string;
  /** The provider and its region. */
  provider?: string;
  card: TrustMapCard;
  onClose: () => void;
  closeRef?: Ref<HTMLButtonElement>;
  className?: string;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  const headId = `${id}-name`;
  return (
    <div
      aria-labelledby={headId}
      aria-modal="false"
      className={cn("tm-pop", className)}
      id={id}
      role="dialog"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="tm-pop-h">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {flag ? <Flag code={flag} /> : null}
          <b className="font-semibold" id={headId}>
            {name}
          </b>
        </span>
        <button
          ref={closeRef}
          aria-label={card.close}
          className="tm-pop-x"
          type="button"
          onClick={onClose}
        >
          <Xmark aria-hidden="true" />
        </button>
      </div>
      {chip ? (
        <p>
          <PlaceChip kind={kind}>{chip}</PlaceChip>
        </p>
      ) : null}
      {happens ? (
        <div className="tm-pop-f">
          <span className="ld-label text-muted">{card.happensLabel}</span>
          <p className="ld-small">{happens}</p>
        </div>
      ) : null}
      {provider ? (
        <div className="tm-pop-f">
          <span className="ld-label text-muted">{card.providerLabel}</span>
          <p className="ld-small">{provider}</p>
        </div>
      ) : null}
      <More href={card.link.href}>{card.link.label}</More>
    </div>
  );
}
