import {
  AVATAR_BOX,
  AVATAR_RADIUS,
  avatarDrawing,
  avatarNodeClass,
  avatarPageDefs,
  type AvatarBadge,
  type AvatarNode,
  type AvatarSeason,
} from "@academorix/brand/avatars";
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
import { useAvatarSeason } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import clsx from "clsx";
import { characterArt } from "./character-art";
import {
  createContext,
  createElement,
  useContext,
  useId,
  useMemo,
  useState,
  type ReactNode,
  type SVGProps,
} from "react";

const BOX = ROLE_AVATAR_BOX;

interface AvatarPage {
  /** The page defines every avatar gradient once (`AvatarDefs`). */
  defs: boolean;
  kitColour: string | null;
  season: AvatarSeason | null;
}

const AvatarPageContext = createContext<AvatarPage>({ defs: false, kitColour: null, season: null });

/**
 * Mount once per page, under the tenant (the shell does): defines every avatar gradient in one
 * hidden `<svg>` with the academy's kit colour, so a list of a hundred avatars repeats nothing
 * and no ids clash, and hands every `RoleAvatar` the academy's colour and today's seasonal theme.
 * Without it each avatar carries its own gradients under a unique id.
 */
export function AvatarDefs({ children }: { children: ReactNode }) {
  const { tenant } = useTenant();
  const season = useAvatarSeason();
  const kitColour = tenant?.brandColor ?? null;
  const defs = useMemo(() => avatarPageDefs(kitColour), [kitColour]);
  const value = useMemo(() => ({ defs: true, kitColour, season }), [kitColour, season]);
  return (
    <AvatarPageContext.Provider value={value}>
      <svg aria-hidden className="pointer-events-none absolute size-0" focusable="false">
        <defs>{renderNodes(defs)}</defs>
      </svg>
      {children}
    </AvatarPageContext.Provider>
  );
}

/** SVG attribute names → React prop names (only the ones the drawing uses). */
const PROP: Record<string, string> = {
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "fill-rule": "fillRule",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
};

function renderNodes(nodes: readonly AvatarNode[]): ReactNode[] {
  return nodes.map((n, i) => {
    const props: Record<string, unknown> = { key: i };
    for (const [k, v] of Object.entries(n.attrs)) props[PROP[k] ?? k] = v;
    const cls = avatarNodeClass(n);
    if (cls) props.className = cls;
    return createElement(n.tag, props, n.children ? renderNodes(n.children) : undefined);
  });
}

export interface RoleAvatarProps extends DefaultAvatarInput {
  /** The person's name: the accessible name. Never drawn, never hashed. */
  name: string;
  /** The mask. Rounded square by default; a circle where the row uses round avatars. */
  shape?: AvatarShape;
  /** Hide it from assistive tech where the name is already beside it in a labelled control. */
  decorative?: boolean;
  className?: string;
  /**
   * The seasonal theme: the academy's of today by default (`AvatarDefs`), null for none (a
   * builder previewing without one), or a given theme (the contact sheet, a settings preview).
   */
  season?: AvatarSeason | null;
  /** A badge to show. Without one, an athlete's birthday or first fortnight earns one. */
  badge?: AvatarBadge | null;
  /** Only where the screen may already show it: the birthday badge. */
  dateOfBirth?: string | null;
  /** The day the athlete joined: the new-joiner badge. */
  joinedOn?: string | null;
  /** The academy's colour for the kit; the page's by default. */
  kitColour?: string | null;
  /** The avatar's size in CSS pixels, to pick a library character's crop (AC-3); 32 by default. */
  px?: number;
}

/**
 * The default avatar for a person without a photo (`docs/standards/ui.md` "Avatars"): their
 * character (`@academorix/brand/avatars`), built by them (`avatar`) or picked from their stable
 * id (`seed`). A row that is not one person passes `initials` and gets the lettered tile. Under
 * 40 px the stylesheet swaps in the simplified drawing (`avatars.css`). The art is decorative;
 * the image is named by the person.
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
  decorative = false,
  className,
  season,
  badge,
  dateOfBirth,
  joinedOn,
  kitColour,
  px = 32,
}: RoleAvatarProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const page = useContext(AvatarPageContext);
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const input = { role, seed, sportKey, initials, avatar, choice };
  const base = defaultAvatar(input);
  // An athlete shows initials until a character is picked from the library (AC-8, AC-1); a stored
  // builder config is ignored. A pick is drawn from the brand pack (AC-3); without the pack, or
  // when its file does not load, the initials tile stands in.
  const face = athleteFace(input);
  const picked = face.kind === "library" && !base.initials ? characterArt(face.id, px) : null;
  const art = picked && picked.src !== failedArt ? picked : null;
  const a =
    face.kind !== "character" && !base.initials ? { ...base, initials: nameInitials(name) } : base;
  const theme = a.seasonOff ? null : season === undefined ? page.season : season;
  const earned =
    badge !== undefined
      ? badge
      : role === "athlete" && !a.badgeOff
        ? earnedAvatarBadge({ today: avatarToday(new Date()), dateOfBirth, joinedOn })
        : null;
  const drawing = useMemo(
    () =>
      a.initials
        ? null
        : avatarDrawing(a.character, {
            gradients: page.defs && kitColour === undefined ? "page" : `av${id}`,
            kitColour: kitColour === undefined ? page.kitColour : kitColour,
            detail: "auto",
            mask: shape,
            season: theme,
            badge: earned,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(a.character), a.initials, page, kitColour, shape, theme, earned, id],
  );
  const svgProps: SVGProps<SVGSVGElement> = {
    "aria-hidden": decorative || undefined,
    "aria-label": decorative ? undefined : name,
    role: decorative ? undefined : "img",
  };

  if (art) {
    const B = AVATAR_BOX;
    return (
      <svg {...svgProps} className={clsx("size-8 shrink-0", className)} viewBox={`0 0 ${B} ${B}`}>
        <clipPath id={`${id}-mask`}>
          {shape === "circle" ? (
            <circle cx={B / 2} cy={B / 2} r={B / 2} />
          ) : (
            <rect height={B} rx={AVATAR_RADIUS} width={B} />
          )}
        </clipPath>
        <g clipPath={`url(#${id}-mask)`}>
          <rect fill={`var(${a.tint.ground.token})`} height={B} width={B} />
          <image
            height={B}
            href={
              typeof window !== "undefined" && window.devicePixelRatio > 1 ? art.src2x : art.src
            }
            onError={() => setFailedArt(art.src)}
            preserveAspectRatio="xMidYMax slice"
            width={B}
          />
        </g>
        <Hairline box={B} radius={AVATAR_RADIUS} shape={shape} />
      </svg>
    );
  }

  if (drawing) {
    const B = AVATAR_BOX;
    return (
      <svg
        {...svgProps}
        className={clsx("acx-avatar size-8 shrink-0 overflow-visible", className)}
        viewBox={`0 0 ${B} ${B}`}
      >
        <defs>
          {renderNodes(page.defs && kitColour === undefined ? [] : drawing.defs)}
          <clipPath id={`${id}-mask`}>
            {shape === "circle" ? (
              <circle cx={B / 2} cy={B / 2} r={B / 2} />
            ) : (
              <rect height={B} rx={AVATAR_RADIUS} width={B} />
            )}
          </clipPath>
        </defs>
        <g clipPath={`url(#${id}-mask)`}>{renderNodes(drawing.body)}</g>
        {drawing.frame.length ? null : <Hairline box={B} radius={AVATAR_RADIUS} shape={shape} />}
        {renderNodes(drawing.frame)}
      </svg>
    );
  }

  const g = DEFAULT_AVATAR_GEOMETRY[shape];
  const color = (c: { token: string }) => `var(${c.token})`;
  return (
    <svg {...svgProps} className={clsx("size-8 shrink-0", className)} viewBox={`0 0 ${BOX} ${BOX}`}>
      <clipPath id={`${id}-mask`}>
        {shape === "circle" ? (
          <circle cx={BOX / 2} cy={BOX / 2} r={BOX / 2} />
        ) : (
          <rect height={BOX} rx={ROLE_AVATAR_RADIUS} width={BOX} />
        )}
      </clipPath>
      <g clipPath={`url(#${id}-mask)`}>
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
      </g>
      <Hairline box={BOX} radius={ROLE_AVATAR_RADIUS} shape={shape} />
    </svg>
  );
}

/** Up to two letters from a name, for a tile with no given initials. */
function nameInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  const out = letters
    .map((w) => [...w][0])
    .join("")
    .toUpperCase();
  return out || "?";
}

/** The hairline `border` token around the tile, so a pale ground still reads on a light page. */
function Hairline({ box, radius, shape }: { box: number; radius: number; shape: AvatarShape }) {
  const w = box / 66;
  return shape === "circle" ? (
    <circle
      className="stroke-border"
      cx={box / 2}
      cy={box / 2}
      fill="none"
      r={box / 2 - w / 2}
      strokeWidth={w}
    />
  ) : (
    <rect
      className="stroke-border"
      fill="none"
      height={box - w}
      rx={radius - w / 2}
      strokeWidth={w}
      width={box - w}
      x={w / 2}
      y={w / 2}
    />
  );
}
