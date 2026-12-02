import type { AthleteState } from "./checks";
import type {
  OutputEntity,
  PieceEntity,
  PieceSourceEntity,
  RenderJobEntity,
} from "../../../database/entities/entities";

/*
 * showcase's wire types: public ids at the boundary, ISO instants, no URL that isn't a 5-minute
 * signed link handed out after the checks, and never a name: athletes are ids (the console names
 * them from the roster the member may already read), refusals are codes and counts.
 */

export interface SourceWire {
  id: string;
  fileId: string;
  purpose: string;
  position: number;
  /** A clip scene's seconds; null for stills. */
  seconds: number | null;
  /** The library no longer lists it: "A photo in this piece was taken down". */
  takenDown: boolean;
  /** The 256 px derived copy, signed for 5 minutes; null when it isn't shown (taken down). */
  thumbnailUrl: string | null;
}

export interface PieceWire {
  id: string;
  kind: string;
  layout: string | null;
  title: string;
  formats: string[];
  languages: string[];
  destinations: string[];
  /** Per language: heading, line, ribbon. */
  words: Record<string, string[]>;
  caption: Record<string, string>;
  altText: Record<string, string>;
  athleteIds: string[];
  inheritedAthleteIds: string[];
  noAthletesConfirmed: boolean;
  noAthletesAt: string | null;
  sources: SourceWire[];
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface RefusalWire {
  /** A `ShowcaseRefusalCode`. */
  code: string;
  count: number;
}

export interface CheckWire {
  ok: boolean;
  refusals: RefusalWire[];
  destinations: { destination: string; ok: boolean; blocked: number }[];
  checkedAt: string;
}

export interface AthleteStateWire {
  athleteId: string;
  inherited: boolean;
  /** Per destination, the `ShowcaseRefusalCode`s that keep this athlete out. */
  refusals: { destination: string; codes: string[] }[];
}

export interface PieceDetailWire {
  piece: PieceWire;
  check: CheckWire;
  athletes: AthleteStateWire[];
  /** The server's answer: may this member publish (owners and admins). */
  canPublish: boolean;
  /** SC-1: the video formats can be rendered. */
  videoRenderer: boolean;
  /** SC-6: the website's News destination is on. */
  websiteEnabled: boolean;
  /** A render of this piece is queued or running: its pictures and words are locked. */
  rendering: boolean;
}

export type PieceStatus = "draft" | "rendering" | "ready" | "published" | "taken_down";

export interface PieceListItemWire {
  id: string;
  kind: string;
  title: string;
  formats: string[];
  status: PieceStatus;
  destinations: string[];
  updatedAt: string;
}

export interface JobWire {
  id: string;
  pieceId: string;
  pieceTitle: string;
  kind: string;
  format: string;
  language: string;
  state: string;
  attempts: number;
  failure: string | null;
  counted: boolean;
  requestedBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface OutputWire {
  id: string;
  jobId: string | null;
  format: string;
  language: string;
  slide: number;
  state: string;
  mime: string;
  sizeBytes: number;
  /** The file, signed for 5 minutes after the checks; null when anything refuses (or taken down). */
  url: string | null;
  athleteCount: number;
  noAthletesConfirmed: boolean;
  /** Only an output with nobody in it may be downloaded (SC-5). */
  downloadable: boolean;
  destination: string | null;
  publishedAt: string | null;
  communityPostId: string | null;
  takedownReason: string | null;
  takenDownAt: string | null;
  createdAt: string;
}

export interface MonthWire {
  used: number;
  allowance: number;
  state: "ok" | "nearly" | "reached";
  resetsOn: string;
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

const strings = (o: Partial<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ?? ""]));

const lists = (o: Partial<Record<string, string[]>>): Record<string, string[]> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ?? []]));

export function pieceWire(
  p: PieceEntity,
  sources: readonly PieceSourceEntity[],
  thumbs: ReadonlyMap<string, string>,
  listed: ReadonlySet<string> | null,
): PieceWire {
  return {
    id: p.id,
    kind: p.kind,
    layout: p.layout ?? null,
    title: p.title,
    formats: [...p.formats],
    languages: [...p.languages],
    destinations: [...p.destinations],
    words: lists(p.words),
    caption: strings(p.caption),
    altText: strings(p.altText),
    athleteIds: [...p.athleteIds],
    inheritedAthleteIds: [...p.inheritedAthleteIds],
    noAthletesConfirmed: p.noAthletesConfirmed,
    noAthletesAt: iso(p.noAthletesAt),
    sources: [...sources]
      .sort((a, b) => a.position - b.position)
      .map((s) => {
        const shown = !s.takenDownAt && (listed === null || listed.has(s.fileId));
        return {
          id: s.id,
          fileId: s.fileId,
          purpose: s.purpose,
          position: s.position,
          seconds: s.seconds ?? null,
          takenDown: !shown,
          thumbnailUrl: shown ? (thumbs.get(s.fileId) ?? null) : null,
        };
      }),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    version: p.version,
  };
}

export const athleteWire = (a: AthleteState): AthleteStateWire => ({
  athleteId: a.athleteId,
  inherited: a.inherited,
  refusals: a.refusals.map((r) => ({ destination: r.destination, codes: [...r.codes] })),
});

export const jobWire = (
  j: RenderJobEntity,
  piece: Pick<PieceEntity, "title" | "kind"> | undefined,
): JobWire => ({
  id: j.id,
  pieceId: j.pieceId,
  pieceTitle: piece?.title ?? "",
  kind: piece?.kind ?? "",
  format: j.format,
  language: j.language,
  state: j.state,
  attempts: j.attempts,
  failure: j.failure ?? null,
  counted: j.counted,
  requestedBy: j.requestedBy ?? null,
  createdAt: j.createdAt.toISOString(),
  startedAt: iso(j.startedAt),
  finishedAt: iso(j.finishedAt),
});

export const outputWire = (o: OutputEntity, url: string | null): OutputWire => ({
  id: o.id,
  jobId: o.jobId ?? null,
  format: o.format,
  language: o.language,
  slide: o.slide,
  state: o.state,
  mime: o.mime,
  sizeBytes: o.sizeBytes,
  url: o.state === "taken_down" ? null : url,
  athleteCount: o.athleteCount,
  noAthletesConfirmed: o.noAthletesConfirmed,
  downloadable: o.state !== "taken_down" && o.athleteCount === 0 && o.noAthletesConfirmed,
  destination: o.destination ?? null,
  publishedAt: iso(o.publishedAt),
  communityPostId: o.state === "taken_down" ? null : (o.communityPostId ?? null),
  takedownReason: o.takedownReason ?? null,
  takenDownAt: iso(o.takenDownAt),
  createdAt: o.createdAt.toISOString(),
});
