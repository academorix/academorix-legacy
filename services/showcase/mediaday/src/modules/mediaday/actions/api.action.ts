import { newPublicId, withTenant } from "@academorix/db";
import {
  PORTRAIT_METHOD,
  PORTRAIT_STATUSES,
  canMovePortrait,
  checkPortraitRequest,
  isLivePortrait,
  type PortraitStatus,
} from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { UniqueConstraintViolationException } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { people } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { requireOnNode } from "../../../../../../platform/service-kit/authz";
import { recordAudit } from "../functions/audit-publish.function";
import {
  assertModuleOn,
  auditScopePath,
  checkId,
  limitOf,
  managerCaller,
  pageOf,
  readCursor,
  type Page,
} from "../functions/authz.function";
import { idempotencyStore } from "../../../infra/cache";
import { releaseInputs } from "../services/cleanup.service";
import { checkCredits, meterUnmetered } from "../services/credits.service";
import { PortraitEventRow, PortraitJobRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { attachToAthlete, checkFiles } from "../functions/portrait-files.function";
import { portraitWire, type PortraitWire } from "../functions/wire.function";
import { runJobs } from "../services/worker.service";

/*
 * Media day portrait jobs (ACA-1068, MD-1). Tenant and caller come from AuthData only; every
 * endpoint refuses while the `mediaday` module is off for the academy (`mediaday_module_off`).
 * Only `mediaday.manage` (staff) in this row: the guardian flows, the consent kind and the
 * review are later rows (MD-2, MD-5). Writes take an Idempotency-Key and are authorised before
 * `idempotent()`. No file bytes pass through here: files are referenced by id.
 *
 *   POST /mediaday/portraits               request one: athleteId, referenceFileId, kitFileIds (1 to 6)
 *   GET  /mediaday/portraits               list (athleteId, status, cursor, limit)
 *   GET  /mediaday/portraits/:id           one; `resultUrl` is always null (see wire.ts), `resultReady`
 *   POST /mediaday/portraits/:id/cancel    cancel a job that is still queued
 *   POST /internal/mediaday/run-jobs       the worker entry (cron, not exposed)
 *
 * Hook points for later rows: the consent and checks (MD-2 / MD-4) belong where `requestPortrait`
 * calls `checkFiles`; the review state (MD-5) is a new status word next to `succeeded`.
 */

const Q_STATUS: ReadonlySet<string> = new Set(PORTRAIT_STATUSES);

const notFound = () => coded.notFound("mediaday_portrait_not_found", "portrait not found");
const athleteNotFound = () => coded.notFound("mediaday_athlete_not_found", "athlete not found");

/**
 * The athlete's own node (people's answer), where `mediaday.manage` must be held (ACA-2649): a
 * grant on one branch never makes or cancels a portrait of another branch's athlete, and such an
 * athlete is `notFound()` (no existence leak).
 */
async function assertAthleteNode(a: AuthData, athleteId: string, nf: () => Error) {
  const { athletes } = await people.athleteSummaries({ ids: [athleteId] });
  const athlete = athletes.find((x) => x.id === athleteId);
  if (!athlete) throw nf();
  requireOnNode(a, "mediaday.manage", athlete.scopePath, nf);
  return athlete;
}

// --- request -------------------------------------------------------------------------------------

interface RequestPortraitRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  /** The reference photo: the caller's own clean `portrait_reference` upload. */
  referenceFileId: string;
  /** The real kit photos: the caller's own clean `portrait_kit` uploads, 1 to 6. */
  kitFileIds: string[];
}

export const requestPortrait = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/mediaday/portraits" },
  async (req: RequestPortraitRequest): Promise<PortraitWire> =>
    guard(async () => {
      const a = managerCaller();
      await assertModuleOn(a);
      checkId("athlete", req.athleteId);
      checkId("file", req.referenceFileId);
      if (!Array.isArray(req.kitFileIds))
        throw coded.invalidArgument("mediaday_invalid_argument", "kitFileIds is a list");
      for (const id of req.kitFileIds) checkId("file", id);
      const shape = checkPortraitRequest({
        referenceFileId: req.referenceFileId,
        kitFileIds: req.kitFileIds,
      });
      if (!shape.ok)
        throw shape.reason === "no_kit" || shape.reason === "too_many_kit"
          ? coded.invalidArgument("mediaday_kit_count_invalid", "Use 1 to 6 kit photos")
          : coded.invalidArgument("mediaday_invalid_argument", "Each photo may be named once");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "requestPortrait",
          key: req.idempotencyKey,
        },
        async () => {
          // The athlete must exist in this academy, sit inside the caller's grant and be active.
          const athlete = await assertAthleteNode(a, req.athleteId, athleteNotFound);
          if (athlete.status !== "active")
            throw coded.failedPrecondition(
              "mediaday_athlete_not_active",
              "Portraits are made for active athletes only",
            );
          const orm = await getOrm();
          const live = await withTenant(orm, a, (em) =>
            em.count(PortraitJobRow, {
              athleteId: req.athleteId as never,
              status: { $in: ["queued", "running"] },
            }),
          );
          if (live > 0) throw alreadyLive();
          // Hook point (MD-2 / MD-4): the AI-portrait consent and the input checks go here.
          await checkFiles(req.athleteId, req.referenceFileId, req.kitFileIds);
          // MD-8: the shared AI ledger must not already be stopped for this person (a cap, the
          // month's credits, AI off); the worker asks again, with a hold, before the provider runs.
          await checkCredits(newPublicId("mediadayPortrait"), a);

          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            const row = em.create(PortraitJobRow, {
              id: newPublicId("mediadayPortrait") as never,
              tenantId: a.tenantID as never,
              athleteId: req.athleteId as never,
              requestedBy: a.userID as never,
              status: "queued",
              provider: "fake",
              method: PORTRAIT_METHOD,
              referenceFileId: req.referenceFileId as never,
              kitFileIds: [...req.kitFileIds],
              resultFileId: null,
              providerRef: null,
              failureCode: null,
              attempts: 0,
              credits: null,
              costMicros: null,
              retryAfter: null,
              createdAt: now,
              startedAt: null,
              finishedAt: null,
              updatedAt: now,
              version: 1,
            });
            em.create(PortraitEventRow, {
              id: newPublicId("mediadayPortraitEvent") as never,
              tenantId: a.tenantID as never,
              jobId: row.id as never,
              fromStatus: null,
              toStatus: "queued",
              at: now,
              actorId: a.userID as never,
            });
            await em.flush();
            return portraitWire(row);
          }).catch((e: unknown) => {
            // Two requests racing: the partial unique index lets one job live per athlete.
            if (e instanceof UniqueConstraintViolationException) throw alreadyLive();
            throw e;
          });
          // The job is in (a racing request already failed above, with nothing attached). Now the
          // photos become the athlete's; attaching is all-or-nothing, so a failure leaves nothing
          // attached and the job is removed again.
          try {
            await attachToAthlete(req.athleteId, [req.referenceFileId, ...req.kitFileIds]);
          } catch (e) {
            await withTenant(orm, a, (em) =>
              em.nativeDelete(PortraitJobRow, { id: out.id as never, status: "queued" }),
            ).catch(() => undefined);
            throw e;
          }
          await recordAudit(a, a.tenantID, {
            action: "portrait.requested",
            scopePath: auditScopePath(a),
            target: { type: "portrait", id: out.id, athleteId: out.athleteId },
            changes: [
              { field: "status", after: "queued", class: "internal" },
              { field: "kitCount", after: out.kitCount, class: "internal" },
              { field: "method", after: out.method, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

const alreadyLive = () =>
  coded.failedPrecondition(
    "mediaday_job_already_live",
    "This athlete already has a portrait waiting or being made",
  );

// --- read ----------------------------------------------------------------------------------------

interface ListPortraitsRequest {
  athleteId?: Query<string>;
  /** queued | running | succeeded | failed | cancelled */
  status?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listPortraits = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/mediaday/portraits" },
  async (req: ListPortraitsRequest): Promise<Page<PortraitWire>> =>
    guard(async () => {
      const a = managerCaller();
      await assertModuleOn(a);
      if (req.athleteId) checkId("athlete", req.athleteId);
      if (req.status && !Q_STATUS.has(req.status))
        throw coded.invalidArgument("mediaday_invalid_argument", "unknown status");
      const cursor = readCursor(req.cursor, "mediadayPortrait");
      const limit = limitOf(req.limit);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          PortraitJobRow,
          {
            ...(req.athleteId ? { athleteId: req.athleteId as never } : {}),
            ...(req.status ? { status: req.status as PortraitStatus } : {}),
            ...(cursor
              ? {
                  $or: [
                    { createdAt: { $lt: cursor.at } },
                    { createdAt: cursor.at, id: { $lt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id as string }));
        return { items: page.rows.map(portraitWire), nextCursor: page.nextCursor };
      });
    }),
);

export const getPortrait = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/mediaday/portraits/:id" },
  async ({ id }: { id: string }): Promise<PortraitWire> =>
    guard(async () => {
      const a = managerCaller();
      await assertModuleOn(a);
      checkId("mediadayPortrait", id);
      const row = await withTenant(await getOrm(), a, (em) =>
        em.findOne(PortraitJobRow, { id: id as never }),
      );
      if (!row) throw notFound();
      return portraitWire(row);
    }),
);

// --- cancel --------------------------------------------------------------------------------------

export const cancelPortrait = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/mediaday/portraits/:id/cancel",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<PortraitWire> =>
    guard(async () => {
      const a = managerCaller();
      await assertModuleOn(a);
      checkId("mediadayPortrait", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelPortrait",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            // Locked: the worker's claim and this cancel can't both win.
            const row = await em.findOne(
              PortraitJobRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
            );
            if (!row) throw notFound();
            // The portrait's athlete must sit inside the caller's grant: another branch's is not found.
            await assertAthleteNode(a, String(row.athleteId), notFound);
            const from = row.status as PortraitStatus;
            if (!canMovePortrait(from, "cancelled"))
              throw coded.failedPrecondition(
                "mediaday_job_not_cancellable",
                isLivePortrait(from)
                  ? "A portrait that is being made can't be cancelled"
                  : "This portrait is already finished",
              );
            const now = new Date();
            em.create(PortraitEventRow, {
              id: newPublicId("mediadayPortraitEvent") as never,
              tenantId: a.tenantID as never,
              jobId: row.id as never,
              fromStatus: from,
              toStatus: "cancelled",
              at: now,
              actorId: a.userID as never,
            });
            row.status = "cancelled";
            row.finishedAt = now;
            row.updatedAt = now;
            row.version += 1;
            await em.flush();
            return portraitWire(row);
          });
          // Cancelled: its photos go by id, unless another live job of the athlete names them.
          await releaseInputs(a.tenantID, out.id, undefined);
          await recordAudit(a, a.tenantID, {
            action: "portrait.cancelled",
            scopePath: auditScopePath(a),
            target: { type: "portrait", id: out.id, athleteId: out.athleteId },
            changes: [{ field: "status", before: "queued", after: "cancelled", class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- the worker ----------------------------------------------------------------------------------

/** Jobs one run takes (the cron runs every minute). */
const RUN_BATCH = 5;

/**
 * Cron target: claims queued jobs (`FOR UPDATE SKIP LOCKED`, see `worker.ts`) and runs them with
 * the allowed provider. Not exposed; counts only. A job requested while the module was on still
 * finishes if an operator switches it off meanwhile (the provider is the local fake).
 */
export const runPortraitJob = api(
  { expose: false, method: "POST", path: "/internal/mediaday/run-jobs" },
  async (): Promise<{ claimed: number; succeeded: number }> => runJobs(RUN_BATCH),
);

/** Portraits one sweep meters (the cron runs every ten minutes). */
const METER_BATCH = 20;

/**
 * Cron target (MD-8): charges succeeded portraits whose AI-credit charge failed at the time, at
 * the cost the job kept (`credits.ts` `meterUnmetered`). Not exposed; counts only.
 */
export const meterPortraitJobs = api(
  { expose: false, method: "POST", path: "/internal/mediaday/meter-jobs" },
  async (): Promise<{ found: number; metered: number }> => meterUnmetered(METER_BATCH),
);
