import { REGISTRY_SPORTS, shareAccentOf, type SportKey } from "@academorix/domain";

import type { SiteCtx } from "../ctx";
import { Ic, type IconName } from "../icons";
import { sportName } from "../kit";

/*
 * A sport as the site shows it: its name in the visited language and a small pictogram of its
 * kind, both read from the sport registry (`shareSportName`, `shareAccentOf`), never from the key
 * itself. The kind's colour (`p-team`, `p-aquatic` …) sits on the tag only; the accent stays the
 * academy's.
 */

const known = (key: string): key is SportKey =>
  (REGISTRY_SPORTS as readonly string[]).includes(key);

export const isKnownSport = (key: string) => known(key);

/** The kind of a sport (team, aquatic, individual, combat), or null when the registry has none. */
export function sportKind(key: string): string | null {
  if (!known(key)) return null;
  const kind = shareAccentOf(key);
  return kind === "volt" ? null : kind;
}

const KIND_ICON: Record<string, IconName> = { team: "ball", aquatic: "swim", individual: "racket" };

/** The pictogram of a sport's kind (the board's glyphs). */
export function SportGlyph({ sportKey, size = 14 }: { sportKey: string; size?: 12 | 14 | 16 }) {
  const kind = sportKind(sportKey);
  if (kind === "combat")
    return (
      <Ic size={size}>
        <path d="M3 9h18v4H3zM10.5 13l-3 8M13.5 13l3 8" />
        <path d="M10 8h4v6h-4z" />
      </Ic>
    );
  const name = kind ? KIND_ICON[kind] : undefined;
  return name ? <Ic name={name} size={size} /> : null;
}

/** A sport tag: pictogram and name. Nothing for a key the registry doesn't know. */
export function SportTag({ ctx, sportKey }: { ctx: SiteCtx; sportKey: string }) {
  const name = sportName(ctx, sportKey);
  if (!name) return null;
  const kind = sportKind(sportKey);
  return (
    <span className={kind ? `tag p-${kind}` : "tag"}>
      <SportGlyph sportKey={sportKey} size={12} />
      {name}
    </span>
  );
}
