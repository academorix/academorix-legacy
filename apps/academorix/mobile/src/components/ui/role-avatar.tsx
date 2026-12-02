import {
  AVATAR_SMALL_BELOW,
  avatarSvg,
  type AvatarBadge,
  type AvatarSeason,
} from "@academorix/brand/avatars";
import { SPORT_PATTERNS } from "@academorix/brand/sport-patterns";
import {
  DEFAULT_AVATAR_GEOMETRY,
  DEFAULT_AVATAR_PATTERN,
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_RADIUS,
  avatarToday,
  defaultAvatar,
  earnedAvatarBadge,
  type AvatarShape,
  type DefaultAvatarInput,
} from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { useId, useMemo, useState } from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Path,
  Rect,
  SvgXml,
  Text as SvgText,
} from "react-native-svg";

import { useAvatarPage } from "@/src/components/avatar-page/avatar-page";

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
}

/**
 * The default avatar for a person without a photo (`apps/academorix/docs/src/internal/standards/ui.md` "Avatars"): their
 * character (`@academorix/brand/avatars`, drawn with react-native-svg from the same parts as the
 * console), built by them (`avatar`) or picked from their stable id (`seed`). Under 40 points the
 * simplified drawing is used. The avatar builder's preview; a person in a list is `PersonAvatar`
 * (`./person-avatar`, never initials). A row that is not one person passes `initials` and gets
 * the lettered tile. The art is decorative; the image is named by the person. Same props as the
 * console's `RoleAvatar`. An athlete's library pick (ACA-1302) is drawn by `PersonAvatar` from
 * the brand pack's picture (CTO ruling (a), 28 Nov), never here.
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
}: RoleAvatarProps) {
  const a = defaultAvatar({ role, seed, sportKey, initials, avatar, choice });
  const g = DEFAULT_AVATAR_GEOMETRY[shape];
  const border = useThemeColor("border");
  const page = useAvatarPage();
  const id = `av${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [measured, setMeasured] = useState<number | null>(null);
  const px = size ?? measured;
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
      a.initials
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
    [key, a.initials, id, shape, px, page.kitColour, page.club, theme, earned, border],
  );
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
      {xml ? (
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
