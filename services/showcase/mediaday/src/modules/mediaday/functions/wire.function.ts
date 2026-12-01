import type { PortraitStatus } from "@academorix/domain";

import type { PortraitFailureCode } from "./failure.function";
import type { PortraitJobEntity } from "../../../database/entities/entities";

/*
 * mediaday's wire types: what the endpoints send, with public ids at the boundary and ISO
 * instants. No file id, no file name, no URL and no provider text ever goes out: a portrait is
 * shown only through a signed link, and only once the consent, review and approval rows (MD-2,
 * MD-5) exist. Until then `resultUrl` is always null.
 */

export interface PortraitWire {
  id: string;
  athleteId: string;
  status: PortraitStatus;
  provider: string;
  method: string;
  /** How many kit photos the job used. */
  kitCount: number;
  attempts: number;
  /** A closed word when the job failed, else null; never the provider's own text. */
  failureCode: PortraitFailureCode | null;
  /** The portrait exists (the job succeeded). It is NOT a promise that anyone may see it. */
  resultReady: boolean;
  /**
   * Always null in this row (MD-1). A signed link will be handed out here only while the athlete's
   * photo consent and the separate AI-portrait consent stand (MD-2) and the guardian approved it
   * (MD-5); until those exist nothing may show a child's portrait.
   */
  resultUrl: string | null;
  requestedBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export const portraitWire = (r: PortraitJobEntity): PortraitWire => ({
  id: r.id,
  athleteId: r.athleteId,
  status: r.status as PortraitStatus,
  provider: r.provider,
  method: r.method,
  kitCount: r.kitFileIds.length,
  attempts: r.attempts,
  failureCode: (r.failureCode as PortraitFailureCode | null) ?? null,
  resultReady: r.status === "succeeded" && r.resultFileId !== null,
  resultUrl: null,
  requestedBy: r.requestedBy ?? null,
  createdAt: r.createdAt.toISOString(),
  startedAt: r.startedAt ? r.startedAt.toISOString() : null,
  finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
  updatedAt: r.updatedAt.toISOString(),
});
