import { withTenant } from "@academorix/db";
import {
  isShowcaseDestination,
  isShowcaseFormat,
  showcaseDownloadAllowed,
  showcaseOutputName,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { loadPiece } from "./api-pieces";
import { recordAudit } from "../functions/audit-publish";
import {
  assertModuleOn,
  auditScopePath,
  checkId,
  editCaller,
  mayPublish,
  publishCaller,
} from "../functions/authz";
import { idempotencyStore } from "../../../infra/cache";
import {
  evaluatePiece,
  namedIn,
  staffPhotoNoticeRefused,
  WEBSITE_ENABLED,
} from "../functions/checks";
import { OutputRow, OutputSourceRow, RenderJobRow } from "../../../database/entities/entities";
import { pid } from "../functions/ids";
import {
  copyForCommunity,
  familyListing,
  listedItems,
  outputUrl,
  postToCommunity,
} from "../services/media";
import { getOrm } from "../../../database/orm";
import { readRoster } from "../services/roster";
import { audienceFits, noticeBlocks, outputShowable } from "../functions/rules";
import { jobWire, outputWire, type JobWire, type OutputWire } from "../functions/wire";

/*
 * Outputs (spec 059 requirements 3 and 5). Every read checks again (3.3): each output's pictures
 * must still be listed by the media library and each athlete it shows must still have the consent
 * its format and destination need, else it is signed for nobody. Publishing (`showcase.publish`,
 * owners and admins) checks everything again at that moment (3.4) and goes through the academy
 * community's own gates as a post by the Publisher; the post's audience is never wider than any
 * picture's own. Never a social channel, never a public link (3.5). Only an output with nobody in
 * it may be downloaded (SC-5), and every download is audited.
 *
 *   GET  /showcase/pieces/:id/outputs      the piece's renders and their files
 *   POST /showcase/renders/:id/publish     publish a finished render to the community
 *   POST /showcase/outputs/:id/download    a 5-minute link to a file with nobody in it
 */

const outputNotFound = () => coded.notFound("showcase_output_not_found", "output not found");

export interface PieceOutputsWire {
  renders: { job: JobWire; outputs: OutputWire[] }[];
  canPublish: boolean;
  websiteEnabled: boolean;
  /** Per language the piece renders in: is its alt text written (required to publish). */
  altTextReady: Record<string, boolean>;
}

export const pieceOutputs = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/showcase/pieces/:id/outputs",
  },
  async ({ id }: { id: string }): Promise<PieceOutputsWire> =>
    guard(async () => {
      const a = editCaller();
      await assertModuleOn(a);
      checkId("showcasePiece", id);
      const orm = await getOrm();
      const { piece, jobs, outputs, carried } = await withTenant(orm, a, async (em) => {
        const found = await loadPiece(em, id);
        const js = await em.find(
          RenderJobRow,
          { pieceId: found.piece.id },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: 100 },
        );
        const os = await em.find(
          OutputRow,
          { pieceId: found.piece.id },
          { orderBy: [{ createdAt: "desc" }, { slide: "asc" }] },
        );
        const cs = os.length
          ? await em.find(OutputSourceRow, { outputId: { $in: os.map((x) => x.id) } })
          : [];
        return { piece: found.piece, jobs: js, outputs: os, carried: cs };
      });
      const fileIds = carried.filter((c) => c.kind === "file").map((c) => c.refId);
      const [listedMap, roster] = await Promise.all([listedItems(fileIds), readRoster()]);
      const listed = listedMap ? new Set(listedMap.keys()) : null;
      const signed = new Map<string, string | null>();
      for (const o of outputs) {
        const mine = carried.filter((c) => c.outputId === o.id);
        const ok = o.fileId && outputShowable(o, mine, listed, roster);
        signed.set(o.id, ok && o.fileId ? ((await outputUrl(o.fileId, o.id))?.url ?? null) : null);
      }
      return {
        renders: jobs.map((j) => ({
          job: jobWire(j, piece),
          outputs: outputs
            .filter((o) => o.jobId === j.id)
            .map((o) => outputWire(o, signed.get(o.id) ?? null)),
        })),
        canPublish: mayPublish(a),
        websiteEnabled: WEBSITE_ENABLED,
        altTextReady: Object.fromEntries(
          piece.languages.map((l) => [l, (piece.altText[l] ?? "").trim() !== ""]),
        ),
      };
    }),
);

export const publishRender = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/showcase/renders/:id/publish",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    /** `community` (the website's News stays off until the owner rules, SC-6). */
    destination: string;
    /** The audience node: a team, a branch or the academy (checked by the community too). */
    scopePath: string;
  }): Promise<{ outputs: OutputWire[] }> =>
    guard(async () => {
      const a = publishCaller();
      await assertModuleOn(a);
      checkId("showcaseJob", req.id);
      if (!isShowcaseDestination(req.destination))
        throw coded.invalidArgument("showcase_invalid_argument", "unknown destination");
      if (req.destination !== "community")
        throw coded.failedPrecondition(
          "showcase_destination_off",
          "The website's News isn't switched on. Pieces go to the academy community.",
        );
      if (typeof req.scopePath !== "string" || req.scopePath.trim() === "")
        throw coded.invalidArgument("showcase_invalid_argument", "choose who sees it");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishRender",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { job, piece, sources, outputs, carried } = await withTenant(orm, a, async (em) => {
            const j = await em.findOne(RenderJobRow, { id: pid("showcaseJob", req.id) });
            if (!j) throw coded.notFound("showcase_job_not_found", "render not found");
            const found = await loadPiece(em, j.pieceId);
            const os = await em.find(OutputRow, { jobId: j.id }, { orderBy: { slide: "asc" } });
            const cs = os.length
              ? await em.find(OutputSourceRow, { outputId: { $in: os.map((x) => x.id) } })
              : [];
            return { job: j, piece: found.piece, sources: found.sources, outputs: os, carried: cs };
          });
          if (job.state !== "done" || outputs.length === 0)
            throw coded.failedPrecondition(
              "showcase_output_not_ready",
              "This render isn't finished",
            );
          if (outputs.some((o) => o.state === "taken_down"))
            throw coded.failedPrecondition(
              "showcase_output_taken_down",
              "This render was taken down. Make a new one.",
            );
          if (outputs.some((o) => o.state === "published"))
            throw coded.failedPrecondition(
              "showcase_already_published",
              "This render is already published",
            );
          const alt = (piece.altText[job.language] ?? "").trim();
          const ev = await evaluatePiece(piece, sources, undefined, {
            altTextMissing: alt === "",
            destinations: ["community"],
          });
          // A staff photo waiting for its notice acknowledgement (ACA-683 promotion #8b), in the
          // piece now or in the files of a render made before: never posted to families. The
          // files' own pictures are asked too, so an output made from a picture since removed
          // from the piece can't slip past (outputShowable below refuses it as unlisted anyway).
          const carriedFiles = carried.filter((c) => c.kind === "file").map((c) => c.refId);
          const extra = carriedFiles.filter((id) => !sources.some((s) => s.fileId === id));
          const pending =
            extra.length > 0
              ? new Set([...ev.noticePending, ...(await familyListing(extra)).noticePending])
              : ev.noticePending;
          if (noticeBlocks([...sources.map((s) => s.fileId), ...carriedFiles], pending))
            throw staffPhotoNoticeRefused();
          if (!ev.check.ok) {
            const n = ev.check.refusals.reduce((s, r) => s + r.count, 0);
            throw ev.check.refusals.some((r) => r.code === "alt_text_missing") && n === 1
              ? coded.failedPrecondition(
                  "showcase_alt_text_required",
                  "Describe the picture first: alt text is required before publishing.",
                )
              : coded.failedPrecondition(
                  "showcase_refused",
                  `This piece can't go out now: ${Math.max(n, 1)} checks fail. Open the piece to see them.`,
                );
          }
          // What the files carry must still stand too (their own pictures and athletes).
          const listed = ev.listed ? new Set(ev.listed.keys()) : null;
          for (const o of outputs)
            if (
              !outputShowable(
                o,
                carried.filter((c) => c.outputId === o.id),
                listed,
                ev.roster,
                "community",
              )
            )
              throw coded.failedPrecondition(
                "showcase_refused",
                "Someone in this render can no longer be shown. Make a new one.",
              );
          if (!audienceFits(req.scopePath, ev.audiences))
            throw coded.failedPrecondition(
              "showcase_refused",
              "A picture in this piece belongs to a smaller audience. Choose that team or group.",
            );
          const caption = (piece.caption[job.language] ?? "").trim();
          if (namedIn([caption, alt], ev.roster) > 0)
            throw coded.failedPrecondition("showcase_refused", "The words name an athlete.");
          // The community copies (uploaded as the Publisher, remembering their source output).
          const copies: string[] = [];
          for (const o of outputs)
            if (o.fileId) copies.push(await copyForCommunity(o.fileId, o.id));
          const athleteIds = [
            ...new Set(carried.filter((c) => c.kind === "athlete").map((c) => c.refId)),
          ];
          const post = await postToCommunity({
            idempotencyKey: `${req.idempotencyKey}:post`,
            scopePath: req.scopePath,
            body: caption,
            fileIds: copies,
            athleteIds,
            noAthletesConfirmed: athleteIds.length === 0,
          });
          const now = new Date();
          const published = await withTenant(orm, a, async (em) => {
            const rows = await em.find(OutputRow, { jobId: job.id });
            for (const o of rows) {
              if (o.state !== "ready") continue;
              o.state = "published";
              o.destination = "community";
              o.publishedAt = now;
              o.publishedBy = pid("user", a.userID);
              o.communityPostId = post.postId;
              o.updatedAt = now;
              o.version += 1;
            }
            await em.flush();
            return rows;
          });
          await recordAudit(a, a.tenantID, {
            action: "showcase_output.published",
            scopePath: req.scopePath,
            target: { type: "showcase_output", id: job.id, label: job.format },
            changes: [
              { field: "destination", after: "community", class: "internal" },
              { field: "files", after: published.length, class: "internal" },
              { field: "athletes", after: athleteIds.length, class: "internal" },
              { field: "communityPost", after: post.postId, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { outputs: published.map((o) => outputWire(o, null)) };
        },
      );
    }),
);

export const downloadOutput = api(
  {
    expose: true,
    auth: true,
    sensitive: true,
    method: "POST",
    path: "/showcase/outputs/:id/download",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ url: string; expiresAt: string; name: string }> =>
    guard(async () => {
      const a = publishCaller();
      await assertModuleOn(a);
      checkId("showcaseOutput", req.id);
      const orm = await getOrm();
      const { o, carried } = await withTenant(orm, a, async (em) => {
        const row = await em.findOne(OutputRow, { id: pid("showcaseOutput", req.id) });
        if (!row) throw outputNotFound();
        return { o: row, carried: await em.find(OutputSourceRow, { outputId: row.id }) };
      });
      if (
        !showcaseDownloadAllowed({
          athleteCount: o.athleteCount,
          noAthletesConfirmed: o.noAthletesConfirmed,
        })
      )
        throw coded.failedPrecondition(
          "showcase_download_refused",
          "A piece that shows athletes can't be downloaded. Publish it to the community instead.",
        );
      const fileIds = carried.filter((c) => c.kind === "file").map((c) => c.refId);
      const [listedMap, roster] = await Promise.all([listedItems(fileIds), readRoster()]);
      if (
        !o.fileId ||
        !outputShowable(o, carried, listedMap ? new Set(listedMap.keys()) : null, roster)
      )
        throw outputNotFound();
      const signed = await outputUrl(o.fileId, o.id);
      if (!signed) throw outputNotFound();
      const ext = o.mime === "video/mp4" ? "mp4" : o.mime === "image/webp" ? "webp" : "png";
      const format = isShowcaseFormat(o.format) ? o.format : "collage";
      await recordAudit(a, a.tenantID, {
        action: "showcase_output.downloaded",
        scopePath: auditScopePath(a),
        target: { type: "showcase_output", id: o.id, label: o.format },
        changes: [
          { field: "format", after: o.format, class: "internal" },
          { field: "language", after: o.language, class: "internal" },
        ],
        idempotencyKey: req.idempotencyKey,
      });
      return { ...signed, name: showcaseOutputName(o.id, format, ext) };
    }),
);
