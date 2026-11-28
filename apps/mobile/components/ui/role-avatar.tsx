import {
  AVATAR_SMALL_BELOW,
  avatarSvg,
  type AvatarBadge,
  type AvatarSeason,
} from "@academorix/brand/avatars";
import type { CharacterId } from "@academorix/brand/characters";
import { SPORT_PATTERNS } from "@academorix/brand/sport-patterns";
import {
  DEFAULT_AVATAR_GEOMETRY,
  DEFAULT_AVATAR_PATTERN,
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_RADIUS,
  athleteFace,
  avatarToday,
  defaultAvatar,
  defaultAvatarSlash,
  earnedAvatarBadge,
  type AvatarShape,
  type DefaultAvatarInput,
} from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { useId, useMemo, useState } from "react";
import { I18nManager, Text, View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Path,
  Polygon,
  Rect,
  SvgXml,
  Text as SvgText,
} from "react-native-svg";

import { programmeTone } from "@/components/brand/programme-tone";
import { useAvatarPage } from "@/lib/avatar-page";
import { characterImage } from "@/lib/character-art";
import { athletePortrait } from "@/lib/character-pack";

import { Image } from "./styled";

const BOX = ROLE_AVATAR_BOX;
/** Clip ids are scoped to their own `Svg`, so one constant serves every initials tile. */
const CLIP = "avatar-mask";

export interface RoleAvatarProps extends DefaultAvatarInput {
  /** The person's name: the accessible name. Never drawn, never hashed. */
  name: string;
  /** The mask. Rounded square by default; a circle where the row uses round avatars. */
  shape?: AvatarShape;
  /** Pass when it sits inside a labelled avatar or row. */
  decorative?: boolean;
  className?: string;
  /** The rendered size in points, when the caller knows it (else measured). Under 40: simplified. */
  size?: number;
  /** The seasonal theme: today's by default, null for none, or a given one. */
  season?: AvatarSeason | null;
  /** A badge to show. Without one, an athlete's birthday or first fortnight earns one. */
  badge?: AvatarBadge | null;
  /** Only where the screen may already show it: the birthday badge. */
  dateOfBirth?: string | null;
  /** The day the athlete joined: the new-joiner badge. */
  joinedOn?: string | null;
  /**
   * Athletes: draw this library character instead of the stored one (the picker's previews);
   * null previews the initials. Leave out to show what is stored.
   */
  character?: CharacterId | null;
}

/**
 * The default avatar for a person without a photo (`docs/standards/ui.md` "Avatars"): their
 * character (`@academorix/brand/avatars`, drawn with react-native-svg from the same parts as the
 * console), built by them (`avatar`) or picked from their stable id (`seed`). Under 40 points the
 * simplified drawing is used. A row that is not one person passes `initials` and gets the
 * lettered tile. The art is decorative; the image is named by the person. Same props as the
 * console's `RoleAvatar`.
 *
 * An athlete is never a drawn character (AC-8): their library pick (AC-1, `avatar.character`)
 * drawn from the brand pack (AC-3) on the kit tile ground, else their initials on the kit tile.
 * Without the pack, or when its picture fails to load, the initials tile stands in.
 */
export function RoleAvatar({
  name,
  role,
  seed,
  sportKey,
  initials,
  avatar,
  choice,
  shape = "squircle",
  className = "size-11",
  decorative = false,
  size,
  season,
  badge,
  dateOfBirth,
  joinedOn,
  character,
}: RoleAvatarProps) {
  const input = {
    role,
    seed,
    sportKey,
    initials,
    avatar: character === undefined ? avatar : character ? { character } : null,
    choice,
  };
  const base = defaultAvatar(input);
  const face = athleteFace(input);
  const [failedArt, setFailedArt] = useState<number | null>(null);
  const g = DEFAULT_AVATAR_GEOMETRY[shape];
  const border = useThemeColor("border");
  const page = useAvatarPage();
  const id = `av${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [measured, setMeasured] = useState<number | null>(null);
  const px = size ?? measured;
  const picked = face.kind === "library" && !base.initials ? face.id : null;
  const source = picked ? characterImage(picked, px ?? 64) : null;
  const portrait = athletePortrait({
    photo: false,
    picked,
    drawable: source !== null && source !== failedArt,
  });
  // A person who is not drawn (an athlete without a drawable pick) wears their initials.
  const a =
    face.kind !== "character" && !base.initials ? { ...base, initials: initialsOf(name) } : base;
  const theme = a.seasonOff ? null : season === undefined ? page.season : season;
  const earned =
    badge !== undefined
      ? badge
      : role === "athlete" && !a.badgeOff
        ? earnedAvatarBadge({ today: avatarToday(new Date()), dateOfBirth, joinedOn })
        : null;
  const key = JSON.stringify(a.character);
  const xml = useMemo(
    () =>
      a.initials || portrait === "character"
        ? null
        : avatarSvg(a.character, {
            id,
            mask: shape,
            detail: px !== null && px < AVATAR_SMALL_BELOW ? "small" : "full",
            kitColour: page.kitColour,
            club: page.club,
            season: theme,
            badge: earned,
            border: theme || earned ? undefined : border,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, a.initials, portrait, id, shape, px, page.kitColour, page.club, theme, earned, border],
  );
  const radius = px === null ? 0 : shape === "circle" ? px / 2 : (px * ROLE_AVATAR_RADIUS) / BOX;
  return (
    <View
      className={className}
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={decorative ? undefined : name}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
      onLayout={size ? undefined : (e) => setMeasured(Math.round(e.nativeEvent.layout.width))}
    >
      {portrait === "character" && source !== null ? (
        <View
          className="size-full overflow-hidden"
          style={{
            borderRadius: radius,
            backgroundColor: a.tint.ground.hex,
            borderWidth: 1,
            borderColor: border,
          }}
        >
          <Image
            source={source}
            className="size-full"
            contentFit="cover"
            contentPosition="bottom"
            accessible={false}
            onError={() => setFailedArt(source)}
          />
        </View>
      ) : xml ? (
        <SvgXml xml={xml} width="100%" height="100%" />
      ) : (
        <Svg width="100%" height="100%" viewBox={`0 0 ${BOX} ${BOX}`}>
          <Defs>
            <ClipPath id={CLIP}>
              {shape === "circle" ? (
                <Circle cx={BOX / 2} cy={BOX / 2} r={BOX / 2} />
              ) : (
                <Rect width={BOX} height={BOX} rx={ROLE_AVATAR_RADIUS} />
              )}
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${CLIP})`}>
            <Rect width={BOX} height={BOX} fill={a.tint.ground.hex} />
            <G
              transform={`scale(${DEFAULT_AVATAR_PATTERN.scale})`}
              fill="none"
              stroke={a.tint.pattern.hex}
              strokeWidth={DEFAULT_AVATAR_PATTERN.strokeWidth}
              strokeLinecap="square"
              strokeLinejoin="miter"
              opacity={DEFAULT_AVATAR_PATTERN.opacity}
            >
              {SPORT_PATTERNS[a.pattern].map((layer, i) => (
                <Path key={i} d={layer.d} strokeDasharray={layer.dash} opacity={layer.opacity} />
              ))}
            </G>
            <SvgText
              x={g.initials.x}
              y={g.initials.y}
              fill={a.tint.ink.hex}
              fontFamily="BarlowCondensed_800ExtraBold"
              fontSize={g.initials.size}
              textAnchor="middle"
              alignmentBaseline="central"
            >
              {a.initials}
            </SvgText>
            <Polygon
              points={defaultAvatarSlash(shape, I18nManager.isRTL)}
              fill={a.tint.slash.hex}
            />
          </G>
          {shape === "circle" ? (
            <Circle
              cx={BOX / 2}
              cy={BOX / 2}
              r={BOX / 2 - 1}
              fill="none"
              stroke={border}
              strokeWidth={2}
            />
          ) : (
            <Rect
              x={1}
              y={1}
              width={BOX - 2}
              height={BOX - 2}
              rx={ROLE_AVATAR_RADIUS}
              fill="none"
              stroke={border}
              strokeWidth={2}
            />
          )}
        </Svg>
      )}
    </View>
  );
}

/** Up to two letters for a tile: the first letter of the first two words (never a hash, never stored). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0] ? [...words[0]][0] : "";
  const second = words.length > 1 && words[1] ? [...words[1]][0] : "";
  return `${first ?? ""}${second ?? ""}`.toLocaleUpperCase();
}

export interface InitialsTileProps {
  /** The person's name: the accessible name, and the source of the letters unless `initials` is given. */
  name: string;
  /** Up to two letters; default from the name. */
  initials?: string | null;
  /** A sport key or a programme name for the tone; none = the accent (academy-wide). */
  programme?: string | null | undefined;
  /** Round by default (a household member); `squircle` is the athlete's kit tile. */
  shape?: AvatarShape;
  /** The rendered size in points (24, 32, 40, 64 ...): sets the tile and the letters. */
  size: number;
  /** Pass when it sits inside a labelled avatar or row. */
  decorative?: boolean;
}

/**
 * Initials on a programme-toned tile: a household member, or an athlete whose character is not
 * shown. The tone's soft fill with its own foreground for the letters (contrast pair from the
 * tokens), so colour is never the only signal: the letters and the name are. Not a likeness and
 * not drawn from anything but the name the screen already shows.
 */
export function InitialsTile({
  name,
  initials,
  programme,
  shape = "circle",
  size,
  decorative = false,
}: InitialsTileProps) {
  const tone = programmeTone(programme);
  const letters = [...(initials ?? initialsOf(name)).trim()].slice(0, 2).join("");
  return (
    <View
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={decorative ? undefined : name}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
      className={`items-center justify-center overflow-hidden ${tone.soft}`}
      style={{
        width: size,
        height: size,
        borderRadius: shape === "circle" ? size / 2 : (size * ROLE_AVATAR_RADIUS) / BOX,
      }}
    >
      <Text
        className={`font-heading-bold ${tone.onSoft}`}
        style={{ fontSize: Math.round(size * 0.4), lineHeight: Math.round(size * 0.5) }}
        maxFontSizeMultiplier={1}
        numberOfLines={1}
      >
        {letters}
      </Text>
    </View>
  );
}
