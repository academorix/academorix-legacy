/*
 * Programme tone: ONE function from a sport key or a programme name to the tokens a surface needs
 * (kit: `mk-hero`, `mk-glow`, `mk-stripe`, `mk-face`; apps/academorix/help/src/internal/standards/ui.md 5e "Accent and sport" and
 * the mobile look in cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md section 6). The programme comes from
 * `programmeOf(sportKey)` (the one mapping, built on the sport registry), never from `if (sportKey ===`.
 * A thing that belongs to the whole academy (no key) takes the accent.
 *
 * Plain data and static class names (Uniwind must see every one), so a node test can read it and a
 * screen never types a programme colour. Only tokens that exist today: `--color-programme-*`,
 * `--color-programme-*-soft`, `--color-programme-*-soft-foreground`, `--color-accent`, `--color-accent-soft`, `--color-mark`, `--color-night`.
 * There is no poster-ground token yet: `poster` is the programme tone at 45 % to lay over `bg-night`.
 */
import { PROGRAMMES, programmeOf, type Programme } from "@/src/functions/programme.function";

export interface ProgrammeTone {
  /** The programme, or `null` when the thing is academy-wide (the accent). */
  programme: Programme | null;
  /** A solid bar or stripe (`bg-*`): the programme colour, or the accent. */
  stripe: string;
  /** The deep poster tone, a `bg-*` layer to lay over `bg-night` (type on it is chalk). */
  poster: string;
  /** A ring or outline on a face or a stage (`border-*`). */
  ring: string;
  /** The soft fill of a tile (`bg-*`): the light tint, used behind initials and in tags. */
  soft: string;
  /** Type on `soft` (`text-*`): the programme's soft foreground, which clears contrast on its tint. */
  onSoft: string;
  /** The quiet pool colour at a few percent (`bg-*`), stacked by `ToneGlow`. */
  glow: string;
  /** The CSS variable of the solid colour, for code that resolves a colour (`useCSSVariable`). */
  colorVar: string;
}

/** Static class names per programme; `academy` is the accent. */
const TONES: Record<Programme | "academy", Omit<ProgrammeTone, "programme">> = {
  team: {
    stripe: "bg-programme-team",
    poster: "bg-programme-team/45",
    ring: "border-programme-team",
    soft: "bg-programme-team-soft",
    onSoft: "text-programme-team-soft-foreground",
    glow: "bg-programme-team/5",
    colorVar: "--color-programme-team",
  },
  aquatic: {
    stripe: "bg-programme-aquatic",
    poster: "bg-programme-aquatic/45",
    ring: "border-programme-aquatic",
    soft: "bg-programme-aquatic-soft",
    onSoft: "text-programme-aquatic-soft-foreground",
    glow: "bg-programme-aquatic/5",
    colorVar: "--color-programme-aquatic",
  },
  individual: {
    stripe: "bg-programme-individual",
    poster: "bg-programme-individual/45",
    ring: "border-programme-individual",
    soft: "bg-programme-individual-soft",
    onSoft: "text-programme-individual-soft-foreground",
    glow: "bg-programme-individual/5",
    colorVar: "--color-programme-individual",
  },
  academic: {
    stripe: "bg-programme-academic",
    poster: "bg-programme-academic/45",
    ring: "border-programme-academic",
    soft: "bg-programme-academic-soft",
    onSoft: "text-programme-academic-soft-foreground",
    glow: "bg-programme-academic/5",
    colorVar: "--color-programme-academic",
  },
  combat: {
    stripe: "bg-programme-combat",
    poster: "bg-programme-combat/45",
    ring: "border-programme-combat",
    soft: "bg-programme-combat-soft",
    onSoft: "text-programme-combat-soft-foreground",
    glow: "bg-programme-combat/5",
    colorVar: "--color-programme-combat",
  },
  youth: {
    stripe: "bg-programme-youth",
    poster: "bg-programme-youth/45",
    ring: "border-programme-youth",
    soft: "bg-programme-youth-soft",
    onSoft: "text-programme-youth-soft-foreground",
    glow: "bg-programme-youth/5",
    colorVar: "--color-programme-youth",
  },
  elite: {
    stripe: "bg-programme-elite",
    poster: "bg-programme-elite/45",
    ring: "border-programme-elite",
    soft: "bg-programme-elite-soft",
    onSoft: "text-programme-elite-soft-foreground",
    glow: "bg-programme-elite/5",
    colorVar: "--color-programme-elite",
  },
  community: {
    stripe: "bg-programme-community",
    poster: "bg-programme-community/45",
    ring: "border-programme-community",
    soft: "bg-programme-community-soft",
    onSoft: "text-programme-community-soft-foreground",
    glow: "bg-programme-community/5",
    colorVar: "--color-programme-community",
  },
  academy: {
    stripe: "bg-accent",
    poster: "bg-accent/30",
    ring: "border-mark",
    soft: "bg-accent-soft",
    onSoft: "text-accent-soft-foreground",
    glow: "bg-accent/5",
    colorVar: "--color-accent",
  },
};

/** True when the key is already a programme name (a screen may hold either). */
function isProgramme(key: string): key is Programme {
  return Object.prototype.hasOwnProperty.call(PROGRAMMES, key);
}

/**
 * The token set for a sport key (`"football"`) or a programme name (`"aquatic"`). No key, an empty
 * key or null is academy-wide: the accent. A sport the registry does not know sorts under
 * Community, like everywhere else (`programmeOf`).
 */
export function programmeTone(key?: string | null): ProgrammeTone {
  const k = key?.trim();
  if (!k) return { programme: null, ...TONES.academy };
  const programme = isProgramme(k) ? k : programmeOf(k);
  return { programme, ...TONES[programme] };
}
