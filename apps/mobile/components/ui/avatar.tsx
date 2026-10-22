import type { AvatarRole } from "@academorix/domain";
import { Avatar as HeroAvatar } from "heroui-native";

import { cachedImageSource } from "@/lib/image-cache";

import { RoleAvatar } from "./role-avatar";
import { Image } from "./styled";

/**
 * Our four size tokens. HeroUI's Avatar has three (40/48/64), so the box is pinned here and the
 * library size only picks the fallback's base type scale.
 */
const SIZES = {
  sm: { hero: "sm", box: "size-8" },
  md: { hero: "md", box: "size-11" },
  lg: { hero: "lg", box: "size-16" },
  xl: { hero: "lg", box: "size-24" },
} as const;

/**
 * Photo when we have one (and photo consent allows), else the branded role avatar (ACA-503).
 * Rendered by HeroUI Native's `Avatar`, so a photo that fails to load falls back to the role
 * avatar too. The accessible name is always the person's name.
 */
export function Avatar({
  firstName,
  lastName,
  role,
  photoUrl,
  size = "md",
  seed,
}: {
  firstName: string;
  lastName: string;
  /** Which branded default to show without a photo — `avatarRoleFor(role | persona)`. */
  role: AvatarRole;
  photoUrl?: string | null;
  size?: keyof typeof SIZES;
  seed?: string;
}) {
  const s = SIZES[size];
  const label = `${firstName} ${lastName}`.trim();
  // The default avatar is per role, not per person: no seeded colours.
  void seed;
  if (!photoUrl) return <RoleAvatar name={label} role={role} className={s.box} />;
  return (
    <HeroAvatar
      size={s.hero}
      variant="soft"
      color="default"
      alt={label}
      background={null}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      className={`${s.box} rounded-full bg-surface-secondary`}
    >
      <HeroAvatar.Image source={cachedImageSource(photoUrl)} asChild>
        <Image className="size-full" contentFit="cover" />
      </HeroAvatar.Image>
      <HeroAvatar.Fallback animation="disabled">
        <RoleAvatar name={label} role={role} className="size-full" decorative />
      </HeroAvatar.Fallback>
    </HeroAvatar>
  );
}
