import { Avatar as HeroAvatar } from "heroui-native";

import { cachedImageSource } from "@/lib/image-cache";

import { Image } from "./styled";

/**
 * Our four size tokens. HeroUI's Avatar has three (40/48/64), so the box is pinned here and the
 * library size only picks the fallback's base type scale.
 */
const SIZES = {
  sm: { hero: "sm", box: "size-8", text: "text-xs" },
  md: { hero: "md", box: "size-11", text: "text-sm" },
  lg: { hero: "lg", box: "size-16", text: "text-xl" },
  xl: { hero: "lg", box: "size-24", text: "text-3xl" },
} as const;

/**
 * Photo when we have one (and photo consent allows), else deterministic initials. Rendered by
 * HeroUI Native's `Avatar`, so a photo that fails to load falls back to the initials.
 */
export function Avatar({
  firstName,
  lastName,
  photoUrl,
  size = "md",
  seed,
}: {
  firstName: string;
  lastName: string;
  photoUrl?: string | null;
  size?: keyof typeof SIZES;
  seed?: string;
}) {
  const s = SIZES[size];
  const label = `${firstName} ${lastName}`;
  // Initials stay neutral: programme colours are for tags, calendar tabs and chart series only.
  void seed;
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
      className={`${s.box} rounded-full ${photoUrl ? "bg-surface-secondary" : "border border-border bg-surface-tertiary"}`}
    >
      {photoUrl ? (
        <HeroAvatar.Image source={cachedImageSource(photoUrl)} asChild>
          <Image className="size-full" contentFit="cover" />
        </HeroAvatar.Image>
      ) : null}
      <HeroAvatar.Fallback
        animation="disabled"
        classNames={{ text: `font-body-semibold text-foreground ${s.text}` }}
      >
        {`${firstName.charAt(0)}${lastName.charAt(0)}`}
      </HeroAvatar.Fallback>
    </HeroAvatar>
  );
}
