import type { AvatarRole, AvatarShape } from "@academorix/domain";
import { Avatar as HeroAvatar } from "heroui-native";
import { BadgeCheck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { cachedImageSource, imageCacheKey } from "@/lib/image-cache";
import { useT } from "@/lib/i18n";

import { Icon } from "./icon";
import { RoleAvatar } from "./role-avatar";
import { Image } from "./styled";

/**
 * Our four size tokens. HeroUI's Avatar has three (40/48/64), so the box is pinned here and the
 * library size only picks the fallback's base type scale. `mark` is the verified mark's size
 * (docs/standards/ui.md "Staff official photos": 12 px under 40 px, 16 px above).
 */
const SIZES = {
  sm: { hero: "sm", box: "size-8", px: 32, mark: 12 },
  md: { hero: "md", box: "size-11", px: 44, mark: 16 },
  lg: { hero: "lg", box: "size-16", px: 64, mark: 16 },
  xl: { hero: "lg", box: "size-24", px: 96, mark: 16 },
} as const;

export type AvatarSize = keyof typeof SIZES;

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
}: AvatarProps) {
  const t = useT();
  const s = SIZES[size];
  const label = `${firstName} ${lastName}`.trim();
  const art = { role, seed, sportKey, avatar, dateOfBirth, joinedOn, size: s.px };
  // The object the photo shows (stable while its signed link is renewed): the mark stays up
  // across a renewal and goes the moment a load fails.
  const photoKey = photoUrl ? (imageCacheKey(photoUrl) ?? photoUrl) : null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  if (!photoUrl) return <RoleAvatar name={label} {...art} shape={shape} className={s.box} />;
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
      {marked ? <VerifiedMark size={s.mark} /> : null}
    </View>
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
