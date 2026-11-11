import { AVATAR_BUST_TRANSFORM, avatarCharacterShapes, avatarVar } from "@academorix/brand/avatars";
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
 * the role's character (`@academorix/brand/avatars`) on the person's tint. `seed` is the
 * person's stable public id and picks the face and the tint, so the same person looks the same
 * everywhere; `choice` is the face the member picked themself. A row that is not one person
 * passes `initials` and gets the lettered tile (sport surface lines, initials, the leaning
 * slash, mirrored in RTL by two polygons so no script reads `dir`). The art is decorative; the
 * image is named by the person.
 */
export function RoleAvatar({
  name,
  role,
  seed,
  sportKey,
  initials,
  choice,
  shape = "squircle",
  decorative = false,
  className,
}: RoleAvatarProps) {
  const clip = useId();
  const a = defaultAvatar({ role, seed, sportKey, initials, choice });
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
        {a.initials ? (
          <>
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
          </>
        ) : (
          <>
            <rect height={BOX} style={{ fill: avatarVar(`ground-${a.tint.key}`) }} width={BOX} />
            <g transform={AVATAR_BUST_TRANSFORM}>
              {avatarCharacterShapes(a.character).map((s, i) =>
                createElement(s.tag, {
                  key: i,
                  ...s.attrs,
                  fillRule: s.evenodd ? "evenodd" : undefined,
                  style: s.cord
                    ? {
                        fill: "none",
                        stroke: avatarVar(s.token),
                        strokeWidth: s.cord,
                        strokeLinejoin: "round",
                        strokeLinecap: "round",
                      }
                    : { fill: avatarVar(s.token) },
                }),
              )}
            </g>
          </>
        )}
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
