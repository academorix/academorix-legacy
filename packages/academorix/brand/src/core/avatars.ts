/**
 * The Academorix character avatars (owner decision, 2026-11-11; rule in `apps/academorix/help/src/internal/standards/ui.md`,
 * "Avatars"). This file is the only drawing source: the console draws its nodes inline, the
 * mobile app hands its markup to react-native-svg, and `avatars.css`, `assets/avatars/*.svg`
 * and `assets/docs/generated/avatars.html` are generated from it (README, "Avatars").
 *
 * Two looks, one geometry (`avatar-parts.ts`):
 *  - `soft3d`: rounded and shaded. Big forms wear a radial gradient, the face gets a forehead
 *    highlight and cheeks, the bust casts a soft shadow.
 *  - `flat`: the same shapes in solid fills, leaning forward like the brand illustrations.
 *
 * A character is built from parts (head, skin, hair or headwear, expression, the role's outfit
 * or the sport's kit). Which parts a person wears, what they may change and which ids exist is
 * decided in `@academorix/domain` (`defaultAvatar()`, `avatarOptions()`, `parseAvatarConfig()`);
 * this file only draws what it is given. Faces are friendly and abstract: never a likeness.
 *
 * Small sizes: under 40 px the fine details (cheeks, highlights, brows, glints, buttons) are
 * dropped and the eyes and mouth are drawn bolder, instead of shrinking everything.
 */
import {
  AVATAR_BADGES,
  AVATAR_BADGE_SLOT,
  AVATAR_BADGE_TAILS,
  AVATAR_SEASONS,
  type AvatarBadge,
  type AvatarSeason,
} from "./avatar-overlays";
import {
  AVATAR_BACKGROUNDS,
  AVATAR_BEARDS,
  AVATAR_BELTS,
  AVATAR_EXPRESSIONS,
  AVATAR_FACE_SHADING,
  AVATAR_FIXED_TONES,
  AVATAR_GLASSES,
  AVATAR_GROUND_SHADOW,
  AVATAR_HAIR,
  AVATAR_HAIR_TONES,
  AVATAR_HEADS,
  AVATAR_KITS,
  AVATAR_NECK,
  AVATAR_ROLE_OUTFITS,
  AVATAR_SKINS,
  C,
  avatarClubPalette,
  avatarKitPalette,
  colourwayColours,
  isAvatarHex,
  type AvatarBackground,
  type AvatarClubTheme,
  type AvatarBeard,
  type AvatarBelt,
  type AvatarColourway,
  type AvatarExpression,
  type AvatarFamily,
  type AvatarGlasses,
  type AvatarHair,
  type AvatarHairTone,
  type AvatarHead,
  type AvatarKit,
  type AvatarMaterial,
  type AvatarRoleOutfit,
  type AvatarSkin,
  type AvatarSpec,
  type AvatarStyle,
  type AvatarTone,
} from "./avatar-parts";

export * from "./avatar-overlays";
export * from "./avatar-parts";

/** Canvas and rounded-square radius (the same proportion as the initials tile: 36 of 132). */
export const AVATAR_BOX = 400;
export const AVATAR_RADIUS = 109;

/** The forward lean of the `flat` style: the illustration set's slant. */
export const AVATAR_FLAT_LEAN = "translate(26 0) skewX(-6)";

/**
 * The bust fills the mask: a little enlarged at full size, and more under 40 px, where the
 * face matters more than the shoulders.
 */
export const AVATAR_ZOOM = {
  full: "matrix(1.1 0 0 1.1 -20 -30)",
  small: "matrix(1.22 0 0 1.22 -44 -58)",
} as const;

/** Under this many pixels an avatar is drawn in its simplified form. */
export const AVATAR_SMALL_BELOW = 40;

/** Everything needed to draw one character. Resolved by `defaultAvatar()` in the domain. */
export interface AvatarCharacter {
  style: AvatarStyle;
  head: AvatarHead;
  skin: AvatarSkin;
  hair: AvatarHair;
  /** The hair colour; unused by bald heads and headwear. */
  tone: AvatarHairTone;
  expression: AvatarExpression;
  background: AvatarBackground;
  /** The role's outfit, or an athlete's kit. */
  outfit: AvatarRoleOutfit | AvatarKit;
  /** Kits only. */
  colourway?: AvatarColourway | null;
  /** The gi's belt. */
  belt?: AvatarBelt | null;
  beard?: AvatarBeard | null;
  glasses?: AvatarGlasses | null;
}

export type AvatarMask = "squircle" | "circle";

/** One SVG element: the same names in SVG markup, React and react-native-svg's `SvgXml`. */
export interface AvatarNode {
  tag: string;
  attrs: Readonly<Record<string, string | number>>;
  /** `full`: hidden under 40 px; `small`: shown only under 40 px (`detail: "auto"`). */
  detail?: "full" | "small";
  /** The bust group: `avatars.css` enlarges it under 40 px (`detail: "auto"`). */
  bust?: true;
  children?: readonly AvatarNode[];
}

interface GradientDef {
  key: string;
  kind: "form" | "bg" | "shadow";
  tone: AvatarTone;
}

/** The id prefix of the gradients a page defines once (`avatarPageDefs`). */
export const AVATAR_PAGE_PREFIX = "acx-av";

export interface AvatarDrawOptions {
  /**
   * Where the gradients live. `page`: the page defines them once (`avatarPageDefs`) and every
   * avatar points at the same ids, so a list of avatars repeats nothing and no ids clash. A
   * string: this avatar carries its own, under that unique prefix (standalone files, native).
   */
  gradients: "page" | string;
  /** The academy's brand colour: the kit's colour. Not a hex colour = the default green. */
  kitColour?: string | null;
  /**
   * The academy's theme colours for the `club` colourway (`colourwayColours`). Absent, off, not
   * hex or too low in contrast: a club kit is drawn as the home kit.
   */
  club?: AvatarClubTheme | null;
  /** `auto` emits both forms and lets `avatars.css` pick by the rendered width. */
  detail: "full" | "small" | "auto";
  mask?: AvatarMask;
  season?: AvatarSeason | null;
  badge?: AvatarBadge | null;
}

export interface AvatarDrawing {
  /** The gradients this drawing points at (empty in `flat` without a badge or season). */
  defs: readonly AvatarNode[];
  /** Background and bust: goes inside the mask. */
  body: readonly AvatarNode[];
  /** Season ring, badge ring and ribbon: goes over the mask, unclipped. */
  frame: readonly AvatarNode[];
}

function gradientNode(id: string, g: GradientDef): AvatarNode {
  const stop = (offset: number, colour: string, opacity?: number): AvatarNode => ({
    tag: "stop",
    attrs:
      opacity === undefined
        ? { offset, "stop-color": colour }
        : { offset, "stop-color": colour, "stop-opacity": opacity },
  });
  if (g.kind === "shadow")
    return {
      tag: "radialGradient",
      attrs: { id, cx: 0.5, cy: 0.5, r: 0.5 },
      children: [stop(0, "#0b1407", 0.42), stop(1, "#0b1407", 0)],
    };
  if (g.kind === "bg")
    return {
      tag: "radialGradient",
      attrs: { id, cx: 0.35, cy: 0.25, r: 0.9 },
      children: [stop(0, g.tone.light), stop(1, g.tone.deep)],
    };
  return {
    tag: "radialGradient",
    attrs: { id, cx: 0.36, cy: 0.22, r: 0.95 },
    children: [stop(0, g.tone.light), stop(0.55, g.tone.base), stop(1, g.tone.deep)],
  };
}

const SHADOW: GradientDef = { key: "shadow", kind: "shadow", tone: AVATAR_FIXED_TONES.ink };

/**
 * Every gradient an avatar can point at, for a page to define once (inside one hidden
 * `<svg><defs>`; console: `AvatarDefs`). `kitColour` is the academy's brand colour; `club` its
 * theme colours (the `club` colourway's gradients are defined only when both are hex).
 */
export function avatarPageDefs(
  kitColour?: string | null,
  club?: AvatarClubTheme | null,
): readonly AvatarNode[] {
  const kit = avatarKitPalette(kitColour);
  const clubKit =
    club && isAvatarHex(club.primary) && isAvatarHex(club.accent)
      ? avatarClubPalette(club.primary, club.accent)
      : null;
  const form = (key: string, tone: AvatarTone): GradientDef => ({ key, kind: "form", tone });
  const all: GradientDef[] = [
    SHADOW,
    ...Object.entries(AVATAR_SKINS).map(([k, t]) => form(`skin-${k}`, t)),
    ...Object.entries(AVATAR_HAIR_TONES).map(([k, t]) => form(`hair-${k}`, t)),
    ...Object.entries(AVATAR_BELTS).map(([k, t]) => form(`belt-${k}`, t)),
    ...Object.entries(AVATAR_FIXED_TONES).map(([k, t]) => form(k, t)),
    form("kit", kit.kit),
    form("trim", kit.trim),
    ...(clubKit ? [form("club", clubKit.kit), form("clubTrim", clubKit.trim)] : []),
    ...Object.entries(AVATAR_BACKGROUNDS).map(([k, tone]): GradientDef => ({
      key: `bg-${k}`,
      kind: "bg",
      tone,
    })),
    ...Object.entries(AVATAR_SEASONS).flatMap(([k, s]): GradientDef[] =>
      s.bg ? [{ key: `season-${k}`, kind: "bg", tone: s.bg }] : [],
    ),
  ];
  return all.map((g) => gradientNode(`${AVATAR_PAGE_PREFIX}-${g.key}`, g));
}

const isKit = (outfit: AvatarCharacter["outfit"]): outfit is AvatarKit => outfit in AVATAR_KITS;

/** Draws one character: gradients, the masked body and the unmasked frame. */
export function avatarDrawing(c: AvatarCharacter, o: AvatarDrawOptions): AvatarDrawing {
  const prefix = o.gradients === "page" ? AVATAR_PAGE_PREFIX : o.gradients;
  const kit = avatarKitPalette(o.kitColour);
  const skin = AVATAR_SKINS[c.skin];
  const hairTone = AVATAR_HAIR_TONES[c.tone];
  const season = o.season ? AVATAR_SEASONS[o.season] : null;
  const ground = season?.bg ?? AVATAR_BACKGROUNDS[c.background];
  const wear = isKit(c.outfit) ? colourwayColours(c.colourway, o.club, ground.base) : null;
  const club = wear?.colours ? avatarClubPalette(...wear.colours) : kit;
  const families: Record<AvatarFamily, { key: string; tone: AvatarTone }> = {
    skin: { key: `skin-${c.skin}`, tone: skin },
    hair: { key: `hair-${c.tone}`, tone: hairTone },
    belt: { key: `belt-${c.belt ?? "white"}`, tone: AVATAR_BELTS[c.belt ?? "white"] },
    kit: { key: "kit", tone: kit.kit },
    trim: { key: "trim", tone: kit.trim },
    club: { key: "club", tone: club.kit },
    clubTrim: { key: "clubTrim", tone: club.trim },
    bg: season?.bg
      ? { key: `season-${o.season}`, tone: season.bg }
      : { key: `bg-${c.background}`, tone: AVATAR_BACKGROUNDS[c.background] },
    garment: { key: "garment", tone: AVATAR_FIXED_TONES.garment },
    garment2: { key: "garment2", tone: AVATAR_FIXED_TONES.garment2 },
    ink: { key: "ink", tone: AVATAR_FIXED_TONES.ink },
    light: { key: "light", tone: AVATAR_FIXED_TONES.light },
    accent: { key: "accent", tone: AVATAR_FIXED_TONES.accent },
  };
  const used = new Map<string, GradientDef>();
  const ref = (g: GradientDef): string => {
    used.set(g.key, g);
    return `url(#${prefix}-${g.key})`;
  };

  const paint = (m: AvatarMaterial): string => {
    if (m.startsWith("#")) return m;
    if (m === "mouth") return skin.mouth;
    if (m === "brow") return hairTone.deep;
    if (m === "shadow") return ref(SHADOW);
    const [family, shade] = m.split(".") as [AvatarFamily, "light" | "flat" | "deep" | undefined];
    const f = families[family];
    if (shade) return f.tone[shade === "flat" ? "base" : shade];
    if (c.style === "flat") return f.tone.base;
    return ref({ key: f.key, kind: family === "bg" ? "bg" : "form", tone: f.tone });
  };

  const node = (s: AvatarSpec): AvatarNode | null => {
    if (s.style && s.style !== c.style) return null;
    if (s.at && o.detail !== "auto" && s.at !== o.detail) return null;
    const attrs: Record<string, string | number> = { ...s.attrs };
    if (s.stroke) {
      attrs.fill = "none";
      attrs.stroke = paint(s.stroke);
      attrs["stroke-width"] = s.sw ?? 6;
      attrs["stroke-linecap"] = "round";
      attrs["stroke-linejoin"] = "round";
    } else if (s.fill) {
      attrs.fill = paint(s.fill);
      if (s.evenodd) attrs["fill-rule"] = "evenodd";
    }
    if (s.opacity !== undefined) attrs.opacity = s.opacity;
    if (s.transform) attrs.transform = s.transform;
    return s.at && o.detail === "auto"
      ? { tag: s.tag, attrs, detail: s.at }
      : { tag: s.tag, attrs };
  };
  const nodes = (specs: readonly AvatarSpec[]): AvatarNode[] => specs.flatMap((s) => node(s) ?? []);

  const head = AVATAR_HEADS[c.head];
  const hair = AVATAR_HAIR[c.hair];
  const outfit = isKit(c.outfit)
    ? AVATAR_KITS[c.outfit](...(wear ?? colourwayColours("home")).parts)
    : AVATAR_ROLE_OUTFITS[c.outfit];
  const bust: AvatarSpec[] = [
    ...outfit.base,
    ...hair.back,
    ...AVATAR_NECK,
    ...outfit.collar,
    C(200 - head.ear.dx, head.ear.y, 16, "skin.deep"),
    C(200 + head.ear.dx, head.ear.y, 16, "skin.deep"),
    head.shape,
    ...AVATAR_FACE_SHADING,
    ...(c.beard ? AVATAR_BEARDS[c.beard] : []),
    ...AVATAR_EXPRESSIONS[c.expression],
    ...hair.front,
    ...(c.glasses ? AVATAR_GLASSES[c.glasses] : []),
    ...outfit.over,
  ];

  const B = AVATAR_BOX;
  const body: AvatarNode[] = [
    { tag: "rect", attrs: { width: B, height: B, fill: paint("bg") } },
    ...nodes(season?.back ?? []),
    ...nodes([AVATAR_GROUND_SHADOW]),
    {
      tag: "g",
      attrs: { transform: AVATAR_ZOOM[o.detail === "small" ? "small" : "full"] },
      ...(o.detail === "auto" ? { bust: true as const } : {}),
      children:
        c.style === "flat"
          ? [{ tag: "g", attrs: { transform: AVATAR_FLAT_LEAN }, children: nodes(bust) }]
          : nodes(bust),
    },
  ];
  const mask = o.mask ?? "squircle";
  // The props sit in the top corners; a round mask cuts those, so they move inwards.
  if (season)
    body.push({
      tag: "g",
      attrs: {
        transform: mask === "circle" ? "matrix(0.78 0 0 0.78 44 44)" : "matrix(0.9 0 0 0.9 20 20)",
      },
      children: nodes(season.front),
    });

  const ring = (colour: string, width: number): AvatarNode =>
    mask === "circle"
      ? {
          tag: "circle",
          attrs: {
            cx: B / 2,
            cy: B / 2,
            r: B / 2 - width / 2,
            fill: "none",
            stroke: colour,
            "stroke-width": width,
          },
        }
      : {
          tag: "rect",
          attrs: {
            x: width / 2,
            y: width / 2,
            width: B - width,
            height: B - width,
            rx: AVATAR_RADIUS - width / 2,
            fill: "none",
            stroke: colour,
            "stroke-width": width,
          },
        };
  const frame: AvatarNode[] = [];
  const badge = o.badge ? AVATAR_BADGES[o.badge] : null;
  if (badge) frame.push(ring(badge.colour, 18));
  else if (season) frame.push(ring(season.ring, 16));
  if (badge) {
    const { cx, cy, r } = AVATAR_BADGE_SLOT;
    const tails: AvatarNode[] =
      o.detail === "small"
        ? []
        : AVATAR_BADGE_TAILS.map((d) => ({
            tag: "path",
            attrs: { d, fill: badge.colour, stroke: "#ffffff", "stroke-width": 5 },
            ...(o.detail === "auto" ? { detail: "full" as const } : {}),
          }));
    const glyph: AvatarNode[] =
      o.detail === "small"
        ? []
        : [
            {
              tag: "g",
              attrs: { transform: "scale(1.3)" },
              ...(o.detail === "auto" ? { detail: "full" as const } : {}),
              children: nodes(badge.glyph.map(({ at: _at, ...s }) => s)),
            },
          ];
    frame.push({
      tag: "g",
      attrs: { transform: `translate(${cx} ${cy})` },
      children: [
        ...tails,
        {
          tag: "circle",
          attrs: { r, fill: badge.colour, stroke: "#ffffff", "stroke-width": 8 },
        },
        ...glyph,
      ],
    });
  }

  return {
    defs: [...used.values()].map((g) => gradientNode(`${prefix}-${g.key}`, g)),
    body,
    frame,
  };
}

const DETAIL_CLASS = { full: "acx-av-full", small: "acx-av-small" } as const;

/** The CSS class a node carries in `detail: "auto"` (see `AVATAR_CSS`). */
export function avatarNodeClass(n: AvatarNode): string | undefined {
  return n.bust ? "acx-av-bust" : n.detail ? DETAIL_CLASS[n.detail] : undefined;
}

/** Nodes as SVG markup. */
export function avatarMarkup(nodes: readonly AvatarNode[]): string {
  return nodes
    .map((n) => {
      const cls = avatarNodeClass(n);
      const attrs = Object.entries(n.attrs)
        .map(([k, v]) => ` ${k}="${v}"`)
        .join("");
      const open = `<${n.tag}${cls ? ` class="${cls}"` : ""}${attrs}`;
      return n.children ? `${open}>${avatarMarkup(n.children)}</${n.tag}>` : `${open}/>`;
    })
    .join("");
}

/**
 * The web rules every page that draws avatars needs (generated into `avatars.css`): the avatar
 * is a size container, and under 40 px its fine details give way to the bolder small form.
 */
export const AVATAR_CSS = `.acx-avatar {
  container-type: inline-size;
}
.acx-av-small {
  display: none;
}
@container (max-width: 39.98px) {
  .acx-av-full {
    display: none;
  }
  .acx-av-small {
    display: inline;
  }
  .acx-av-bust {
    transform: matrix(1.22, 0, 0, 1.22, -44, -58);
  }
}
`;

export interface AvatarSvgOptions {
  mask?: AvatarMask;
  /** Scopes this avatar's gradient and clip ids where several share one document. */
  id?: string;
  /** Pixels. Also decides the detail: under 40 the simplified form is drawn. */
  size?: number;
  /** Overrides the detail picked from `size`. */
  detail?: "full" | "small";
  kitColour?: string | null;
  /** The academy's theme colours for the `club` colourway (see `AvatarDrawOptions.club`). */
  club?: AvatarClubTheme | null;
  season?: AvatarSeason | null;
  badge?: AvatarBadge | null;
  /** Draws the hairline in this colour. */
  border?: string;
  /** Names it; otherwise `aria-hidden`. */
  label?: string;
}

/**
 * One character as standalone SVG markup carrying its own gradients (react-native-svg's
 * `SvgXml`, the static files, the contact sheet, email).
 */
export function avatarSvg(c: AvatarCharacter, o: AvatarSvgOptions = {}): string {
  const B = AVATAR_BOX;
  const mask = o.mask ?? "squircle";
  const id = o.id ?? "av";
  const detail =
    o.detail ?? (o.size !== undefined && o.size < AVATAR_SMALL_BELOW ? "small" : "full");
  const d = avatarDrawing(c, {
    gradients: id,
    kitColour: o.kitColour,
    club: o.club,
    detail,
    mask,
    season: o.season,
    badge: o.badge,
  });
  const size = o.size ? ` width="${o.size}" height="${o.size}"` : "";
  const a11y = o.label ? ` role="img" aria-label="${o.label}"` : ` aria-hidden="true"`;
  const clip =
    mask === "circle"
      ? `<circle cx="${B / 2}" cy="${B / 2}" r="${B / 2}"/>`
      : `<rect width="${B}" height="${B}" rx="${AVATAR_RADIUS}"/>`;
  const border = !o.border
    ? ""
    : mask === "circle"
      ? `<circle cx="${B / 2}" cy="${B / 2}" r="${B / 2 - 3}" fill="none" stroke="${o.border}" stroke-width="6"/>`
      : `<rect x="3" y="3" width="${B - 6}" height="${B - 6}" rx="${AVATAR_RADIUS - 3}" fill="none" stroke="${o.border}" stroke-width="6"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${B} ${B}"${size}${a11y}>`,
    `<defs>${avatarMarkup(d.defs)}<clipPath id="${id}-mask">${clip}</clipPath></defs>`,
    `<g clip-path="url(#${id}-mask)">${avatarMarkup(d.body)}</g>`,
    border,
    avatarMarkup(d.frame),
    `</svg>`,
  ].join("");
}
