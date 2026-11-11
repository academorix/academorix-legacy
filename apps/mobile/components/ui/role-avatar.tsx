import { PICTOGRAMS, UI_PICTOGRAMS } from "@academorix/brand/pictograms";
import { SPORT_PATTERNS } from "@academorix/brand/sport-patterns";
import {
  DEFAULT_AVATAR_GEOMETRY,
  DEFAULT_AVATAR_PATTERN,
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_RADIUS,
  defaultAvatar,
  defaultAvatarSlash,
  type AvatarShape,
  type DefaultAvatarInput,
} from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { I18nManager, View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  Path,
  Polygon,
  Rect,
  Text as SvgText,
} from "react-native-svg";

const SHAPES: Record<string, readonly Record<string, string>[]> = {
  ...PICTOGRAMS,
  ...UI_PICTOGRAMS,
};
const BOX = ROLE_AVATAR_BOX;
/** Clip ids are scoped to their own `Svg`, so one constant serves every avatar. */
const CLIP = "avatar-mask";

export interface RoleAvatarProps extends DefaultAvatarInput {
  /** The person's name: the accessible name. Never drawn, never hashed. */
  name: string;
  /** The mask. Rounded square by default; a circle where the row uses round avatars. */
  shape?: AvatarShape;
  /** Pass when it sits inside a labelled avatar or row. */
  decorative?: boolean;
  className?: string;
}

/**
 * The default avatar for a person without a photo (ACA-503, `docs/standards/ui.md` "Avatars"):
 * a tinted tile, the sport's surface lines, the role or sport pictogram (or `initials`) and the
 * leaning slash (mirrored in RTL). `seed` is the person's stable public id and picks the tint,
 * so the same person looks the same everywhere; without it the role's own tint shows. The art
 * is decorative; the image is named by the person. Same props as the console's `RoleAvatar`.
 */
export function RoleAvatar({
  name,
  role,
  seed,
  sportKey,
  initials,
  shape = "squircle",
  className = "size-11",
  decorative = false,
}: RoleAvatarProps) {
  const a = defaultAvatar({ role, seed, sportKey, initials });
  const g = DEFAULT_AVATAR_GEOMETRY[shape];
  const border = useThemeColor("border");
  return (
    <View
      className={className}
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={decorative ? undefined : name}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
    >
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
          {a.initials ? (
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
          ) : (
            <G
              transform={`translate(${g.glyph.x} ${g.glyph.y}) scale(${g.glyph.scale})`}
              fill="none"
              stroke={a.tint.ink.hex}
              strokeWidth={2}
              strokeLinecap="square"
              strokeLinejoin="miter"
            >
              {(SHAPES[a.pictogram] ?? []).map((s, i) =>
                s.tag === "circle" ? (
                  <Circle key={i} cx={s.cx} cy={s.cy} r={s.r} />
                ) : s.tag === "ellipse" ? (
                  <Ellipse key={i} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} />
                ) : s.tag === "polygon" ? (
                  <Polygon key={i} points={s.points} />
                ) : (
                  <Path key={i} d={s.d} />
                ),
              )}
            </G>
          )}
          <Polygon points={defaultAvatarSlash(shape, I18nManager.isRTL)} fill={a.tint.slash.hex} />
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
    </View>
  );
}
