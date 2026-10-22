import { PICTOGRAMS, UI_PICTOGRAMS } from "@academorix/brand/pictograms";
import {
  ROLE_AVATARS,
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_GLYPH,
  ROLE_AVATAR_RADIUS,
  roleAvatarSlash,
  type AvatarRole,
} from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { I18nManager, View } from "react-native";
import Svg, { Circle, G, Path, Polygon, Rect } from "react-native-svg";

const SHAPES: Record<string, readonly Record<string, string>[]> = {
  ...PICTOGRAMS,
  ...UI_PICTOGRAMS,
};
const { x, y, scale } = ROLE_AVATAR_GLYPH;
const SLASH = roleAvatarSlash(I18nManager.isRTL);

/**
 * The branded default avatar for a person without a photo (ACA-503): a squircle in the role's
 * brand colour, the role pictogram and the leaning slash (mirrored in RTL). Named by the
 * person, never by the role alone. Pass `decorative` when it sits inside a labelled avatar.
 */
export function RoleAvatar({
  name,
  role,
  className = "size-11",
  decorative = false,
}: {
  name: string;
  role: AvatarRole;
  className?: string;
  decorative?: boolean;
}) {
  const s = ROLE_AVATARS[role];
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
      <Svg width="100%" height="100%" viewBox={`0 0 ${ROLE_AVATAR_BOX} ${ROLE_AVATAR_BOX}`}>
        <Rect
          x={1}
          y={1}
          width={ROLE_AVATAR_BOX - 2}
          height={ROLE_AVATAR_BOX - 2}
          rx={ROLE_AVATAR_RADIUS}
          fill={s.background}
          stroke={border}
          strokeWidth={2}
        />
        <G
          transform={`translate(${x} ${y}) scale(${scale})`}
          fill="none"
          stroke={s.stroke}
          strokeWidth={2}
          strokeLinecap="square"
          strokeLinejoin="miter"
        >
          {(SHAPES[s.pictogram] ?? []).map((shape, i) =>
            shape.tag === "circle" ? (
              <Circle key={i} cx={shape.cx} cy={shape.cy} r={shape.r} />
            ) : shape.tag === "polygon" ? (
              <Polygon key={i} points={shape.points} />
            ) : (
              <Path key={i} d={shape.d} />
            ),
          )}
        </G>
        <Polygon points={SLASH} fill={s.slash} />
      </Svg>
    </View>
  );
}
