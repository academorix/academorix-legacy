/**
 * Media day portraits (ACA-867, services/showcase/mediaday): the AI studio portrait JOBS of
 * athletes, for staff holding `mediaday.manage`. Four endpoints, all behind the `mediaday` module
 * flag (off everywhere until the Media day privacy assessment is signed, ACA-1458): while the flag
 * is off the server answers `failed_precondition` `mediaday_module_off` and the console never
 * shows the screens.
 *
 * Tenant, caller and scope come from the session, never from a parameter. The server decides who
 * may request or cancel for an athlete (`mediaday.manage` on the athlete's own node; another
 * branch's athlete is `not_found`) and whether the athlete is active, has no live job and has
 * clean photos; this API never does. A job carries no file id, name, URL or provider text:
 * `resultUrl` stays null until consent, review and the family's approval exist (MD-2, MD-5), so
 * nothing here can show a child's portrait.
 */
import type { Id, PortraitStatus } from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/**
 * The closed words a failed job may carry (never the provider's own text). Written out, not
 * derived from a list: Encore's parser refuses computed types once an endpoint type reaches one.
 */
export type PortraitFailureCode =
  | "provider_failed"
  | "result_unusable"
  | "files_missing"
  | "timeout"
  | "credits_paused"
  | "ai_off"
  | "credits_unavailable";

/** One portrait job, as staff see it. */
export interface PortraitView {
  id: Id<"mediadayPortrait">;
  athleteId: Id<"athlete">;
  status: PortraitStatus;
  /** The provider's name and the product's fixed method id (never typed by anyone). */
  provider: string;
  method: string;
  /** How many kit photos the job used. */
  kitCount: number;
  attempts: number;
  failureCode: PortraitFailureCode | null;
  /** The portrait exists. It is NOT a promise that anyone may see it. */
  resultReady: boolean;
  /** Null until consent, review and approval exist (MD-2, MD-5). */
  resultUrl: string | null;
  requestedBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

/** Filters of the list (all optional); newest first, paged by an opaque cursor. */
export interface PortraitListQuery {
  athleteId?: Id<"athlete">;
  status?: PortraitStatus;
  cursor?: string;
  limit?: number;
}

export interface PortraitPage {
  items: readonly PortraitView[];
  /** Null on the last page. */
  nextCursor: string | null;
}

/** What a request names: the athlete, their clean reference photo and 1 to 6 clean kit photos. */
export interface RequestPortraitInput {
  athleteId: Id<"athlete">;
  /** A `portrait_reference` upload (files service), clean. */
  referenceFileId: Id<"file">;
  /** `portrait_kit` uploads (files service), clean: 1 to 6. */
  kitFileIds: readonly Id<"file">[];
}

export interface MediaDayApi {
  /** The jobs, newest first. */
  portraits(query?: PortraitListQuery): Promise<PortraitPage>;
  /** One job. */
  portrait(id: Id<"mediadayPortrait">): Promise<PortraitView>;
  /** Queue one portrait for an athlete (one live job per athlete). */
  requestPortrait(input: Idempotent & RequestPortraitInput): Promise<PortraitView>;
  /** Cancel a job that is still queued; a running or finished one is refused by the server. */
  cancelPortrait(input: Idempotent & { id: Id<"mediadayPortrait"> }): Promise<PortraitView>;
}
