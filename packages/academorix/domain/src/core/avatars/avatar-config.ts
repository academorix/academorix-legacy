/**
 * The character avatar a person builds for themself (`apps/academorix/docs/src/internal/standards/ui.md`, "Avatars").
 *
 * What is stored is a small object of preset ids, never free text, never an upload:
 *
 *   { style, head, skin, hair, expression, background, extras[] }
 *
 * Every value comes from the allow-lists below; `parseAvatarConfig` refuses anything else, and
 * it is the only way a value reaches a database. A field left out (or null) means "my default":
 * the part picked from the person's stable id (`default-avatars.ts`). The drawing lives in
 * `@academorix/brand/avatars` under the same ids (tested).
 *
 * Who may set what (`AVATAR_EDITABLE`):
 *  - an **athlete** (or a guardian for them): everything, plus the kit colourway, a generic
 *    training or fitness top, the gi's belt, the background, and switching the seasonal theme
 *    or the earned badge off. Never facial hair or glasses: those are adult parts.
 *  - a **member** (guardian, coach, staff, owner): the style, the face, the skin, the hair,
 *    facial hair and glasses, and switching the seasonal theme off. The outfit follows their
 *    role and the background follows their id; neither can be changed.
 *
 * Lists are ordered and append-only: a default indexes into them, so never reorder or remove.
 *
 * An athlete may also pick a ready-made **character** (`AVATAR_CHARACTERS`, owner 15 Nov 2026,
 * `.claude/worktrees/ATHLETE-CHARACTERS-DAY1.md`): one drawn child in the plain product kit, no
 * photo involved. It is one more optional id on the same object, set only for an athlete. It is
 * not a builder part (`FIELDS`, `avatarOptions().fields`): when it is set the renderers draw the
 * character and ignore the builder parts. A config without it is read exactly as before.
 */

/**
 * The ready-made characters an athlete can pick: the 32 `char-lib-<id>` rows of the design lane's
 * cast (`imagery/cast-v2/CAST.tsv`). Append-only: never rename, reorder or reuse an id (a stored
 * choice names it and the drawn files are keyed by it).
 */
export const AVATAR_CHARACTERS = [
  "omar",
  "salma",
  "yusuf",
  "mariam",
  "kofi",
  "sara",
  "adam",
  "reem",
  "arjun",
  "mei",
  "khalid",
  "dana",
  "faris",
  "jude",
  "tariq",
  "amal",
  "samir",
  "nadia",
  "leo",
  "zara",
  "hamza",
  "yara",
  "ilyas",
  "farah",
  "musa",
  "noura",
  "lina",
  "zayd",
  "maya",
  "hana",
  "idris",
  "layla",
] as const;
export type AvatarCharacterId = (typeof AVATAR_CHARACTERS)[number];

export const AVATAR_STYLES = ["soft3d", "flat"] as const;
export type AvatarCharacterStyle = (typeof AVATAR_STYLES)[number];

export const AVATAR_HEADS = ["round", "oval", "square", "taper"] as const;
export type AvatarHead = (typeof AVATAR_HEADS)[number];

export const AVATAR_SKINS = ["s1", "s2", "s3", "s4", "s5", "s6"] as const;
export type AvatarSkin = (typeof AVATAR_SKINS)[number];

/** Hair and headwear. No option implies a gender; every one is offered to everyone. */
export const AVATAR_HAIRS = [
  "short",
  "crop",
  "fade",
  "curly",
  "afro",
  "side-part",
  "long-straight",
  "long-wavy",
  "bob",
  "bun",
  "ponytail",
  "braids",
  "bald",
  "cap",
  "hijab",
  "hijab-light",
  "headband",
  "swim-cap",
] as const;
export type AvatarHair = (typeof AVATAR_HAIRS)[number];

/**
 * The hair a person may be *given* by default. A head covering, a shaved head and sports
 * headwear are personal: they are only ever chosen, never assigned from a hash.
 */
export const AVATAR_DEFAULT_HAIRS: readonly AvatarHair[] = [
  "short",
  "crop",
  "fade",
  "curly",
  "afro",
  "side-part",
  "long-straight",
  "long-wavy",
  "bob",
  "bun",
  "ponytail",
  "braids",
];

export const AVATAR_EXPRESSIONS = ["smile", "grin", "calm", "wink"] as const;
export type AvatarExpression = (typeof AVATAR_EXPRESSIONS)[number];

export const AVATAR_BACKGROUNDS = ["volt", "mint", "sky", "sand", "coral", "lilac"] as const;
export type AvatarBackground = (typeof AVATAR_BACKGROUNDS)[number];

/** What a member wears: their role's outfit. Never chosen. */
export const AVATAR_ROLE_OUTFITS = ["coach", "guardian", "admin", "medical", "owner"] as const;
export type AvatarRoleOutfit = (typeof AVATAR_ROLE_OUTFITS)[number];

/**
 * What an athlete wears: one kit per sport family (`sport(key).card.avatarKit`), the generic
 * `training` top for a sport without one, and `fitness` as a generic option.
 */
export const AVATAR_KITS = [
  "football",
  "swimming",
  "tennis",
  "basketball",
  "martial-arts",
  "volleyball",
  "handball",
  "padel",
  "athletics",
  "gymnastics",
  "training",
  "fitness",
] as const;
export type AvatarKit = (typeof AVATAR_KITS)[number];

/**
 * Extras: optional parts, at most one per group. An id is `<group>-<value>`.
 *  - `tone`: the hair colour.
 *  - `beard`, `glasses`: adult roles only.
 *  - `kit`: the kit's colourway (the home kit needs no extra; `club` is the academy's colours).
 *  - `wear`: a generic top instead of the sport's kit.
 *  - `belt`: the gi's belt colour.
 *  - `season`, `badge`: switch the seasonal theme or the earned badge off for this person.
 */
export const AVATAR_EXTRAS = {
  tone: ["tone-black", "tone-espresso", "tone-brown", "tone-auburn", "tone-blonde", "tone-grey"],
  beard: ["beard-full", "beard-stubble", "beard-moustache"],
  glasses: ["glasses-round", "glasses-square"],
  kit: ["kit-away", "kit-third", "kit-club"],
  wear: ["wear-training", "wear-fitness"],
  belt: [
    "belt-white",
    "belt-yellow",
    "belt-orange",
    "belt-green",
    "belt-blue",
    "belt-brown",
    "belt-black",
  ],
  season: ["season-off"],
  badge: ["badge-off"],
} as const;

export type AvatarExtraGroup = keyof typeof AVATAR_EXTRAS;
export type AvatarExtra = (typeof AVATAR_EXTRAS)[AvatarExtraGroup][number];

export const AVATAR_EXTRA_GROUPS = Object.keys(AVATAR_EXTRAS) as AvatarExtraGroup[];

const EXTRA_GROUP_OF = new Map<string, AvatarExtraGroup>(
  AVATAR_EXTRA_GROUPS.flatMap((g) => AVATAR_EXTRAS[g].map((id) => [id, g] as const)),
);

/** The group of an extra id; null for anything off the allow-list. */
export function avatarExtraGroup(id: string): AvatarExtraGroup | null {
  return EXTRA_GROUP_OF.get(id) ?? null;
}

const FIELDS = {
  style: AVATAR_STYLES,
  head: AVATAR_HEADS,
  skin: AVATAR_SKINS,
  hair: AVATAR_HAIRS,
  expression: AVATAR_EXPRESSIONS,
  background: AVATAR_BACKGROUNDS,
} as const;

export type AvatarField = keyof typeof FIELDS;
export const AVATAR_FIELDS = Object.keys(FIELDS) as AvatarField[];

/** What a person chose. A field left out is their default. `extras` holds one id per group. */
export interface AvatarConfig {
  style?: AvatarCharacterStyle;
  head?: AvatarHead;
  skin?: AvatarSkin;
  hair?: AvatarHair;
  expression?: AvatarExpression;
  background?: AvatarBackground;
  extras?: readonly AvatarExtra[];
  /** A ready-made character (athletes only); when set it is what is drawn. */
  character?: AvatarCharacterId;
}

/** The same object as it is stored and sent: every key present, null where there is no choice. */
export interface AvatarConfigWire {
  style: string | null;
  head: string | null;
  skin: string | null;
  hair: string | null;
  expression: string | null;
  background: string | null;
  extras: string[];
  /** Present only when a character was picked (athletes); old rows and members never carry it. */
  character?: string;
}

/** Whose avatar it is. Athletes are children: the two audiences get different parts. */
export type AvatarAudience = "member" | "athlete";

export const AVATAR_EDITABLE: Readonly<
  Record<AvatarAudience, { fields: readonly AvatarField[]; extras: readonly AvatarExtraGroup[] }>
> = {
  member: {
    fields: ["style", "head", "skin", "hair", "expression"],
    extras: ["tone", "beard", "glasses", "season"],
  },
  athlete: {
    fields: ["style", "head", "skin", "hair", "expression", "background"],
    extras: ["tone", "kit", "wear", "belt", "season", "badge"],
  },
};

/** Who may pick a ready-made character: athletes (their guardians and themselves), never members. */
export const AVATAR_CHARACTER_AUDIENCES: readonly AvatarAudience[] = ["athlete"];

export type AvatarParse = { ok: true; config: AvatarConfig | null } | { ok: false; reason: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
/** Own properties only: nothing inherited from a prototype is ever read as a choice. */
const own = (v: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(v, key) ? v[key] : undefined;

/**
 * Checks a value a client sent against the allow-lists for `audience`. Strict: an unknown key,
 * an unknown id, a part this audience may not set, two extras of one group or anything that is
 * not a string is refused with a reason that names no value. `null` (or an object with nothing
 * chosen) is "back to my default" and parses to `config: null`.
 */
export function parseAvatarConfig(value: unknown, audience: AvatarAudience): AvatarParse {
  if (value === null || value === undefined) return { ok: true, config: null };
  if (!isRecord(value)) return { ok: false, reason: "The avatar must be an object of choices" };
  const allowed = AVATAR_EDITABLE[audience];
  const config: { -readonly [K in keyof AvatarConfig]: AvatarConfig[K] } = {};
  for (const [key, raw] of Object.entries(value)) {
    if (key === "extras") continue;
    if (key === "character") {
      const character = own(value, "character");
      if (character === null || character === undefined) continue;
      if (
        typeof character !== "string" ||
        !(AVATAR_CHARACTERS as readonly string[]).includes(character)
      )
        return { ok: false, reason: "That character is not one of the choices" };
      if (!AVATAR_CHARACTER_AUDIENCES.includes(audience))
        return { ok: false, reason: "The character cannot be changed for this avatar" };
      config.character = character as AvatarCharacterId;
      continue;
    }
    if (!(key in FIELDS)) return { ok: false, reason: "The avatar has a part that does not exist" };
    if (raw === null || raw === undefined) continue;
    const field = key as AvatarField;
    if (typeof raw !== "string" || !(FIELDS[field] as readonly string[]).includes(raw))
      return { ok: false, reason: `That ${field} is not one of the choices` };
    if (!allowed.fields.includes(field))
      return { ok: false, reason: `The ${field} cannot be changed for this avatar` };
    (config as Record<string, string>)[field] = raw;
  }
  const extras = own(value, "extras");
  if (extras !== null && extras !== undefined) {
    if (!Array.isArray(extras) || extras.length > AVATAR_EXTRA_GROUPS.length)
      return { ok: false, reason: "The avatar's extras must be a short list of choices" };
    const byGroup = new Map<AvatarExtraGroup, AvatarExtra>();
    for (const id of extras) {
      const group = typeof id === "string" ? avatarExtraGroup(id) : null;
      if (!group) return { ok: false, reason: "That extra is not one of the choices" };
      if (!allowed.extras.includes(group))
        return { ok: false, reason: `A ${group} cannot be added to this avatar` };
      if (byGroup.has(group)) return { ok: false, reason: `Choose one ${group} only` };
      byGroup.set(group, id as AvatarExtra);
    }
    // Stored in group order, so the same choices are always the same object.
    const ordered = AVATAR_EXTRA_GROUPS.flatMap((g) => byGroup.get(g) ?? []);
    if (ordered.length) config.extras = ordered;
  }
  return { ok: true, config: Object.keys(config).length ? config : null };
}

/**
 * Reads a stored or received value without ever throwing: whatever is on the allow-lists is
 * kept, the rest is dropped. For drawing (a row written before a list changed must still
 * draw) and never for writing.
 */
export function readAvatarConfig(value: unknown): AvatarConfig | null {
  if (!isRecord(value)) return null;
  const config: Record<string, unknown> = {};
  for (const field of AVATAR_FIELDS) {
    const raw = own(value, field);
    if (typeof raw === "string" && (FIELDS[field] as readonly string[]).includes(raw))
      config[field] = raw;
  }
  const character = own(value, "character");
  if (typeof character === "string" && (AVATAR_CHARACTERS as readonly string[]).includes(character))
    config.character = character;
  const list = own(value, "extras");
  if (Array.isArray(list)) {
    const seen = new Set<AvatarExtraGroup>();
    const extras = list.filter((id): id is AvatarExtra => {
      const group = typeof id === "string" ? avatarExtraGroup(id) : null;
      if (!group || seen.has(group)) return false;
      seen.add(group);
      return true;
    });
    if (extras.length) config.extras = extras;
  }
  return Object.keys(config).length ? (config as AvatarConfig) : null;
}

/** A config as it is stored and sent: every key present. Null stays null. */
export function avatarConfigWire(config: AvatarConfig | null): AvatarConfigWire | null {
  if (!config) return null;
  return {
    style: config.style ?? null,
    head: config.head ?? null,
    skin: config.skin ?? null,
    hair: config.hair ?? null,
    expression: config.expression ?? null,
    background: config.background ?? null,
    extras: [...(config.extras ?? [])],
    ...(config.character ? { character: config.character } : {}),
  };
}

/** The chosen extra of a group, without its prefix (`tone-brown` → `brown`); null if none. */
export function avatarExtra(config: AvatarConfig | null, group: AvatarExtraGroup): string | null {
  const id = config?.extras?.find((e) => avatarExtraGroup(e) === group);
  return id ? id.slice(group.length + 1) : null;
}

/** `config` with the extra of `group` replaced by `id` (null removes it). */
export function withAvatarExtra(
  config: AvatarConfig | null,
  group: AvatarExtraGroup,
  id: AvatarExtra | null,
): AvatarConfig {
  const rest = (config?.extras ?? []).filter((e) => avatarExtraGroup(e) !== group);
  const all = id ? [...rest, id] : rest;
  const extras = AVATAR_EXTRA_GROUPS.flatMap(
    (g) => all.find((e) => avatarExtraGroup(e) === g) ?? [],
  );
  const { extras: _old, ...fields } = config ?? {};
  return extras.length ? { ...fields, extras } : fields;
}

// ── The first set (16 fixed faces, `avatarChoice`) ───────────────────────────────────────────

/**
 * The faces of the first avatar set, as the parts they were made of. A profile that still holds
 * one of these ids (`user.avatarChoice`, before the builder) keeps its look: the id is read as
 * this config. Nothing writes these ids any more.
 */
const LEGACY_FACES: Readonly<Record<string, AvatarConfig>> = {
  f01: { head: "round", hair: "short", skin: "s3", extras: ["tone-black"] },
  f02: { head: "oval", hair: "long-straight", skin: "s2", extras: ["tone-brown"] },
  f03: { head: "square", hair: "crop", skin: "s5", extras: ["tone-black"] },
  f04: { head: "taper", hair: "hijab", skin: "s4" },
  f05: { head: "round", hair: "curly", skin: "s6", extras: ["tone-black"] },
  f06: { head: "oval", hair: "bun", skin: "s4", extras: ["tone-black"] },
  f07: { head: "square", hair: "bald", skin: "s3" },
  f08: { head: "taper", hair: "cap", skin: "s2" },
  f09: { head: "round", hair: "bob", skin: "s5", extras: ["tone-grey"] },
  f10: { head: "oval", hair: "ponytail", skin: "s3", extras: ["tone-brown"] },
  f11: { head: "square", hair: "side-part", skin: "s6", extras: ["tone-grey"] },
  f12: { head: "oval", hair: "hijab", skin: "s2" },
  f13: { head: "round", hair: "cap", skin: "s5" },
  f14: { head: "taper", hair: "side-part", skin: "s4", extras: ["tone-brown"] },
  f15: { head: "oval", hair: "bald", skin: "s6" },
  f16: { head: "square", hair: "long-straight", skin: "s4", extras: ["tone-black"] },
};

export const LEGACY_AVATAR_FACE_IDS = Object.keys(LEGACY_FACES);

/** The config an old face id stands for; null for anything that was never a face id. */
export function avatarConfigFromChoice(choice: unknown): AvatarConfig | null {
  return typeof choice === "string" && Object.hasOwn(LEGACY_FACES, choice)
    ? LEGACY_FACES[choice]!
    : null;
}

/**
 * What a profile's avatar is: the stored config when there is one, else the old face id read
 * as a config, else null (the default). Never throws.
 */
export function storedAvatar(avatar: unknown, legacyChoice?: unknown): AvatarConfig | null {
  return readAvatarConfig(avatar) ?? avatarConfigFromChoice(legacyChoice);
}

// ── The builder ──────────────────────────────────────────────────────────────────────────────

export interface AvatarOptions {
  /** The ready-made characters this audience may pick; absent for members. */
  characters?: readonly AvatarCharacterId[];
  fields: Readonly<{ [F in AvatarField]?: readonly (typeof FIELDS)[F][number][] }>;
  extras: Readonly<{ [G in AvatarExtraGroup]?: readonly (typeof AVATAR_EXTRAS)[G][number][] }>;
}

/** Everything a person of this audience may choose from, in display order. */
export function avatarOptions(audience: AvatarAudience): AvatarOptions {
  const allowed = AVATAR_EDITABLE[audience];
  return {
    ...(AVATAR_CHARACTER_AUDIENCES.includes(audience) ? { characters: AVATAR_CHARACTERS } : {}),
    fields: Object.fromEntries(allowed.fields.map((f) => [f, FIELDS[f]])),
    extras: Object.fromEntries(allowed.extras.map((g) => [g, AVATAR_EXTRAS[g]])),
  };
}

/**
 * "Surprise me": a full config for this audience from an injected random source (0 ≤ n < 1),
 * so the rule stays pure. Keeps the style the person is on, never adds facial hair or glasses
 * and never switches a theme or badge off.
 */
export function randomAvatarConfig(
  audience: AvatarAudience,
  random: () => number,
  keep: AvatarConfig | null = null,
): AvatarConfig {
  const pick = <T>(list: readonly T[]): T =>
    list[Math.floor(random() * list.length) % list.length]!;
  const hair = pick(AVATAR_HAIRS.filter((h) => h !== "swim-cap"));
  const config: { -readonly [K in keyof AvatarConfig]: AvatarConfig[K] } = {
    head: pick(AVATAR_HEADS),
    skin: pick(AVATAR_SKINS),
    hair,
    expression: pick(AVATAR_EXPRESSIONS),
  };
  if (keep?.style) config.style = keep.style;
  if (audience === "athlete") config.background = pick(AVATAR_BACKGROUNDS);
  const tones = AVATAR_EXTRAS.tone.filter((t) => audience === "member" || t !== "tone-grey");
  const kept = (keep?.extras ?? []).filter((e) => {
    const g = avatarExtraGroup(e);
    return g !== "tone" && g !== "beard" && g !== "glasses";
  });
  return [pick(tones), ...kept].reduce<AvatarConfig>(
    (c, e) => withAvatarExtra(c, avatarExtraGroup(e)!, e),
    config,
  );
}
