/**
 * The avatar files in `@academorix/brand` (`avatars.css`, `assets/avatars/*.svg`,
 * `docs/generated/avatars.html`) are drawn here from `avatars.ts` (the drawing) and
 * `@academorix/domain` (who wears what), so they can never drift from what the apps draw. To
 * redraw after a change:
 *
 *   UPDATE_AVATAR_SET=1 pnpm --filter @academorix/mobile exec vitest run lib/default-avatar-set
 *
 * It lives in this package because it already depends on both `@academorix/brand` and
 * `@academorix/domain` and runs node tests (see `app-icon.test.ts`).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AVATAR_BACKGROUND_NAMES,
  AVATAR_BADGE_NAMES,
  AVATAR_BEARD_NAMES,
  AVATAR_BELT_NAMES,
  AVATAR_BOX,
  AVATAR_COLOURWAY_NAMES,
  AVATAR_CSS,
  AVATAR_EXPRESSION_NAMES,
  AVATAR_GLASSES_NAMES,
  AVATAR_HAIR_NAMES,
  AVATAR_HAIR_TONE_NAMES,
  AVATAR_HEADWEAR,
  AVATAR_HEAD_NAMES,
  AVATAR_KIT_NAMES,
  AVATAR_PAGE_PREFIX,
  AVATAR_RADIUS,
  AVATAR_ROLE_OUTFIT_NAMES,
  AVATAR_SEASON_NAMES,
  AVATAR_SKINS,
  AVATAR_SKIN_NAMES,
  AVATAR_STYLE_NAMES,
  avatarDrawing,
  avatarKitPalette,
  avatarMarkup,
  avatarPageDefs,
  avatarSvg,
  hexLuminance,
  type AvatarBadge,
  type AvatarCharacter as DrawnCharacter,
  type AvatarClubTheme,
  type AvatarNode,
  type AvatarSeason,
  type AvatarStyle,
} from "@academorix/brand/avatars";
import {
  AVATAR_BACKGROUNDS,
  AVATAR_BADGES,
  AVATAR_EXPRESSIONS,
  AVATAR_EXTRAS,
  AVATAR_HAIRS,
  AVATAR_HEADS,
  AVATAR_KITS,
  AVATAR_ROLES,
  AVATAR_ROLE_OUTFITS,
  AVATAR_SEASONS,
  AVATAR_SKINS as DOMAIN_SKINS,
  AVATAR_STYLES,
  SPORTS,
  avatarCharacter,
  avatarRoleFor,
  type AvatarCharacter,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

const BRAND = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "academorix",
  "brand",
);
const SET_DIR = join(BRAND, "assets/avatars");
const SHEET = join(BRAND, "assets/docs/generated/avatars.html");
const TOKENS_CSS = join(BRAND, "assets/css/avatars.css");
const UPDATE = process.env.UPDATE_AVATAR_SET === "1";
const B = AVATAR_BOX;
/** A fixed sample theme for the `club` colourway: each academy's own colours replace it. */
const SAMPLE_CLUB: AvatarClubTheme = { primary: "#1f3a93", accent: "#f2c230" };

/** The domain's character is what the brand draws: same fields, same ids (compile-time too). */
const drawn = (c: AvatarCharacter): DrawnCharacter => c;

const role = (r: (typeof AVATAR_ROLES)[number], style: AvatarStyle): DrawnCharacter =>
  drawn(avatarCharacter({ role: r, avatar: { style } }));

/** A character with every part named, for the spreads. */
const model = (i: number, over: Partial<DrawnCharacter> = {}): DrawnCharacter => ({
  style: "soft3d",
  head: AVATAR_HEAD_NAMES[i % AVATAR_HEAD_NAMES.length]!,
  skin: AVATAR_SKIN_NAMES[i % AVATAR_SKIN_NAMES.length]!,
  hair: "short",
  tone: AVATAR_HAIR_TONE_NAMES[i % AVATAR_HAIR_TONE_NAMES.length]!,
  expression: AVATAR_EXPRESSION_NAMES[i % AVATAR_EXPRESSION_NAMES.length]!,
  background: AVATAR_BACKGROUND_NAMES[i % AVATAR_BACKGROUND_NAMES.length]!,
  outfit: "guardian",
  ...over,
});

interface Cell {
  label: string;
  c: DrawnCharacter;
  kitColour?: string;
  /** The academy theme colours a `club` kit is drawn in. */
  club?: AvatarClubTheme;
  season?: AvatarSeason;
  badge?: AvatarBadge;
  /** Shown in one style only (the belts: colour is the point, not the look). */
  only?: AvatarStyle;
}
interface Section {
  title: string;
  note: string;
  cells: Cell[];
}

const SECTIONS: Section[] = [
  {
    title: "Roles",
    note: "The role is the outfit: whistle, collar, lanyard, cross badge, crest pin, sport kit.",
    cells: AVATAR_ROLES.map((r) => ({ label: r, c: role(r, "soft3d") })),
  },
  {
    title: "Hair and headwear",
    note: "Every option is offered to everyone. Headwear, a shaved head and sports caps are only chosen, never assigned.",
    cells: AVATAR_HAIR_NAMES.map((hair, i) => ({
      label: hair,
      c: model(i, { hair, outfit: i % 2 ? "training" : "guardian" }),
    })),
  },
  {
    title: "Faces",
    note: "Four head shapes, six skin tones, four expressions, six hair colours. Facial hair and glasses are adult parts.",
    cells: [
      ...AVATAR_HEAD_NAMES.map((head, i) => ({
        label: `head ${head}`,
        c: model(i, { head, hair: "bald", outfit: "owner" }),
      })),
      ...AVATAR_SKIN_NAMES.map((skin, i) => ({
        label: `skin ${skin}`,
        c: model(i + 1, { skin, hair: "fade", tone: "black", outfit: "admin" }),
      })),
      ...AVATAR_EXPRESSION_NAMES.map((expression, i) => ({
        label: expression,
        c: model(i + 2, { expression, hair: "crop", outfit: "coach" }),
      })),
      ...AVATAR_HAIR_TONE_NAMES.map((tone, i) => ({
        label: `hair ${tone}`,
        c: model(i + 3, { tone, hair: "side-part", outfit: "medical" }),
      })),
      ...AVATAR_BEARD_NAMES.map((beard, i) => ({
        label: `beard ${beard}`,
        c: model(i, { beard, hair: "short", outfit: "coach" }),
      })),
      ...AVATAR_GLASSES_NAMES.map((glasses, i) => ({
        label: `glasses ${glasses}`,
        c: model(i + 4, { glasses, hair: "bob", outfit: "admin" }),
      })),
    ],
  },
  {
    title: "Sport kits",
    note: "One per sport family, from sport(key).card.avatarKit; training and fitness are generic. The kit colour is the academy's; the club colourway wears its theme's primary and accent (a sample here) and falls back to home below 3:1.",
    cells: [
      ...AVATAR_KIT_NAMES.map((outfit, i) => ({
        label: outfit,
        c: model(i, { outfit, hair: AVATAR_HAIR_NAMES[(i * 5) % 12]!, belt: "green" }),
      })),
      ...AVATAR_COLOURWAY_NAMES.filter((w) => w !== "home" && w !== "club").map((colourway, i) => ({
        label: `football ${colourway}`,
        c: model(i + 2, { outfit: "football", colourway }),
      })),
      {
        label: "club (sample colours)",
        c: model(4, { outfit: "football", colourway: "club" }),
        club: SAMPLE_CLUB,
      },
      ...["#c0392b", "#1f4fa3", "#f2c230"].map((kitColour, i) => ({
        label: `academy ${kitColour}`,
        c: model(i + 4, { outfit: "football", hair: "curly" }),
        kitColour,
      })),
      ...AVATAR_BELT_NAMES.map((belt, i) => ({
        label: `belt ${belt}`,
        c: model(i, { outfit: "martial-arts", belt, hair: "crop" }),
        only: "soft3d" as const,
      })),
    ],
  },
  {
    title: "Seasonal themes",
    note: "A background, a small prop and a ring, inside a date window the academy switches on. No flag, emblem or script.",
    cells: AVATAR_SEASON_NAMES.map((season, i) => ({
      label: season,
      c: model(i, {
        outfit: i % 2 ? "football" : "coach",
        hair: AVATAR_HAIR_NAMES[(i * 3) % 12]!,
      }),
      season,
    })),
  },
  {
    title: "Badges",
    note: "A ring frame and a corner ribbon. Birthday and new joiner are awarded today; the rest wait for the awards system.",
    cells: AVATAR_BADGE_NAMES.map((badge, i) => ({
      label: badge,
      c: model(i + 1, { outfit: "training", hair: AVATAR_HAIR_NAMES[(i * 4 + 2) % 12]! }),
      badge,
    })),
  },
];

const SIZES = [32, 64, 128] as const;

/** One drawing as a `<symbol>`: the masked body and the frame, pointing at the page's gradients. */
function symbol(id: string, cell: Cell, style: AvatarStyle, detail: "full" | "small"): string {
  const d = avatarDrawing(
    { ...cell.c, style },
    {
      // An academy colour needs its own kit gradient; everything else shares the page's.
      gradients: cell.kitColour || cell.club ? id : "page",
      kitColour: cell.kitColour,
      club: cell.club,
      detail,
      season: cell.season,
      badge: cell.badge,
    },
  );
  const defs = cell.kitColour || cell.club ? `<defs>${avatarMarkup(d.defs)}</defs>` : "";
  return `<symbol id="${id}" viewBox="0 0 ${B} ${B}">${defs}<g clip-path="url(#sheet-mask)">${avatarMarkup(d.body)}</g>${avatarMarkup(d.frame)}</symbol>`;
}

function contactSheet(): string {
  const symbols: string[] = [];
  const blocks = SECTIONS.map((section, s) => {
    const rows = AVATAR_STYLE_NAMES.map((style) => {
      const cells = section.cells
        .filter((cell) => !cell.only || cell.only === style)
        .map((cell) => {
          const i = section.cells.indexOf(cell);
          const id = `a${s}-${i}-${style}`;
          symbols.push(
            symbol(`${id}-f`, cell, style, "full"),
            symbol(`${id}-s`, cell, style, "small"),
          );
          const sizes = SIZES.map(
            (px) =>
              `<svg width="${px}" height="${px}" viewBox="0 0 ${B} ${B}" role="img" aria-label="${cell.label}, ${style}, ${px} px"><use href="#${id}-${px < 40 ? "s" : "f"}"/></svg>`,
          ).join("");
          return `<figure><div class="sizes">${sizes}</div><figcaption>${cell.label}</figcaption></figure>`;
        })
        .join("\n");
      return `<h3>${style === "soft3d" ? "Soft 3D" : "Bold flat"}</h3>\n<div class="grid">\n${cells}\n</div>`;
    }).join("\n");
    return `<section>\n<h2>${section.title}</h2>\n<p>${section.note}</p>\n${rows}\n</section>`;
  }).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Academorix character avatars</title>
<!-- Generated from avatars.ts by apps/academorix/mobile/src/functions/__tests__/default-avatar-set.test.ts; do not edit by hand. -->
<style>
  body { margin: 0; font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  .page { padding: 24px 16px 40px; }
  .light { background: #f6f8f1; color: #141a0e; }
  .dark { background: #0f120c; color: #eef2e6; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 17px; margin: 28px 0 2px; }
  h3 { font-size: 13px; margin: 14px 0 6px; opacity: 0.7; font-weight: 600; }
  p { margin: 0; max-width: 78ch; opacity: 0.75; }
  .grid { display: flex; flex-wrap: wrap; gap: 14px 18px; }
  figure { margin: 0; display: flex; flex-direction: column; gap: 4px; }
  .sizes { display: flex; align-items: flex-end; gap: 6px; }
  figcaption { font-size: 11px; opacity: 0.75; }
</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<defs>
<clipPath id="sheet-mask"><rect width="${B}" height="${B}" rx="${AVATAR_RADIUS}"/></clipPath>
${avatarMarkup(avatarPageDefs())}
${symbols.join("\n")}
</defs>
</svg>
${(["light", "dark"] as const)
  .map(
    (mode) => `<div class="page ${mode}">
<h1>Character avatars: ${mode} page</h1>
<p>Every role, part, kit, seasonal theme and badge in both styles at 32, 64 and 128 px. Under 40 px the fine details are dropped and the face is drawn bolder.</p>
${blocks}
</div>`,
  )
  .join("\n")}
</body>
</html>
`;
}

/** The static files: every role and every kit in both styles, with their own gradients. */
function staticSet(): [name: string, svg: string][] {
  return AVATAR_STYLE_NAMES.flatMap((style) => [
    ...AVATAR_ROLES.map((r): [string, string] => [
      `${r}-${style}`,
      avatarSvg(role(r, style), { id: `${r}-${style}` }),
    ]),
    ...AVATAR_KIT_NAMES.map((kit): [string, string] => [
      `kit-${kit}-${style}`,
      avatarSvg(
        { ...role("athlete", style), outfit: kit, colourway: "home", belt: "white" },
        {
          id: `kit-${kit}-${style}`,
        },
      ),
    ]),
  ]);
}

function tokensCss(): string {
  return `/*
 * Academorix avatar rules (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"). Generated from avatars.ts by
 * apps/academorix/mobile/src/functions/__tests__/default-avatar-set.test.ts; do not edit by hand. Import after tokens.css.
 * An avatar is a size container: under 40 px its fine details give way to the bolder small
 * form and the bust is enlarged. Colours are in the drawing itself (the same in light and dark).
 */
${AVATAR_CSS}`;
}

const flat = (nodes: readonly AvatarNode[]): AvatarNode[] =>
  nodes.flatMap((n) => [n, ...flat(n.children ?? [])]);
const geometry = (n: AvatarNode): string => {
  const { fill: _f, stroke: _s, opacity: _o, ...rest } = n.attrs as Record<string, unknown>;
  return `${n.tag} ${JSON.stringify(rest)}`;
};
const draw = (c: DrawnCharacter, o: { season?: AvatarSeason; badge?: AvatarBadge } = {}) =>
  avatarDrawing(c, { gradients: "page", detail: "full", ...o });
const shapes = (c: DrawnCharacter, o: { season?: AvatarSeason; badge?: AvatarBadge } = {}) => {
  const d = draw(c, o);
  return flat([...d.body, ...d.frame]).filter((n) => n.tag !== "g");
};

/** Every part once, as [name, the character and overlay that wears it]. */
const EVERY_PART: [string, DrawnCharacter, { season?: AvatarSeason; badge?: AvatarBadge }][] = [
  ...AVATAR_HEAD_NAMES.map((head): [string, DrawnCharacter, object] => [
    `head ${head}`,
    model(0, { head }),
    {},
  ]),
  ...AVATAR_SKIN_NAMES.map((skin): [string, DrawnCharacter, object] => [
    `skin ${skin}`,
    model(0, { skin }),
    {},
  ]),
  ...AVATAR_HAIR_NAMES.map((hair): [string, DrawnCharacter, object] => [
    `hair ${hair}`,
    model(0, { hair }),
    {},
  ]),
  ...AVATAR_EXPRESSION_NAMES.map((expression): [string, DrawnCharacter, object] => [
    `expression ${expression}`,
    model(0, { expression }),
    {},
  ]),
  ...AVATAR_BEARD_NAMES.map((beard): [string, DrawnCharacter, object] => [
    `beard ${beard}`,
    model(0, { beard }),
    {},
  ]),
  ...AVATAR_GLASSES_NAMES.map((glasses): [string, DrawnCharacter, object] => [
    `glasses ${glasses}`,
    model(0, { glasses }),
    {},
  ]),
  ...AVATAR_ROLE_OUTFIT_NAMES.map((outfit): [string, DrawnCharacter, object] => [
    `outfit ${outfit}`,
    model(0, { outfit }),
    {},
  ]),
  ...AVATAR_KIT_NAMES.flatMap((outfit) =>
    AVATAR_COLOURWAY_NAMES.map((colourway): [string, DrawnCharacter, object] => [
      `kit ${outfit} ${colourway}`,
      model(0, { outfit, colourway, belt: "blue" }),
      {},
    ]),
  ),
  ...AVATAR_SEASON_NAMES.map((season): [string, DrawnCharacter, object] => [
    `season ${season}`,
    model(0),
    { season },
  ]),
  ...AVATAR_BADGE_NAMES.map((badge): [string, DrawnCharacter, object] => [
    `badge ${badge}`,
    model(0),
    { badge },
  ]),
];

describe("character avatars in @academorix/brand", () => {
  it("draws exactly the ids the domain hands out", () => {
    expect(AVATAR_STYLE_NAMES).toEqual([...AVATAR_STYLES]);
    expect(AVATAR_HEAD_NAMES).toEqual([...AVATAR_HEADS]);
    expect(AVATAR_SKIN_NAMES).toEqual([...DOMAIN_SKINS]);
    expect(AVATAR_HAIR_NAMES).toEqual([...AVATAR_HAIRS]);
    expect(AVATAR_EXPRESSION_NAMES).toEqual([...AVATAR_EXPRESSIONS]);
    expect(AVATAR_BACKGROUND_NAMES).toEqual([...AVATAR_BACKGROUNDS]);
    expect(AVATAR_ROLE_OUTFIT_NAMES).toEqual([...AVATAR_ROLE_OUTFITS]);
    expect(AVATAR_KIT_NAMES).toEqual([...AVATAR_KITS]);
    expect(AVATAR_SEASON_NAMES).toEqual([...AVATAR_SEASONS]);
    expect(AVATAR_BADGE_NAMES).toEqual([...AVATAR_BADGES]);
    expect(AVATAR_HAIR_TONE_NAMES.map((t) => `tone-${t}`)).toEqual([...AVATAR_EXTRAS.tone]);
    expect(AVATAR_BELT_NAMES.map((b) => `belt-${b}`)).toEqual([...AVATAR_EXTRAS.belt]);
    expect(AVATAR_BEARD_NAMES.map((b) => `beard-${b}`)).toEqual([...AVATAR_EXTRAS.beard]);
    expect(AVATAR_GLASSES_NAMES.map((g) => `glasses-${g}`)).toEqual([...AVATAR_EXTRAS.glasses]);
    expect(AVATAR_COLOURWAY_NAMES.filter((w) => w !== "home").map((w) => `kit-${w}`)).toEqual([
      ...AVATAR_EXTRAS.kit,
    ]);
    // Every role's outfit and every sport's kit has a drawing.
    for (const r of AVATAR_ROLES) expect(shapes(role(r, "soft3d")).length, r).toBeGreaterThan(10);
    for (const key of Object.keys(SPORTS))
      expect(AVATAR_KIT_NAMES).toContain(
        avatarCharacter({ role: avatarRoleFor("athlete"), sportKey: key }).outfit,
      );
  });

  it("draws every part in both styles from the same geometry", () => {
    for (const [name, c, o] of EVERY_PART) {
      const soft = shapes({ ...c, style: "soft3d" }, o);
      const bold = shapes({ ...c, style: "flat" }, o);
      expect(bold.length, name).toBeGreaterThan(8);
      // Flat is the same shapes without the soft-only shading: nothing exists in flat alone.
      const softGeometry = new Set(soft.map(geometry));
      for (const n of bold)
        expect(softGeometry.has(geometry(n)), `${name}: ${geometry(n)}`).toBe(true);
      // Soft 3D adds shading (highlights, shadows) and wears gradients; flat wears none.
      expect(soft.length, name).toBeGreaterThan(bold.length);
      expect(avatarMarkup(bold), name).not.toContain("url(#");
      expect(avatarMarkup(soft), name).toContain(`url(#${AVATAR_PAGE_PREFIX}-`);
    }
  });

  it("gives every part its own drawing", () => {
    const signature = (c: DrawnCharacter) => avatarMarkup(draw(c).body);
    for (const list of [
      AVATAR_HEAD_NAMES.map((head) => model(0, { head, hair: "bald" })),
      AVATAR_SKIN_NAMES.map((skin) => model(0, { skin })),
      AVATAR_HAIR_NAMES.map((hair) => model(0, { hair })),
      AVATAR_EXPRESSION_NAMES.map((expression) => model(0, { expression })),
      AVATAR_BACKGROUND_NAMES.map((background) => model(0, { background })),
      AVATAR_HAIR_TONE_NAMES.map((tone) => model(0, { tone })),
      [...AVATAR_ROLE_OUTFIT_NAMES, ...AVATAR_KIT_NAMES].map((outfit) => model(0, { outfit })),
      AVATAR_BELT_NAMES.map((belt) => model(0, { outfit: "martial-arts", belt })),
    ])
      expect(new Set(list.map(signature)).size).toBe(list.length);
    // Headwear covers the hair: its colour changes nothing that is drawn.
    for (const hair of AVATAR_HEADWEAR.filter((h) => h !== "swim-cap"))
      expect(signature(model(0, { hair, tone: "blonde" })).includes("#d9a441"), hair).toBe(false);
  });

  it("simplifies under 40 px instead of shrinking", () => {
    for (const style of AVATAR_STYLE_NAMES) {
      const c = model(1, { style, hair: "swim-cap", outfit: "guardian" });
      const full = avatarDrawing(c, { gradients: "page", detail: "full" });
      const small = avatarDrawing(c, { gradients: "page", detail: "small" });
      const auto = avatarDrawing(c, { gradients: "page", detail: "auto" });
      expect(flat(small.body).length).toBeLessThan(flat(full.body).length);
      // Cheeks, the forehead highlight, glints and brows are gone; the eyes are bigger.
      const text = avatarMarkup(small.body);
      expect(text).not.toContain("#f08a7a");
      expect(text).toContain('rx="12" ry="15"');
      expect(avatarMarkup(full.body)).toContain('rx="9" ry="12"');
      // `auto` carries both forms and lets the stylesheet choose by rendered width.
      const classes = flat(auto.body).map((n) => n.detail ?? (n.bust ? "bust" : ""));
      expect(classes).toContain("full");
      expect(classes).toContain("small");
      expect(classes).toContain("bust");
      expect(avatarMarkup(auto.body)).toContain('class="acx-av-small"');
    }
    expect(avatarSvg(model(0), { size: 32 })).toBe(
      avatarSvg(model(0), { size: 32, detail: "small" }),
    );
    expect(avatarSvg(model(0), { size: 40 })).toBe(
      avatarSvg(model(0), { size: 40, detail: "full" }),
    );
    expect(AVATAR_CSS).toContain("@container (max-width: 39.98px)");
  });

  it("defines every gradient once per page, and never clashes in a list", () => {
    const defined = new Set(avatarPageDefs().map((n) => String(n.attrs.id)));
    expect(defined.size).toBe(avatarPageDefs().length);
    for (const [name, c, o] of EVERY_PART) {
      const d = draw({ ...c, style: "soft3d" }, o);
      const refs = avatarMarkup([...d.body, ...d.frame]).match(/url\(#[^)]+\)/g) ?? [];
      for (const ref of refs) expect(defined.has(ref.slice(5, -1)), `${name} ${ref}`).toBe(true);
      // A page-mode avatar carries no id of its own.
      expect(avatarMarkup([...d.body, ...d.frame])).not.toContain(" id=");
    }
    // Standalone avatars carry their own, under their own prefix.
    const ids = (svg: string) => [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    const a = ids(avatarSvg(model(0), { id: "one" }));
    const b = ids(avatarSvg(model(0), { id: "two" }));
    expect(a.length).toBeGreaterThan(3);
    expect(a.filter((id) => b.includes(id))).toEqual([]);
    expect(new Set(a).size).toBe(a.length);
  });

  it("follows the academy's colour on the kit, with a trim that reads on it", () => {
    for (const colour of ["#c0392b", "#1f4fa3", "#f2c230", "#111111", "#ffffff", "#b8f34d"]) {
      const p = avatarKitPalette(colour);
      expect(p.kit.base).toBe(colour);
      const [a, b] = [hexLuminance(p.kit.base), hexLuminance(p.trim.base)];
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), colour).toBeGreaterThan(3);
      expect(
        avatarSvg(model(0, { outfit: "football", style: "flat" }), { kitColour: colour }),
      ).toContain(colour);
    }
    // Anything that is not a hex colour is the default, never injected into the drawing.
    for (const bad of [null, undefined, "", "red", "url(#x)", '"><script>', "#12", "#gggggg"])
      expect(avatarKitPalette(bad).kit.base).toBe("#3a7411");
    // Members' outfits never wear the academy colour.
    for (const outfit of AVATAR_ROLE_OUTFIT_NAMES)
      expect(
        avatarSvg(model(0, { outfit, style: "flat" }), { kitColour: "#c0392b" }),
        outfit,
      ).not.toContain("#c0392b");
  });

  it("keeps the face readable on every skin tone", () => {
    const contrast = (x: string, y: string) => {
      const [a, b] = [hexLuminance(x), hexLuminance(y)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    for (const [name, skin] of Object.entries(AVATAR_SKINS)) {
      expect(contrast(skin.base, "#1b140f"), `${name} eyes`).toBeGreaterThan(2.2);
      expect(contrast(skin.base, skin.mouth), `${name} mouth`).toBeGreaterThan(2);
    }
  });

  it("stays a drawing: no image, text, script, link or outside reference", () => {
    for (const [name, c, o] of EVERY_PART)
      for (const style of AVATAR_STYLE_NAMES) {
        const svg = avatarSvg({ ...c, style }, o);
        for (const never of [
          "<image",
          "<text",
          "<script",
          "href",
          "http",
          "<foreignObject",
          "data:",
        ])
          expect(
            svg.replace('xmlns="http://www.w3.org/2000/svg"', ""),
            `${name} ${never}`,
          ).not.toContain(never);
      }
  });

  it("matches the files in the brand package", () => {
    const want: [string, string][] = [
      [TOKENS_CSS, tokensCss()],
      [SHEET, contactSheet()],
      ...staticSet().map(([name, svg]): [string, string] => [
        join(SET_DIR, `${name}.svg`),
        `${svg}\n`,
      ]),
    ];
    const names = new Set(staticSet().map(([name]) => `${name}.svg`));
    if (UPDATE) {
      mkdirSync(SET_DIR, { recursive: true });
      mkdirSync(dirname(SHEET), { recursive: true });
      for (const old of readdirSync(SET_DIR))
        if (old.endsWith(".svg") && !names.has(old)) rmSync(join(SET_DIR, old));
      for (const [path, body] of want) writeFileSync(path, body);
    }
    for (const [path, body] of want) {
      expect(existsSync(path), path).toBe(true);
      expect(
        readFileSync(path, "utf8") === body,
        `${path} is stale: redraw with UPDATE_AVATAR_SET=1`,
      ).toBe(true);
    }
    expect(
      readdirSync(SET_DIR)
        .filter((f) => f.endsWith(".svg"))
        .sort(),
    ).toEqual([...names].sort());
  });
});
