/**
 * The static avatar set in `@academorix/brand` (`assets/avatars/*.svg`, `docs/generated/avatars.html`) is
 * drawn here from the same data the apps draw from, so the files can never drift from the
 * components. To redraw after a change:
 *
 *   UPDATE_AVATAR_SET=1 pnpm --filter @academorix/mobile exec vitest run lib/default-avatar-set
 *
 * It lives in this package because it already depends on both `@academorix/brand` and
 * `@academorix/domain` and runs node tests (see `app-icon.test.ts`).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PICTOGRAMS, UI_PICTOGRAMS } from "@academorix/brand/pictograms";
import { SPORT_PATTERNS } from "@academorix/brand/sport-patterns";
import {
  AVATAR_TINTS,
  DEFAULT_AVATAR_GEOMETRY,
  DEFAULT_AVATAR_PATTERN,
  ROLE_AVATAR_BOX,
  ROLE_AVATAR_RADIUS,
  SPORTS,
  defaultAvatar,
  defaultAvatarSlash,
  type AvatarRole,
  type AvatarShape,
  type AvatarTint,
  type DefaultAvatar,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

const BRAND = join(dirname(fileURLToPath(import.meta.url)), "../../../packages/academorix/brand");
const SET_DIR = join(BRAND, "assets/avatars");
const SHEET = join(BRAND, "docs/generated/avatars.html");
const UPDATE = process.env.UPDATE_AVATAR_SET === "1";

const SHAPES: Record<string, readonly Record<string, string>[]> = {
  ...PICTOGRAMS,
  ...UI_PICTOGRAMS,
};
const B = ROLE_AVATAR_BOX;

function attrs(shape: Record<string, string>): string {
  return Object.entries(shape)
    .filter(([k]) => k !== "tag")
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
}

/** One avatar as standalone SVG markup. `id` scopes the clip path; `tint` overrides the pick. */
function avatarSvg(
  a: DefaultAvatar,
  o: { id: string; shape?: AvatarShape; size?: number; tint?: AvatarTint; label?: string },
): string {
  const shape = o.shape ?? "squircle";
  const t = o.tint ?? a.tint;
  const g = DEFAULT_AVATAR_GEOMETRY[shape];
  const mask =
    shape === "circle"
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
  const mark = a.initials
    ? `<text x="${g.initials.x}" y="${g.initials.y}" fill="${t.ink.hex}" font-family="'Barlow Condensed','Arial Narrow',sans-serif" font-size="${g.initials.size}" font-weight="800" text-anchor="middle" dominant-baseline="central">${a.initials}</text>`
    : `<g transform="translate(${g.glyph.x} ${g.glyph.y}) scale(${g.glyph.scale})" fill="none" stroke="${t.ink.hex}" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter">${(
        SHAPES[a.pictogram] ?? []
      )
        .map((s) => `<${s.tag} ${attrs(s)}/>`)
        .join("")}</g>`;
  const size = o.size ? ` width="${o.size}" height="${o.size}"` : "";
  const name = o.label ? ` role="img" aria-label="${o.label}"` : ` aria-hidden="true"`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${B} ${B}"${size}${name}>`,
    `<clipPath id="${o.id}">${mask}</clipPath>`,
    `<g clip-path="url(#${o.id})">`,
    `<rect width="${B}" height="${B}" fill="${t.ground.hex}"/>`,
    `<g transform="scale(${DEFAULT_AVATAR_PATTERN.scale})" fill="none" stroke="${t.pattern.hex}" stroke-width="${DEFAULT_AVATAR_PATTERN.strokeWidth}" opacity="${DEFAULT_AVATAR_PATTERN.opacity}" stroke-linecap="square" stroke-linejoin="miter">${pattern}</g>`,
    mark,
    `<polygon points="${defaultAvatarSlash(shape, false)}" fill="${t.slash.hex}"/>`,
    `</g>`,
    `</svg>`,
  ].join("\n");
}

const ROLES: readonly AvatarRole[] = ["athlete", "guardian", "coach", "admin"];

/** The set: one neutral default, one per persona kind, one per sport in the registry. */
function avatarSet(): { name: string; title: string; avatar: DefaultAvatar; tint?: AvatarTint }[] {
  return [
    {
      name: "default",
      title: "Neutral default",
      avatar: defaultAvatar({ role: "athlete" }),
      tint: AVATAR_TINTS.find((t) => t.key === "mint"),
    },
    ...ROLES.map((role) => ({
      name: `role-${role}`,
      title: `Role: ${role}`,
      avatar: defaultAvatar({ role }),
    })),
    ...Object.values(SPORTS).map((s) => ({
      name: `sport-${s.key}`,
      title: `Sport: ${s.name}`,
      avatar: defaultAvatar({ role: "athlete", sportKey: s.key }),
    })),
  ];
}

const SIZES = [24, 32, 40, 64] as const;

function contactSheet(): string {
  const set = avatarSet();
  let n = 0;
  const cell = (a: DefaultAvatar, shape: AvatarShape, size: number, tint?: AvatarTint) =>
    `<span class="av ${shape}" style="width:${size}px;height:${size}px">${avatarSvg(a, {
      id: `c${n++}`,
      shape,
      size,
      tint,
    })}</span>`;
  const row = (title: string, a: DefaultAvatar, tint?: AvatarTint) =>
    `<tr><th scope="row">${title}</th>${(["squircle", "circle"] as const)
      .map((shape) => `<td>${SIZES.map((s) => cell(a, shape, s, tint)).join("")}</td>`)
      .join("")}</tr>`;
  const tintRow = (t: AvatarTint) =>
    `<tr><th scope="row">${t.key}<small>${t.ground.token} · ink ${t.ink.token}</small></th>${[
      defaultAvatar({ role: "athlete", sportKey: "football" }),
      defaultAvatar({ role: "guardian" }),
      defaultAvatar({ role: "coach", sportKey: "swimming" }),
      defaultAvatar({ role: "athlete", initials: "RH" }),
      defaultAvatar({ role: "guardian", initials: "م" }),
    ]
      .map((a) => `<td>${cell(a, "squircle", 40, t)}${cell(a, "circle", 40, t)}</td>`)
      .join("")}</tr>`;
  const panel = (theme: "light" | "dark") => `<section class="${theme}">
<h2>${theme === "light" ? "Light (Paper)" : "Dark (Night)"}</h2>
<table><thead><tr><th>Avatar</th><th>Rounded square · 24 32 40 64</th><th>Circle · 24 32 40 64</th></tr></thead>
<tbody>${set.map((s) => row(s.title, s.avatar, s.tint)).join("\n")}</tbody></table>
<h3>Tints (picked by a hash of the person's id) · pictogram and initials</h3>
<table><thead><tr><th>Tint</th><th>Athlete</th><th>Guardian</th><th>Coach</th><th>Initials</th><th>Initials (Arabic)</th></tr></thead>
<tbody>${AVATAR_TINTS.map(tintRow).join("\n")}</tbody></table>
</section>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Academorix default avatars</title>
<style>
body{margin:0;font:14px/1.4 Barlow,system-ui,sans-serif}
section{padding:24px 32px}
.light{background:#fafbf7;color:#151711;--border:#d3d5cf}
.dark{background:#090b08;color:#f5f5f4;--border:#373835}
h1{margin:0;padding:24px 32px 0;font-size:22px}
p{margin:4px 32px 0;max-width:72ch}
h2{margin:0 0 12px;font-size:18px}
h3{margin:28px 0 12px;font-size:14px}
table{border-collapse:collapse}
th,td{padding:6px 20px 6px 0;text-align:start;vertical-align:middle;font-weight:500}
thead th{font-size:12px;opacity:.7}
th small{display:block;font-weight:400;opacity:.7}
.av{display:inline-block;margin-inline-end:12px;vertical-align:middle;box-shadow:0 0 0 1px var(--border)}
.av svg{display:block}
.squircle{border-radius:27.3%}
.circle{border-radius:50%}
</style>
</head>
<body>
<h1>Academorix default avatars</h1>
<p>Generated from <code>@academorix/domain</code> (<code>default-avatars.ts</code>) by <code>apps/mobile/lib/default-avatar-set.test.ts</code>. Do not edit by hand. Every avatar at 24, 32, 40 and 64 px, as a rounded square and as a circle, on Paper and on Night. The hairline is the app's <code>border</code> token.</p>
${panel("light")}
${panel("dark")}
</body>
</html>
`;
}

function files(): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of avatarSet())
    out.set(
      join(SET_DIR, `${s.name}.svg`),
      `${avatarSvg(s.avatar, { id: "mask", tint: s.tint, label: `Default avatar: ${s.title}` })}\n`,
    );
  out.set(SHEET, contactSheet());
  return out;
}

describe("default avatar set in @academorix/brand", () => {
  it("has a neutral default, every persona kind and every sport in the registry", () => {
    const names = avatarSet().map((s) => s.name);
    expect(names).toContain("default");
    for (const role of ROLES) expect(names).toContain(`role-${role}`);
    for (const key of Object.keys(SPORTS)) expect(names).toContain(`sport-${key}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it("draws only brand pictograms and sport patterns that exist", () => {
    for (const s of avatarSet()) {
      expect(SHAPES[s.avatar.pictogram], s.name).toBeDefined();
      expect(SPORT_PATTERNS[s.avatar.pattern], s.name).toBeDefined();
    }
  });

  it("uses only palette colours: no gradient, filter or image", () => {
    const palette = new Set(
      AVATAR_TINTS.flatMap((t) => [t.ground.hex, t.ink.hex, t.pattern.hex, t.slash.hex]),
    );
    for (const [path, svg] of files()) {
      if (!path.endsWith(".svg")) continue;
      for (const hex of svg.match(/#[0-9A-Fa-f]{6}\b/g) ?? []) expect(palette, path).toContain(hex);
      expect(svg, path).not.toMatch(/gradient|filter|<image|href=/i);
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
    expect(onDisk.sort()).toEqual([...want.keys()].filter((p) => p !== SHEET).sort());
  });
});
