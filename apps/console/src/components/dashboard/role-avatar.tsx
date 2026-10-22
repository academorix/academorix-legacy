import { PICTOGRAMS, UI_PICTOGRAMS } from "@academorix/brand/pictograms";
import {
  ROLE_AVATARS,
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_GLYPH,
  ROLE_AVATAR_RADIUS,
  roleAvatarSlash,
  type AvatarRole,
} from "@academorix/domain";
import clsx from "clsx";
import { createElement } from "react";

const SHAPES = { ...PICTOGRAMS, ...UI_PICTOGRAMS };
const { x, y, scale } = ROLE_AVATAR_GLYPH;

/**
 * The branded default avatar for a person without a photo (ACA-503): a squircle in the role's
 * brand colour, the role pictogram and the leaning slash. The slash mirrors in RTL (two
 * polygons, one hidden per direction, so no script reads `dir`). Named by the person, never
 * by the role alone.
 */
export function RoleAvatar({
  name,
  role,
  className,
}: {
  name: string;
  role: AvatarRole;
  className?: string;
}) {
  const s = ROLE_AVATARS[role];
  return (
    <svg
      aria-label={name}
      className={clsx("size-8 shrink-0", className)}
      role="img"
      viewBox={`0 0 ${ROLE_AVATAR_BOX} ${ROLE_AVATAR_BOX}`}
    >
      <rect
        className="stroke-border"
        fill={s.background}
        height={ROLE_AVATAR_BOX - 2}
        rx={ROLE_AVATAR_RADIUS}
        strokeWidth={2}
        width={ROLE_AVATAR_BOX - 2}
        x={1}
        y={1}
      />
      <g
        fill="none"
        stroke={s.stroke}
        strokeLinecap="square"
        strokeLinejoin="miter"
        strokeWidth={2}
        transform={`translate(${x} ${y}) scale(${scale})`}
      >
        {SHAPES[s.pictogram].map(({ tag, ...attrs }, i) =>
          createElement(tag, { key: i, ...attrs }),
        )}
      </g>
      <polygon className="rtl:hidden" fill={s.slash} points={roleAvatarSlash(false)} />
      <polygon className="hidden rtl:inline" fill={s.slash} points={roleAvatarSlash(true)} />
    </svg>
  );
}
