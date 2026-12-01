import {
  isShowcaseVideoFormat,
  showcaseAthleteRefusals,
  showcaseCheck,
  showcaseNamesInText,
  showcaseTexts,
  type ShowcaseCheck,
  type ShowcaseCollageLayout,
  type ShowcaseDestination,
  type ShowcaseFormat,
  type ShowcaseKind,
  type ShowcaseRefusalCode,
} from "@academorix/domain";

import { coded } from "../../../../../../platform/service-kit/errors";
import type { PieceEntity, PieceSourceEntity } from "../../../database/entities/entities";
import { familyListing, picturePeople, type As, type ListedItem } from "../services/media";
import { readRoster, type Roster } from "../services/roster";

/*
 * The check of one Piece at one of the spec's moments (requirement 1.4: adding a picture, queueing
 * a render, the worker's start, publishing, every read). Everything is read live: which pictures
 * the media library still lists, the athletes each picture carries, and every athlete's facts.
 * A read that fails counts as no (fail closed): an unlisted picture, an unknown athlete, and for
 * the words, one name found.
 *
 * Two switches the spec leaves to the owner are answered here, in one place:
 *   WEBSITE_ENABLED  SC-6: the website's News destination stays off until the owner rules.
 *   VIDEO_RENDERER   SC-1: the video renderer (Remotion on our own workers in the data region, by
 *                    the owner's word) is wired when its company licence is bought; until then
 *                    the video formats are refused before anything is queued.
 */
export const WEBSITE_ENABLED = false;
export const VIDEO_RENDERER = false;

/**
 * The refusal when a picture is a staff photo whose staff member has not acknowledged the photo
 * notice line yet (ACA-683 promotion #8b): adding it, queueing a render and publishing all say
 * this. Never a picture id or a name in the words; the maker knows which staff photo they chose.
 */
export const staffPhotoNoticeRefused = () =>
  coded.failedPrecondition(
    "showcase_staff_photo_notice_pending",
    "A staff photo here can't reach families until that staff member acknowledges the photo notice. Remove it, or ask them to acknowledge.",
  );

export interface AthleteState {
  athleteId: string;
  inherited: boolean;
  /** Per chosen destination, why this athlete can't appear there (empty = may). */
  refusals: { destination: ShowcaseDestination; codes: ShowcaseRefusalCode[] }[];
}

export interface PieceEvaluation {
  check: ShowcaseCheck;
  /**
   * The library's answer per picture (file id → item), null when it couldn't be read. A staff
   * photo waiting for its notice acknowledgement is not in it (ACA-683 promotion #8b).
   */
  listed: Map<string, ListedItem> | null;
  /** The piece's staff photos waiting for their staff member's notice acknowledgement. */
  noticePending: Set<string>;
  /** The athletes every listed picture carries now (fresh inheritance). */
  inherited: string[];
  athletes: AthleteState[];
  roster: Roster;
  /** Per picture, the audience path its own record allows (null = academy-wide). */
  audiences: Map<string, string | null>;
}

export const pieceKind = (p: PieceEntity): ShowcaseKind => {
  const k = p.kind;
  return k === "clip" || k === "photo_set" ? k : "collage";
};

export const pieceLayout = (p: PieceEntity): ShowcaseCollageLayout | null => {
  const l = p.layout;
  return l === "four_squares" || l === "one_big_three_small" || l === "strip_of_three" ? l : null;
};

const asFormats = (v: readonly string[]): ShowcaseFormat[] =>
  v.filter(
    (f): f is ShowcaseFormat =>
      f === "vertical_video" ||
      f === "square_video" ||
      f === "landscape_video" ||
      f === "collage" ||
      f === "photo_set",
  );

const asDestinations = (v: readonly string[]): ShowcaseDestination[] =>
  v.filter((d): d is ShowcaseDestination => d === "community" || d === "website");

export const pieceFormats = (p: PieceEntity): ShowcaseFormat[] => asFormats(p.formats);
export const pieceDestinations = (p: PieceEntity): ShowcaseDestination[] =>
  asDestinations(p.destinations);

/** The texts of a piece the name check reads. */
export const pieceTexts = (p: PieceEntity): string[] =>
  showcaseTexts({
    title: p.title,
    words: Object.fromEntries(Object.entries(p.words).map(([k, v]) => [k, v ?? []] as const)),
    caption: Object.fromEntries(Object.entries(p.caption).map(([k, v]) => [k, v ?? ""] as const)),
    altText: Object.fromEntries(Object.entries(p.altText).map(([k, v]) => [k, v ?? ""] as const)),
  });

/** How many athletes these texts name; an unreadable roster counts as one name (fail closed). */
export function namedIn(texts: readonly string[], roster: Roster): number {
  if (!roster.ok) return texts.some((t) => t.trim() !== "") ? 1 : 0;
  return showcaseNamesInText(texts, roster.people);
}

export async function evaluatePiece(
  piece: PieceEntity,
  sources: readonly PieceSourceEntity[],
  as?: As,
  opts: { altTextMissing?: boolean; destinations?: ShowcaseDestination[] } = {},
): Promise<PieceEvaluation> {
  const live = sources.filter((s) => !s.takenDownAt);
  // A piece is made to reach families: a staff photo waiting for its notice acknowledgement
  // counts as not listed at every moment (ACA-683 promotion #8b).
  const [{ listed, noticePending }, roster] = await Promise.all([
    familyListing(
      live.map((s) => s.fileId),
      as,
    ),
    readRoster(as),
  ]);
  const listedItemsNow = live
    .map((s) => listed?.get(s.fileId))
    .filter((i): i is ListedItem => i !== undefined);
  let people = new Map<string, { athleteIds: string[]; scopePath: string | null }>();
  let peopleOk = true;
  try {
    people = await picturePeople(listedItemsNow, as);
  } catch {
    peopleOk = false;
  }
  const inherited = [...new Set([...people.values()].flatMap((x) => x.athleteIds))];
  const shown = [...new Set([...piece.athleteIds, ...inherited])];
  const audiences = new Map<string, string | null>();
  for (const i of listedItemsNow) {
    const x = people.get(i.fileId);
    if (i.purpose === "goal_photo") {
      const athlete = x?.athleteIds[0];
      audiences.set(i.fileId, athlete ? (roster.nodes.get(athlete) ?? "\u0000") : "\u0000");
    } else
      audiences.set(
        i.fileId,
        x?.scopePath ?? (i.purpose === "staff_official_photo" ? null : "\u0000"),
      );
  }
  const destinations = opts.destinations ?? pieceDestinations(piece);
  const formats = pieceFormats(piece);
  const video = formats.some(isShowcaseVideoFormat);
  const check = showcaseCheck({
    kind: pieceKind(piece),
    layout: pieceLayout(piece),
    formats,
    destinations,
    // Taken-down pictures count as unlisted until the Maker removes them; a failed tag read as
    // unlisted too (the athletes a picture carries must be known).
    sources: sources.map((s) => ({
      listed: !s.takenDownAt && peopleOk && listed?.has(s.fileId) === true,
    })),
    athletes: shown.map((id) => ({ facts: roster.facts.get(id) })),
    noAthletesConfirmed: piece.noAthletesConfirmed && shown.length === 0,
    namedCount: namedIn(pieceTexts(piece), roster),
    websiteEnabled: WEBSITE_ENABLED,
    videoRenderer: VIDEO_RENDERER,
    altTextMissing: opts.altTextMissing,
  });
  const inheritedSet = new Set(inherited);
  return {
    check,
    listed,
    noticePending,
    inherited,
    roster,
    audiences,
    athletes: shown.map((athleteId) => ({
      athleteId,
      inherited: inheritedSet.has(athleteId),
      refusals: destinations.map((destination) => ({
        destination,
        codes: showcaseAthleteRefusals(roster.facts.get(athleteId), { video, destination }),
      })),
    })),
  };
}
