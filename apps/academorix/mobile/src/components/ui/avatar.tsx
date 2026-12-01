import { isCharacterId, type CharacterId } from "@academorix/brand/characters";
import {
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_RADIUS,
  type AvatarRole,
  type AvatarShape,
} from "@academorix/domain";
import type { PersonKind } from "@academorix/ui/person";
import { BadgeCheck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { characterImage } from "@/src/functions/character-art.function";
import { imageCacheKey } from "@/src/functions/image-cache.function";
import { useT } from "@/src/components/i18n/i18n";

import { Icon } from "./icon";
import { PersonAvatar } from "./person-avatar";

/**
 * Our size tokens. HeroUI's Avatar has three (40/48/64), so the box is pinned here and the
 * library size only picks the fallback's base type scale. `mark` is the verified mark's size
 * (apps/academorix/help/src/internal/standards/ui.md "Staff official photos": 12 px under 40 px, 16 px above).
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
  /**
   * The character the person built (`user.avatar`), or an athlete's library pick
   * (`athlete.avatar.character`); absent = default.
   */
  avatar?: unknown;
  /**
   * Athletes: show this library character instead of the stored one (a picker's preview); null
   * previews the default cast character. Leave out to show what is stored.
   */
  character?: CharacterId | null;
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
  /** Kept for callers; every face is round now (`PersonAvatar`). */
  shape?: AvatarShape;
  /**
   * A sport key or a programme name: gives the face a thin ring in that programme's tone. Leave
   * out for no ring (the default, and what every caller has today).
   */
  programme?: string | null;
}

/** Which person-picture rules a role follows: a guardian never has a photo, staff may. */
export function personKindOf(role: AvatarRole): PersonKind {
  return role === "athlete" ? "athlete" : role === "guardian" ? "guardian" : "staff";
}

/** The library character a stored avatar names ("zayd"), or null. Reads nothing else from it. */
export function pickedCharacterOf(avatar: unknown): string | null {
  if (typeof avatar !== "object" || avatar === null || !("character" in avatar)) return null;
  const { character } = avatar;
  return typeof character === "string" ? character : null;
}

/**
 * The brand pack's picture of an athlete's library pick (ACA-1302) for a face of `px` points, or
 * null: no pick, not an athlete, or the pack is not in the app (then the pick's cast head or the
 * default one shows).
 */
export function libraryPicture(role: AvatarRole, picked: string | null, px: number): number | null {
  return role === "athlete" && isCharacterId(picked) ? characterImage(picked, px) : null;
}

/**
 * A person's face (CTO, 27 Nov; CTO ruling (a), 28 Nov; apps/academorix/help/src/internal/standards/ui.md "J PersonAvatar"):
 * `PersonAvatar`, never initials. Their photo when we may show one (an athlete's with photo
 * consent, a staff member's approved official photo), else the library character they picked
 * (`avatar.character`, or the `character` preview) drawn from the brand pack's picture, else that
 * pick's cast head, else their default cast character from their public id (`seed`). A photo that
 * fails to load falls to the next picture and loses the verified mark. The accessible name is
 * always the person's name.
 */
export function Avatar({
  firstName,
  lastName,
  role,
  photoUrl,
  size = "md",
  seed,
  avatar,
  character,
  verified = false,
  photoCachePolicy,
  programme,
}: AvatarProps) {
  const t = useT();
  const s = SIZES[size];
  const label = `${firstName} ${lastName}`.trim();
  // The object the photo shows (stable while its signed link is renewed): the mark stays up
  // across a renewal and goes the moment a load fails.
  const photoKey = photoUrl ? (imageCacheKey(photoUrl) ?? photoUrl) : null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const marked = verified && photoKey !== null && loadedKey === photoKey;
  const ringTone = programme ? programmeTone(programme).ring : null;
  const picked = character === undefined ? pickedCharacterOf(avatar) : character;
  return (
    <View className={s.box}>
      <PersonAvatar
        kind={personKindOf(role)}
        name={marked ? t("staffPhoto.verifiedA11y", { name: label }) : label}
        publicId={seed ?? ""}
        size={s.px}
        character={picked}
        pictureUrl={libraryPicture(role, picked, s.px)}
        photoUrl={photoUrl}
        photoCachePolicy={photoCachePolicy}
        onPhotoLoaded={(loaded) => setLoadedKey(loaded ? photoKey : null)}
      />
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
