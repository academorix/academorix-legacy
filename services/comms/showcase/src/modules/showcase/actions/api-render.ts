import { newPublicId, withTenant } from "@academorix/db";
import {
  SHOWCASE_JOB_STATES,
  canMoveShowcaseJob,
  isShowcaseLanguage,
  type ShowcaseJobState,
} from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { UniqueConstraintViolationException } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { loadPiece } from "./api-pieces";
import { recordAudit } from "../functions/audit-publish";
import {
  assertModuleOn,
  auditScopePath,
  checkId,
  editCaller,
  editWriter,
  limitOf,
  pageOf,
  readCursor,
  type Page,
} from "../functions/authz";
import { idempotencyStore } from "../../../infra/cache";
import { evaluatePiece, pieceFormats, staffPhotoNoticeRefused } from "../functions/checks";
import {
  PieceRow,
  RenderJobRow,
  type RenderJobEntity,
  type RenderSpecJson,
} from "../../../database/entities/entities";
import { pid } from "../functions/ids";
import { monthWire } from "../services/month";
import { getOrm } from "../../../database/orm";
import { noticeBlocks } from "../functions/rules";
import { jobWire, type JobWire, type MonthWire } from "../functions/wire";

/*
 * The render queue (spec 059 requirement 5). Queueing re-runs the whole check (requirements 1.4,
 * 2.3, 3.1, 4.3) and refuses with `showcase_refused` and a count if anything fails; the worker
 * checks again when it starts. A job carries the tenant, the piece, the format, the language, the
 * layer list with library file ids (never a URL, never a name) and who asked.
 *
 *   POST /showcase/pieces/:id/render     queue every chosen format × language
 *   GET  /showcase/renders               the queue, newest first, with today's counts and the month
 *   POST /showcase/renders/:id/cancel    a queued or rendering job
 *   POST /showcase/renders/:id/retry     "Try once more": a failed job back in the queue
 */

const jobNotFound = () => coded.notFound("showcase_job_not_found", "render not found");

const refusedMessage = (n: number) =>
  n === 1
    ? "This piece can't be rendered yet: 1 check fails. Open the piece to see it."
    : `This piece can't be rendered yet: ${n} checks fail. Open the piece to see them.`;

export const renderPiece = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/showcase/pieces/:id/render",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ jobs: JobWire[] }> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      checkId("showcasePiece", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "renderPiece",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { piece, sources } = await withTenant(orm, a, (em) => loadPiece(em, req.id));
          const ev = await evaluatePiece(piece, sources);
          // A staff photo waiting for its notice acknowledgement: refused with its own code
          // (ACA-683 promotion #8b), even when a stale client still offers it.
          if (
            noticeBlocks(
              sources.map((s) => s.fileId),
              ev.noticePending,
            )
          )
            throw staffPhotoNoticeRefused();
          if (!ev.check.ok) {
            const n = ev.check.refusals.reduce((s, r) => s + r.count, 0);
            throw coded.failedPrecondition("showcase_refused", refusedMessage(Math.max(n, 1)));
          }
          const listed = ev.listed;
          const spec = (language: string): RenderSpecJson => ({
            kind: piece.kind,
            layout: piece.layout ?? null,
            sources: sources.map((s) => ({
              sourceId: s.id,
              fileId: s.fileId,
              purpose: s.purpose,
              ownerId: listed?.get(s.fileId)?.ownerId ?? s.ownerId,
              seconds: s.seconds ?? null,
            })),
            words: piece.words[language] ?? [],
            athleteIds: [...new Set([...piece.athleteIds, ...ev.inherited])],
            noAthletesConfirmed: piece.noAthletesConfirmed,
          });
          const now = new Date();
          const jobs = await withTenant(orm, a, async (em) => {
            const made: RenderJobEntity[] = [];
            for (const format of pieceFormats(piece))
              for (const language of piece.languages.filter(isShowcaseLanguage)) {
                const live = await em.count(RenderJobRow, {
                  pieceId: piece.id,
                  format,
                  language,
                  state: { $in: ["queued", "rendering"] },
                });
                if (live > 0) continue;
                made.push(
                  em.create(RenderJobRow, {
                    id: newPublicId("showcaseJob"),
                    tenantId: pid("tenant", a.tenantID),
                    pieceId: piece.id,
                    format,
                    language,
                    state: "queued",
                    spec: spec(language),
                    attempts: 0,
                    failure: null,
                    renderer: null,
                    requestedBy: pid("user", a.userID),
                    counted: false,
                    retryAfter: null,
                    createdAt: now,
                    startedAt: null,
                    finishedAt: null,
                    updatedAt: now,
                    version: 1,
                  }),
                );
              }
            await em.flush();
            return made;
          }).catch((e: unknown) => {
            // A second press racing the first: the partial unique index lets one live job through.
            if (e instanceof UniqueConstraintViolationException) return [];
            throw e;
          });
          for (const j of jobs)
            await recordAudit(a, a.tenantID, {
              action: "showcase_render.queued",
              scopePath: auditScopePath(a),
              target: { type: "showcase_job", id: j.id, label: j.format },
              changes: [
                { field: "piece", after: piece.id, class: "internal" },
                { field: "format", after: j.format, class: "internal" },
                { field: "language", after: j.language, class: "internal" },
                { field: "pictures", after: sources.length, class: "internal" },
                { field: "athletes", after: j.spec.athleteIds.length, class: "internal" },
              ],
              idempotencyKey: `${req.idempotencyKey}:${j.id}`,
            });
          return { jobs: jobs.map((j) => jobWire(j, piece)) };
        },
      );
    }),
);

export interface RenderQueueWire extends Page<JobWire> {
  counts: { rendering: number; waiting: number; failed: number; done: number };
  month: MonthWire;
}

const Q_STATES: ReadonlySet<string> = new Set(SHOWCASE_JOB_STATES);

export const listRenders = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/showcase/renders" },
  async (req: {
    state?: Query<string>;
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<RenderQueueWire> =>
    guard(async () => {
      const a = editCaller();
      await assertModuleOn(a);
      if (req.state !== undefined && !Q_STATES.has(req.state))
        throw coded.invalidArgument("showcase_invalid_argument", "unknown state");
      const cursor = readCursor(req.cursor, "showcaseJob");
      const limit = limitOf(req.limit);
      const since = new Date(Date.now() - 86_400_000);
      const out = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          RenderJobRow,
          {
            ...(req.state ? { state: req.state } : {}),
            ...(cursor
              ? {
                  $or: [
                    { createdAt: { $lt: cursor.at } },
                    { createdAt: cursor.at, id: { $lt: pid("showcaseJob", cursor.id) } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id }));
        const pieceIds = [...new Set(page.rows.map((r) => r.pieceId))];
        const pieces = pieceIds.length ? await em.find(PieceRow, { id: { $in: pieceIds } }) : [];
        const byId = new Map(pieces.map((p) => [p.id, p]));
        return {
          items: page.rows.map((r) => jobWire(r, byId.get(r.pieceId))),
          nextCursor: page.nextCursor,
          counts: {
            rendering: await em.count(RenderJobRow, { state: "rendering" }),
            waiting: await em.count(RenderJobRow, { state: "queued" }),
            failed: await em.count(RenderJobRow, { state: "failed", finishedAt: { $gte: since } }),
            done: await em.count(RenderJobRow, { state: "done", finishedAt: { $gte: since } }),
          },
        };
      });
      return { ...out, month: await monthWire(a.tenantID) };
    }),
);

async function moveJob(
  a: ReturnType<typeof editWriter>,
  id: string,
  to: ShowcaseJobState,
  key: string,
  op: string,
): Promise<JobWire> {
  return idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key },
    async () => {
      const out = await withTenant(await getOrm(), a, async (em) => {
        // Locked: the worker's claim and this change can't both win.
        const row = await em.findOne(
          RenderJobRow,
          { id: pid("showcaseJob", id) },
          { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
        );
        if (!row) throw jobNotFound();
        const from = SHOWCASE_JOB_STATES.find((s) => s === row.state) ?? "cancelled";
        if (!canMoveShowcaseJob(from, to))
          throw to === "cancelled"
            ? coded.failedPrecondition(
                "showcase_job_not_cancellable",
                "This render is already finished",
              )
            : coded.failedPrecondition(
                "showcase_job_not_retryable",
                "Only a failed render can be tried again",
              );
        const now = new Date();
        row.state = to;
        row.updatedAt = now;
        row.version += 1;
        if (to === "cancelled") row.finishedAt = now;
        if (to === "queued") {
          row.attempts = 0;
          row.failure = null;
          row.finishedAt = null;
          row.startedAt = null;
          row.retryAfter = null;
        }
        await em.flush();
        const piece = await em.findOne(PieceRow, { id: row.pieceId });
        return { row, piece: piece ?? undefined, from };
      });
      await recordAudit(a, a.tenantID, {
        action: to === "cancelled" ? "showcase_render.cancelled" : "showcase_render.queued",
        scopePath: auditScopePath(a),
        target: { type: "showcase_job", id: out.row.id, label: out.row.format },
        changes: [{ field: "state", before: out.from, after: to, class: "internal" }],
        idempotencyKey: key,
      });
      return jobWire(out.row, out.piece);
    },
  );
}

export const cancelRender = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/showcase/renders/:id/cancel",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<JobWire> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      checkId("showcaseJob", req.id);
      return moveJob(a, req.id, "cancelled", req.idempotencyKey, "cancelRender");
    }),
);

/**
 * "Try once more": a failed job goes back to the queue with its attempts reset. The worker checks
 * consent and names again before it renders, so a retry never skips a check.
 */
export const retryRender = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/showcase/renders/:id/retry",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<JobWire> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      checkId("showcaseJob", req.id);
      return moveJob(a, req.id, "queued", req.idempotencyKey, "retryRender");
    }),
);
