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
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AVATAR_BOX,
  AVATAR_CHARACTER_ROLES,
  AVATAR_FACES,
  AVATAR_FACE_NAMES,
  AVATAR_HAIR_NAMES,
  AVATAR_HEAD_NAMES,
  AVATAR_KITS,
  AVATAR_RADIUS,
  AVATAR_TOKENS,
  AVATAR_TOKEN_NAMES,
  avatarCharacterMarkup,
  avatarCharacterShapes,
  avatarCharacterSvg,
  avatarColour,
  type AvatarCharacter as DrawnCharacter,
  type AvatarFace,
  type AvatarGround,
  type AvatarToken,
} from "@academorix/brand/avatars";
import { SPORT_PATTERNS } from "@academorix/brand/sport-patterns";
import {
  AVATAR_FACE_IDS,
  AVATAR_KIT_BY_LAYOUT,
  AVATAR_ROLES,
  AVATAR_TINTS,
  DEFAULT_AVATAR_GEOMETRY,
  DEFAULT_AVATAR_PATTERN,
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_RADIUS,
  ROLE_AVATAR_TINT,
  SPORTS,
  avatarChoices,
  defaultAvatar,
  defaultAvatarSlash,
  type AvatarShape,
  type AvatarTint,
  type DefaultAvatar,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

const BRAND = join(dirname(fileURLToPath(import.meta.url)), "../../../packages/academorix/brand");
const SET_DIR = join(BRAND, "assets/avatars");
const SHEET = join(BRAND, "docs/generated/avatars.html");
const TOKENS_CSS = join(BRAND, "avatars.css");
const UPDATE = process.env.UPDATE_AVATAR_SET === "1";
const B = ROLE_AVATAR_BOX;

/** WCAG 2 relative luminance and contrast ratio of two sRGB hex colours. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: AvatarToken, b: AvatarToken): number {
  const [la, lb] = [luminance(avatarColour(a)), luminance(avatarColour(b))];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const GROUNDS = AVATAR_TINTS.map((t) => t.key) satisfies readonly AvatarGround[];
const HEADWEAR = new Set(["cap", "hijab"]);

/** The set: every role in every face, then one athlete per kit. */
function characterSet(): {
  name: string;
  title: string;
  c: DrawnCharacter;
  ground: AvatarGround;
}[] {
  return [
    ...AVATAR_ROLES.flatMap((role) =>
      avatarChoices(role).map((choice) => {
        const a = defaultAvatar({ role, choice: choice.face });
        return {
          name: choice.id,
          title: `${role}, face ${choice.face.slice(1)}`,
          c: a.character,
          ground: a.tint.key,
        };
      }),
    ),
    ...AVATAR_KITS.filter((kit) => kit !== "plain").map((kit) => ({
      name: `kit-${kit}`,
      title: `athlete in the ${kit} kit`,
      c: { ...defaultAvatar({ role: "athlete" }).character, kit },
      ground: ROLE_AVATAR_TINT.athlete,
    })),
  ];
}

function tokensCss(): string {
  return `/*
 * Academorix avatar tokens (docs/standards/ui.md, "Avatars"). Generated from avatars.ts by
 * apps/mobile/lib/default-avatar-set.test.ts; do not edit by hand. Import after tokens.css.
 * One set for light and dark: an avatar is a brand mark and looks the same in both. An
 * academy's accent never replaces these.
 */
:root {
${AVATAR_TOKEN_NAMES.map((t) => `  --avatar-${t}: ${AVATAR_TOKENS[t].css};`).join("\n")}
}
`;
}

/** The lettered tile for a row that is not one person (a household). Not a character. */
function initialsSvg(a: DefaultAvatar, o: { id: string; shape: AvatarShape; size: number }) {
  const t: AvatarTint = a.tint;
  const g = DEFAULT_AVATAR_GEOMETRY[o.shape];
  const mask =
    o.shape === "circle"
      ? `<circle cx="${B / 2}" cy="${B / 2}" r="${B / 2}"/>`
      : `<rect width="${B}" height="${B}" rx="${ROLE_AVATAR_RADIUS}"/>`;
  const pattern = SPORT_PATTERNS[a.pattern]
    .map(
      (l) =>
        `<path d="${l.d}"${l.dash ? ` stroke-dasharray="${l.dash}"` : ""}${
          l.opacity ? ` opacity="${l.opacity}"` : ""
        }/>`,
    )
    .join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${B} ${B}" width="${o.size}" height="${o.size}" aria-hidden="true">`,
    `<clipPath id="${o.id}">${mask}</clipPath>`,
    `<g clip-path="url(#${o.id})">`,
    `<rect width="${B}" height="${B}" fill="${t.ground.hex}"/>`,
    `<g transform="scale(${DEFAULT_AVATAR_PATTERN.scale})" fill="none" stroke="${t.pattern.hex}" stroke-width="${DEFAULT_AVATAR_PATTERN.strokeWidth}" opacity="${DEFAULT_AVATAR_PATTERN.opacity}" stroke-linecap="square" stroke-linejoin="miter">${pattern}</g>`,
    `<text x="${g.initials.x}" y="${g.initials.y}" fill="${t.ink.hex}" font-family="'Barlow Condensed','Arial Narrow',sans-serif" font-size="${g.initials.size}" font-weight="800" text-anchor="middle" dominant-baseline="central">${a.initials}</text>`,
    `<polygon points="${defaultAvatarSlash(o.shape, false)}" fill="${t.slash.hex}"/>`,
    `</g>`,
    `</svg>`,
  ].join("");
}

const SIZES = [128, 64, 32] as const;

function contactSheet(): string {
  const set = characterSet();
  // Each character is defined once and reused at every size and on both surfaces.
  const symbols = set
    .map(
      (s) =>
        `<symbol id="${s.name}" viewBox="0 0 ${B} ${B}">${avatarCharacterMarkup(s.c, s.ground)}</symbol>`,
    )
    .join("\n");
  const placed = (name: string, size: number, mask: "circle" | "squircle") =>
    `<svg class="av ${mask}" width="${size}" height="${size}" aria-hidden="true"><use href="#${name}"/></svg>`;
  const cell = (name: string, caption: string) =>
    `<figure>${SIZES.map((s) => placed(name, s, "circle")).join("")}${placed(name, 32, "squircle")}<figcaption>${caption}</figcaption></figure>`;
  let n = 0;
  const groundRow = AVATAR_TINTS.map(
    (t) =>
      `<figure>${avatarCharacterSvg(
        { role: "coach", face: "f01" },
        { ground: t.key, mask: "circle", size: 64, id: `g${n++}` },
      ).replace(
        "<svg ",
        '<svg class="av circle" ',
      )}<figcaption>${t.key}<br><code>--avatar-ground-${t.key}</code></figcaption></figure>`,
  ).join("");
  const initialsRow = (
    [
      defaultAvatar({ role: "guardian", initials: "RH", seed: "hh_000001" }),
      defaultAvatar({ role: "guardian", initials: "م", seed: "hh_000002" }),
      defaultAvatar({ role: "guardian", initials: "AK", seed: "hh_000004" }),
    ] as const
  )
    .map(
      (a) =>
        `<figure>${(["squircle", "circle"] as const)
          .map((shape) => initialsSvg(a, { id: `i${n++}`, shape, size: 64 }))
          .join("")}<figcaption>${a.tint.key}</figcaption></figure>`,
    )
    .join("");
  const swatches = AVATAR_TOKEN_NAMES.map(
    (t) =>
      `<li><i style="background:${AVATAR_TOKENS[t].value}"></i><code>--avatar-${t}</code> ${AVATAR_TOKENS[t].css}</li>`,
  ).join("");
  const section = (theme: "light" | "dark") => `<section class="${theme}">
<h2>${theme === "light" ? "Light (Paper)" : "Dark (Night)"}</h2>
<p class="legend">Each face: circle at 128, 64 and 32 px, then the rounded square at 32 px. The hairline is the app's <code>border</code> token. The colours are the same on both surfaces.</p>
${AVATAR_ROLES.map(
  (role) =>
    `<h3>${role}</h3>\n<div class="grid">${avatarChoices(role)
      .map((c) => cell(c.id, c.id))
      .join("")}</div>`,
).join("\n")}
<h3>athlete kits (from the sport's card layout)</h3>
<div class="grid">${AVATAR_KITS.filter((k) => k !== "plain")
    .map((k) => cell(`kit-${k}`, `kit: ${k}`))
    .join("")}</div>
<h3>grounds (picked by a hash of the person's id)</h3>
<div class="grid small">${groundRow}</div>
<h3>initials tile (a household, not a person)</h3>
<div class="grid small">${initialsRow}</div>
</section>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Academorix character avatars</title>
<style>
body{margin:0;font:14px/1.4 Barlow,system-ui,sans-serif}
section{padding:24px 32px}
.light{background:#fafbf7;color:#151711;--border:#d3d5cf}
.dark{background:#090b08;color:#f5f5f4;--border:#373835}
h1{margin:0;padding:24px 32px 0;font-size:22px}
p{margin:4px 32px 0;max-width:80ch}
section p{margin:0 0 12px;opacity:.7}
h2{margin:0 0 12px;font-size:18px}
h3{margin:28px 0 12px;font-size:14px;text-transform:capitalize}
.tokens{list-style:none;margin:12px 32px 0;padding:0;display:flex;flex-wrap:wrap;gap:8px 24px;font-size:12px}
.tokens i{display:inline-block;width:14px;height:14px;margin-inline-end:6px;vertical-align:-2px;box-shadow:0 0 0 1px #d3d5cf}
.grid{display:flex;flex-wrap:wrap;gap:20px 28px}
figure{margin:0}
figcaption{margin-top:6px;font-size:12px;opacity:.8}
.av{display:inline-block;margin-inline-end:10px;vertical-align:bottom;box-shadow:0 0 0 1px var(--border)}
.small svg{margin-inline-end:10px;vertical-align:bottom}
.squircle{border-radius:27.3%}
.circle{border-radius:50%}
.defs{position:absolute;width:0;height:0}
</style>
</head>
<body>
<svg class="defs" aria-hidden="true">
${symbols}
</svg>
<h1>Academorix character avatars</h1>
<p>Generated from <code>@academorix/brand/avatars</code> (the drawing) and <code>@academorix/domain</code> (<code>default-avatars.ts</code>: who wears what) by <code>apps/mobile/lib/default-avatar-set.test.ts</code>. Do not edit by hand. ${AVATAR_ROLES.length} roles, ${AVATAR_FACE_IDS.length} faces each: ${AVATAR_HEAD_NAMES.length} head shapes, ${AVATAR_HAIR_NAMES.length} kinds of hair and headwear, 5 flat skin tones. Rule: <code>docs/standards/ui.md</code>, "Avatars".</p>
<ul class="tokens">${swatches}</ul>
${section("light")}
${section("dark")}
</body>
</html>
`;
}

function files(): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of characterSet())
    out.set(
      join(SET_DIR, `${s.name}.svg`),
      `${avatarCharacterSvg(s.c, { ground: s.ground, label: `Avatar: ${s.title}` })}\n`,
    );
  out.set(SHEET, contactSheet());
  out.set(TOKENS_CSS, tokensCss());
  return out;
}

describe("character avatar set in @academorix/brand", () => {
  it("draws exactly the roles, faces, kits and grounds the domain hands out", () => {
    expect(AVATAR_FACE_NAMES).toEqual([...AVATAR_FACE_IDS]);
    expect([...AVATAR_CHARACTER_ROLES].sort()).toEqual([...AVATAR_ROLES].sort());
    expect([...AVATAR_KITS].sort()).toEqual(
      [...new Set(["plain", ...Object.values(AVATAR_KIT_BY_LAYOUT)])].sort(),
    );
    for (const g of GROUNDS) expect(AVATAR_TOKENS[`ground-${g}`], g).toBeDefined();
    expect(AVATAR_BOX).toBe(ROLE_AVATAR_BOX);
    expect(AVATAR_RADIUS).toBe(ROLE_AVATAR_RADIUS);
  });

  it("gives every role at least eight faces, and no two characters the same drawing", () => {
    const drawings = new Set<string>();
    for (const role of AVATAR_ROLES) {
      const choices = avatarChoices(role);
      expect(choices.length, role).toBeGreaterThanOrEqual(8);
      for (const c of choices) drawings.add(JSON.stringify(avatarCharacterShapes(c)));
    }
    expect(drawings.size).toBe(AVATAR_ROLES.length * AVATAR_FACE_IDS.length);
    // Every sport dresses its athlete in a kit that is drawn.
    for (const s of Object.values(SPORTS))
      expect(AVATAR_KITS).toContain(
        defaultAvatar({ role: "athlete", sportKey: s.key }).character.kit,
      );
  });

  it("builds faces from parts: enough of each, every part used, headwear for everyone", () => {
    expect(AVATAR_HEAD_NAMES.length).toBeGreaterThanOrEqual(3);
    expect(AVATAR_HAIR_NAMES.length).toBeGreaterThanOrEqual(8);
    for (const must of ["cap", "hijab", "short", "long", "bun", "bald", "curly"])
      expect(AVATAR_HAIR_NAMES).toContain(must);
    const faces: AvatarFace[] = Object.values(AVATAR_FACES);
    expect(new Set(faces.map((f) => f.head))).toEqual(new Set(AVATAR_HEAD_NAMES));
    expect(new Set(faces.map((f) => f.hair))).toEqual(new Set(AVATAR_HAIR_NAMES));
    expect(new Set(faces.map((f) => f.skin))).toEqual(new Set([1, 2, 3, 4, 5]));
    // No skin tone is tied to one kind of hair or headwear: each appears with at least two.
    for (const skin of [1, 2, 3, 4, 5])
      expect(
        new Set(faces.filter((f) => f.skin === skin).map((f) => f.hair)).size,
        `skin ${skin}`,
      ).toBeGreaterThanOrEqual(2);
    expect(new Set(faces.map((f) => JSON.stringify(f))).size).toBe(faces.length);
  });

  it("keeps every tone readable: skin, hair and clothes against each ground and each other", () => {
    for (const g of GROUNDS) {
      const ground = `ground-${g}` as const;
      for (const skin of [1, 2, 3, 4, 5] as const)
        expect(contrast(`skin-${skin}`, ground), `skin ${skin} on ${g}`).toBeGreaterThanOrEqual(
          1.5,
        );
      for (const hair of [1, 2, 3] as const)
        expect(contrast(`hair-${hair}`, ground), `hair ${hair} on ${g}`).toBeGreaterThanOrEqual(
          1.5,
        );
      expect(contrast("garment", ground), g).toBeGreaterThanOrEqual(4.5);
    }
    for (const [id, f] of Object.entries(AVATAR_FACES) as [string, AvatarFace][]) {
      // What sits on the head: headwear is garment-coloured, a bald head has only the garment.
      const top: AvatarToken =
        HEADWEAR.has(f.hair) || f.hair === "bald" ? "garment" : `hair-${f.hairTone}`;
      expect(contrast(top, `skin-${f.skin}`), id).toBeGreaterThanOrEqual(1.5);
      expect(contrast("garment", `skin-${f.skin}`), id).toBeGreaterThanOrEqual(1.5);
      expect(contrast("feature", `skin-${f.skin}`), id).toBeGreaterThanOrEqual(2);
    }
    expect(contrast("accent", "garment")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("light", "garment")).toBeGreaterThanOrEqual(4.5);
  });

  it("stays abstract: filled forms only, two dots for eyes, one cord at most", () => {
    for (const s of characterSet()) {
      const shapes = avatarCharacterShapes(s.c);
      expect(
        shapes.filter((x) => x.token === "feature"),
        s.name,
      ).toHaveLength(2);
      expect(shapes.filter((x) => x.cord !== undefined).length, s.name).toBeLessThanOrEqual(1);
      // Heavy and simple: a handful of forms, readable at 32 px.
      expect(shapes.length, s.name).toBeLessThanOrEqual(18);
    }
  });

  it("uses only the avatar tokens: no gradient, filter, image or text", () => {
    const palette = new Set(AVATAR_TOKEN_NAMES.map((t) => AVATAR_TOKENS[t].value));
    for (const [path, svg] of files()) {
      if (!path.endsWith(".svg")) continue;
      for (const hex of svg.match(/#[0-9A-Fa-f]{6}\b/g) ?? []) expect(palette, path).toContain(hex);
      expect(svg, path).not.toMatch(/gradient|filter|<image|<text|href=/i);
    }
  });

  it("matches the files in the brand package", () => {
    const want = files();
    if (UPDATE) {
      mkdirSync(SET_DIR, { recursive: true });
      mkdirSync(dirname(SHEET), { recursive: true });
      for (const [path, body] of want) writeFileSync(path, body);
    }
    for (const [path, body] of want) {
      expect(existsSync(path), path).toBe(true);
      expect(readFileSync(path, "utf8"), path).toBe(body);
    }
    const onDisk = readdirSync(SET_DIR).map((f) => join(SET_DIR, f));
    expect(onDisk.sort()).toEqual([...want.keys()].filter((p) => p.startsWith(SET_DIR)).sort());
  });
});
