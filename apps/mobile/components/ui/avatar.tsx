import { ROLE_AVATAR_BOX, ROLE_AVATAR_RADIUS } from "@academorix/brand/avatars";
import type { AvatarRole, AvatarShape } from "@academorix/domain";
import { Avatar as HeroAvatar } from "heroui-native";
import { BadgeCheck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { programmeTone } from "@/components/brand/programme-tone";
import { cachedImageSource, imageCacheKey } from "@/lib/image-cache";
import { useT } from "@/lib/i18n";

import { Icon } from "./icon";
import { InitialsTile, RoleAvatar } from "./role-avatar";
import { Image } from "./styled";

/**
 * Our size tokens. HeroUI's Avatar has three (40/48/64), so the box is pinned here and the
 * library size only picks the fallback's base type scale. `mark` is the verified mark's size
 * (docs/standards/ui.md "Staff official photos": 12 px under 40 px, 16 px above).
 * The kit's four face sizes are `xs` 24, `sm` 32, `base` 40 and `lg` 64; `md` (44, a row's
 * leading face) and `xl` (96, a profile header) stay for the callers that already use them.
 */
const SIZES = {
  xs: { hero: "sm", box: "size-6", px: 24, mark: 12 },
  sm: { hero: "sm", box: "size-8", px: 32, mark: 12 },
  base: { hero: "md", box: "size-10", px: 40, mark: 16 },
  md: { hero: "md", box: "size-11", px: 44, mark: 16 },
  lg: { hero: "lg", box: "size-16", px: 64, mark: 16 },
  xl: { hero: "lg", box: "size-24", px: 96, mark: 16 },
} as const;

export type AvatarSize = keyof typeof SIZES;
/** The kit's four face sizes (24 / 32 / 40 / 64). */
export type FaceSize = Extract<AvatarSize, "xs" | "sm" | "base" | "lg">;

export interface AvatarProps {
  firstName: string;
  lastName: string;
  /** Which branded default to show without a photo — `avatarRoleFor(role | persona)`. */
  role: AvatarRole;
  photoUrl?: string | null;
  size?: AvatarSize;
  /** The person's stable public id (athlete, user or staff id): picks the tint. Never a name. */
  seed?: string | null;
  /** The person's sport, when the screen has one: an athlete wears that sport's kit. */
  sportKey?: string | null;
  /** The character the person built (`user.avatar` / `athlete.avatar`); absent = default. */
  avatar?: unknown;
  /** Only where the screen may already show it: the birthday badge. */
  dateOfBirth?: string | null;
  /** The day an athlete joined: the new-joiner badge. */
  joinedOn?: string | null;
  /**
   * The photo is a staff member's approved official photo (`StaffAvatar`): once it has loaded, a
   * verified mark sits at the bottom end corner and the name reads "<name>, official photo".
   */
  verified?: boolean;
  /**
   * Where expo-image may keep the photo. Staff official photos pass `memory` (never written to
   * the disk cache); other photos keep the default disk cache keyed by object.
   */
  photoCachePolicy?: "memory";
  /**
   * The character's mask while there is no photo (a photo is always round). Default: the
   * rounded square; `StaffAvatar` passes `circle` so a staff member keeps one shape either way.
   */
  shape?: AvatarShape;
  /**
   * What shows without a photo. `character` (default) is the drawn character; `initials` is the
   * person's initials on a programme-toned tile (a household member, or an athlete whose
   * character is not shown). A photo always wins over both.
   */
  face?: "character" | "initials";
  /** Up to two letters for the initials tile; default from the name. */
  initials?: string | null;
  /**
   * A sport key or a programme name: gives the face a thin ring in that programme's tone and
   * tints the initials tile. Leave out for no ring (the default, and what every caller has today).
   */
  programme?: string | null;
}

/**
 * Photo when we have one (and photo consent allows, or a staff member's approved official
 * photo), else the default avatar (ACA-503, `docs/standards/ui.md` "Avatars"). Rendered by HeroUI
 * Native's `Avatar`, so a photo that fails to load falls back to the default avatar too (and
 * loses the verified mark). The accessible name is always the person's name.
 */
export function Avatar({
  firstName,
  lastName,
  role,
  photoUrl,
  size = "md",
  seed,
  sportKey,
  avatar,
  dateOfBirth,
  joinedOn,
  verified = false,
  photoCachePolicy,
  shape,
  face = "character",
  initials,
  programme,
}: AvatarProps) {
  const t = useT();
  const s = SIZES[size];
  const label = `${firstName} ${lastName}`.trim();
  const art = { role, seed, sportKey, avatar, dateOfBirth, joinedOn, size: s.px };
  // The object the photo shows (stable while its signed link is renewed): the mark stays up
  // across a renewal and goes the moment a load fails.
  const photoKey = photoUrl ? (imageCacheKey(photoUrl) ?? photoUrl) : null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  // A ring only where a programme is given. The initials tile takes the programme, else the sport.
  const ringTone = programme ? programmeTone(programme).ring : null;
  if (!photoUrl) {
    // TODO(P3): once `AvatarConfig` has a `character` field and the athlete character asset set
    // lands (the 32-key map, docs/plans/mobile-revamp-map-2026-11-16.md P3), an athlete's face is
    // that character on the kit tile, here. Until then the drawn character (RoleAvatar) shows.
    const initialsShape = shape ?? (role === "athlete" ? "squircle" : "circle");
    const bare =
      face === "initials" ? (
        <InitialsTile
          name={label}
          initials={initials}
          programme={programme ?? sportKey}
          shape={initialsShape}
          size={s.px}
        />
      ) : (
        <RoleAvatar name={label} {...art} shape={shape} className={s.box} />
      );
    if (!ringTone) return face === "initials" ? <View className={s.box}>{bare}</View> : bare;
    return (
      <View className={s.box}>
        {bare}
        <FaceRing
          ring={ringTone}
          shape={face === "initials" ? initialsShape : (shape ?? "squircle")}
          px={s.px}
        />
      </View>
    );
  }
  const marked = verified && loadedKey === photoKey;
  return (
    <View className={s.box}>
      <HeroAvatar
        size={s.hero}
        variant="soft"
        color="default"
        alt={label}
        background={null}
        accessible
        accessibilityRole="image"
        accessibilityLabel={marked ? t("staffPhoto.verifiedA11y", { name: label }) : label}
        className="size-full rounded-full bg-surface-secondary"
      >
        <HeroAvatar.Image
          source={cachedImageSource(photoUrl)}
          asChild
          onLoadingStatusChange={(status) => setLoadedKey(status === "loaded" ? photoKey : null)}
        >
          <Image className="size-full" contentFit="cover" cachePolicy={photoCachePolicy} />
        </HeroAvatar.Image>
        <HeroAvatar.Fallback animation="disabled">
          <RoleAvatar name={label} {...art} shape="circle" className="size-full" decorative />
        </HeroAvatar.Fallback>
      </HeroAvatar>
      {ringTone ? <FaceRing ring={ringTone} shape="circle" px={s.px} /> : null}
      {marked ? <VerifiedMark size={s.mark} /> : null}
    </View>
  );
}

/** A thin programme-toned ring over a face. Decorative; the name and the tag carry the meaning. */
function FaceRing({ ring, shape, px }: { ring: string; shape: AvatarShape; px: number }) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={`absolute inset-0 border-2 ${ring}`}
      style={{
        borderRadius: shape === "circle" ? px / 2 : (px * ROLE_AVATAR_RADIUS) / ROLE_AVATAR_BOX,
      }}
    />
  );
}

/**
 * The official-photo mark: lucide `BadgeCheck` in the success colour on a background ring, at
 * the bottom end corner (mirrors in RTL). Decorative: the avatar's name says "official photo".
 */
export function VerifiedMark({ size }: { size: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      className="absolute -bottom-0.5 -end-0.5 rounded-full bg-background p-px"
    >
      <Icon as={BadgeCheck} size={size} color="success" strokeWidth={2.25} />
    </View>
  );
}
