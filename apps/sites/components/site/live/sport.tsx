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

/** The sports these items carry that the registry knows, each once, in first-seen order. */
export const sportsOf = (items: readonly { sports?: string[] }[]): string[] =>
  [...new Set(items.flatMap((i) => i.sports ?? []))].filter(known);

/**
 * These sports in the academy's own order: as they first appear across the site's live data
 * (trials, programmes, then the rest, in the data's order), so every filter row and list on the
 * site names the sports in the same order.
 */
export function inSiteOrder(ctx: Pick<SiteCtx, "live">, sports: readonly string[]): string[] {
  const order = sportsOf((ctx.live?.sections ?? []).flatMap((s) => s.items));
  const at = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
  return [...sports].sort((a, b) => at(a) - at(b));
}

/** The kind class of an item's first known sport (`p-team`), for its stripe or block. */
export function sportClass(sports: readonly string[] | undefined): string | null {
  const k = (sports ?? []).find(known);
  const kind = k ? sportKind(k) : null;
  return kind ? `p-${kind}` : null;
}
