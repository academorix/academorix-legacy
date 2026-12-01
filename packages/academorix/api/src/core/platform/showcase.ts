import type { showcase } from "../generated/encore-client";
import type { Idempotent } from "../idempotency";

/*
 * Showcase (spec 059, services/comms/showcase): the academy's studio. Screens read these through
 * the hooks in `../react/showcase.tsx` only. The views are the server's wire types: athletes are ids
 * (name them from the roster the member may already read), refusals are codes and counts, every
 * picture or file link is a 5-minute signed URL handed out after the server's checks, and
 * `canPublish` / `videoRenderer` / `websiteEnabled` are the server's answers (AGENTS.md rule 5).
 */

export type ShowcaseHome = showcase.ShowcaseHomeWire;
export type ShowcasePieceDetail = showcase.PieceDetailWire;
export type ShowcasePiece = showcase.PieceWire;
export type ShowcaseSource = showcase.SourceWire;
export type ShowcaseCheck = showcase.CheckWire;
export type ShowcaseAthleteState = showcase.AthleteStateWire;
export type ShowcasePieceListItem = showcase.PieceListItemWire;
export type ShowcaseJob = showcase.JobWire;
export type ShowcaseOutput = showcase.OutputWire;
export type ShowcasePieceOutputs = showcase.PieceOutputsWire;
export type ShowcaseRenderQueue = showcase.RenderQueueWire;
export type ShowcaseMonth = showcase.MonthWire;
export type ShowcaseMediaItem = showcase.ShowcaseMediaItemWire;
/** The fields a Maker may change on a piece (with the version last read). */
export type ShowcasePieceChanges = Omit<showcase.UpdatePieceRequest, "idempotencyKey">;

export interface ShowcasePage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ShowcaseApi {
  /** `GET /showcase/home` — the month's renders and the queue's counts. */
  showcaseHome(): Promise<ShowcaseHome>;
  /** `GET /showcase/pieces` — newest-changed first. */
  showcasePieces(query: {
    cursor?: string;
    limit?: number;
  }): Promise<ShowcasePage<ShowcasePieceListItem>>;
  /** `GET /showcase/pieces/:id` — the piece, its check now, its athletes' consent state. */
  showcasePiece(id: string): Promise<ShowcasePieceDetail>;
  /** `POST /showcase/pieces` — a new draft. */
  createShowcasePiece(
    input: Idempotent & {
      kind: string;
      title: string;
      layout?: string | null;
      languages?: string[];
    },
  ): Promise<ShowcasePieceDetail>;
  /** `PATCH /showcase/pieces/:id` — a stale `version` answers `aborted` (reload). */
  updateShowcasePiece(
    input: Idempotent & ShowcasePieceChanges & { id: string },
  ): Promise<ShowcasePieceDetail>;
  /** `DELETE /showcase/pieces/:id` — a piece with nothing published. */
  deleteShowcasePiece(input: Idempotent & { id: string }): Promise<{ deleted: boolean }>;
  /** `POST /showcase/pieces/:id/sources` — add a media library item by its file id. */
  addShowcaseSource(
    input: Idempotent & { id: string; fileId: string },
  ): Promise<ShowcasePieceDetail>;
  /** `DELETE /showcase/pieces/:id/sources/:sourceId` */
  removeShowcaseSource(
    input: Idempotent & { id: string; sourceId: string },
  ): Promise<ShowcasePieceDetail>;
  /** `GET /showcase/media` — the media library as Showcase may read it (no take-down). */
  showcaseMedia(query: {
    purpose?: string;
    cursor?: string;
    limit?: number;
  }): Promise<ShowcasePage<ShowcaseMediaItem>>;
  /** `POST /showcase/pieces/:id/render` — every chosen format and language, checked first. */
  renderShowcasePiece(input: Idempotent & { id: string }): Promise<{ jobs: ShowcaseJob[] }>;
  /** `GET /showcase/renders` — the queue, today's counts and the month. */
  showcaseRenders(query: {
    state?: string;
    cursor?: string;
    limit?: number;
  }): Promise<ShowcaseRenderQueue>;
  /** `POST /showcase/renders/:id/cancel` */
  cancelShowcaseRender(input: Idempotent & { id: string }): Promise<ShowcaseJob>;
  /** `POST /showcase/renders/:id/retry` — "Try once more". */
  retryShowcaseRender(input: Idempotent & { id: string }): Promise<ShowcaseJob>;
  /** `GET /showcase/pieces/:id/outputs` — the piece's renders and files (signed after the checks). */
  showcaseOutputs(pieceId: string): Promise<ShowcasePieceOutputs>;
  /** `POST /showcase/renders/:id/publish` — to the academy community (`showcase.publish`). */
  publishShowcaseRender(
    input: Idempotent & { id: string; destination: string; scopePath: string },
  ): Promise<{ outputs: ShowcaseOutput[] }>;
  /** `POST /showcase/outputs/:id/download` — only a file with nobody in it (`showcase.publish`). */
  downloadShowcaseOutput(
    input: Idempotent & { id: string },
  ): Promise<{ url: string; expiresAt: string; name: string }>;
}
