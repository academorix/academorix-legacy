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
import clsx from "clsx";
import { createElement, useId } from "react";

const SHAPES: Record<string, readonly Record<string, string>[]> = {
  ...PICTOGRAMS,
  ...UI_PICTOGRAMS,
};
const BOX = ROLE_AVATAR_BOX;

export interface RoleAvatarProps extends DefaultAvatarInput {
  /** The person's name: the accessible name. Never drawn, never hashed. */
  name: string;
  /** The mask. Rounded square by default; a circle where the row uses round avatars. */
  shape?: AvatarShape;
  /** Hide it from assistive tech where the name is already beside it in a labelled control. */
  decorative?: boolean;
  className?: string;
}

/**
 * The default avatar for a person without a photo (ACA-503, `docs/standards/ui.md` "Avatars"):
 * a tinted tile, the sport's surface lines, the role or sport pictogram (or `initials`) and the
 * leaning slash. `seed` is the person's stable public id and picks the tint, so the same person
 * looks the same everywhere; without it the role's own tint shows. The art is decorative; the
 * image is named by the person. The slash mirrors in RTL (two polygons, one hidden per
 * direction, so no script reads `dir`).
 */
export function RoleAvatar({
  name,
  role,
  seed,
  sportKey,
  initials,
  shape = "squircle",
  decorative = false,
  className,
}: RoleAvatarProps) {
  const clip = useId();
  const a = defaultAvatar({ role, seed, sportKey, initials });
  const g = DEFAULT_AVATAR_GEOMETRY[shape];
  const color = (c: { token: string }) => `var(${c.token})`;
  return (
    <svg
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : name}
      className={clsx("size-8 shrink-0", className)}
      role={decorative ? undefined : "img"}
      viewBox={`0 0 ${BOX} ${BOX}`}
    >
      <clipPath id={clip}>
        {shape === "circle" ? (
          <circle cx={BOX / 2} cy={BOX / 2} r={BOX / 2} />
        ) : (
          <rect height={BOX} rx={ROLE_AVATAR_RADIUS} width={BOX} />
        )}
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect fill={color(a.tint.ground)} height={BOX} width={BOX} />
        <g
          fill="none"
          opacity={DEFAULT_AVATAR_PATTERN.opacity}
          stroke={color(a.tint.pattern)}
          strokeLinecap="square"
          strokeLinejoin="miter"
          strokeWidth={DEFAULT_AVATAR_PATTERN.strokeWidth}
          transform={`scale(${DEFAULT_AVATAR_PATTERN.scale})`}
        >
          {SPORT_PATTERNS[a.pattern].map((layer, i) => (
            <path d={layer.d} key={i} opacity={layer.opacity} strokeDasharray={layer.dash} />
          ))}
        </g>
        {a.initials ? (
          <text
            className="font-display font-extrabold"
            dominantBaseline="central"
            fill={color(a.tint.ink)}
            fontSize={g.initials.size}
            textAnchor="middle"
            x={g.initials.x}
            y={g.initials.y}
          >
            {a.initials}
          </text>
        ) : (
          <g
            fill="none"
            stroke={color(a.tint.ink)}
            strokeLinecap="square"
            strokeLinejoin="miter"
            strokeWidth={2}
            transform={`translate(${g.glyph.x} ${g.glyph.y}) scale(${g.glyph.scale})`}
          >
            {(SHAPES[a.pictogram] ?? []).map(({ tag, ...attrs }, i) =>
              createElement(tag!, { key: i, ...attrs }),
            )}
          </g>
        )}
        <polygon
          className="rtl:hidden"
          fill={color(a.tint.slash)}
          points={defaultAvatarSlash(shape, false)}
        />
        <polygon
          className="hidden rtl:inline"
          fill={color(a.tint.slash)}
          points={defaultAvatarSlash(shape, true)}
        />
      </g>
      {shape === "circle" ? (
        <circle
          className="stroke-border"
          cx={BOX / 2}
          cy={BOX / 2}
          fill="none"
          r={BOX / 2 - 1}
          strokeWidth={2}
        />
      ) : (
        <rect
          className="stroke-border"
          fill="none"
          height={BOX - 2}
          rx={ROLE_AVATAR_RADIUS}
          strokeWidth={2}
          width={BOX - 2}
          x={1}
          y={1}
        />
      )}
    </svg>
  );
}
