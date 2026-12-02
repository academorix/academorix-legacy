import { newPublicId, withTenant } from "@academorix/db";
import {
  SHOWCASE_KIND_FORMATS,
  SHOWCASE_LANGUAGES,
  SHOWCASE_LIMITS,
  isShowcaseCollageLayout,
  isShowcaseDestination,
  isShowcaseKind,
  isShowcaseLanguage,
  isShowcaseSourcePurpose,
  showcasePictureRange,
  type ShowcaseKind,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { files } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../functions/audit-publish";
import {
  assertModuleOn,
  auditScopePath,
  checkId,
  editCaller,
  editWriter,
  limitOf,
  mayPublish,
  pageOf,
  readCursor,
  type Caller,
  type Page,
} from "../functions/authz";
import { idempotencyStore } from "../../../infra/cache";
import {
  evaluatePiece,
  namedIn,
  pieceKind,
  pieceLayout,
  staffPhotoNoticeRefused,
  VIDEO_RENDERER,
  WEBSITE_ENABLED,
  type PieceEvaluation,
} from "../functions/checks";
import {
  OutputRow,
  PieceRow,
  PieceSourceRow,
  RenderJobRow,
  type PieceEntity,
  type PieceSourceEntity,
  type TextJson,
  type WordsJson,
} from "../../../database/entities/entities";
import { pid } from "../functions/ids";
import {
  familyListing,
  listedItems,
  picturePeople,
  thumbnails,
  type ListedItem,
} from "../services/media";
import { monthWire } from "../services/month";
import { getOrm } from "../../../database/orm";
import { readRoster } from "../services/roster";
import {
  athleteWire,
  pieceWire,
  type MonthWire,
  type PieceDetailWire,
  type PieceListItemWire,
  type PieceStatus,
} from "../functions/wire";

/*
 * Showcase pieces (spec 059). Every endpoint: tenant and caller from AuthData, the `showcase`
 * module flag on (`showcase_module_off`), `showcase.edit`. Writes take an Idempotency-Key and are
 * authorised before `idempotent()`. Every answer carries the piece's check as the server sees it
 * now (requirement 8.3): refusals as codes and counts, athletes as ids, never a name.
 *
 *   GET    /showcase/home                       the month's renders, the queue's counts
 *   GET    /showcase/pieces                     newest-changed first
 *   POST   /showcase/pieces                     a new draft (kind, title, layout)
 *   GET    /showcase/pieces/:id                 the piece, its check, its athletes' consent state
 *   PATCH  /showcase/pieces/:id                 words, formats, languages, destinations, athletes,
 *                                               "no athletes shown", picture order and seconds
 *   DELETE /showcase/pieces/:id                 a piece with nothing published
 *   POST   /showcase/pieces/:id/sources         add a picture from the media library (by id)
 *   DELETE /showcase/pieces/:id/sources/:sourceId
 *   GET    /showcase/media                      the media library as Showcase may read it
 */

const notFound = () => coded.notFound("showcase_piece_not_found", "piece not found");

type Em = EntityManager;

async function loadPiece(
  em: Em,
  id: string,
): Promise<{ piece: PieceEntity; sources: PieceSourceEntity[] }> {
  const piece = await em.findOne(PieceRow, { id: pid("showcasePiece", id) });
  if (!piece) throw notFound();
  const sources = await em.find(
    PieceSourceRow,
    { pieceId: piece.id },
    { orderBy: { position: "asc" } },
  );
  return { piece, sources };
}

/** The detail answer: the piece, its check now, signed thumbnails of the pictures still listed. */
export async function pieceDetail(
  a: Caller,
  piece: PieceEntity,
  sources: readonly PieceSourceEntity[],
  evaluation?: PieceEvaluation,
): Promise<PieceDetailWire> {
  const ev = evaluation ?? (await evaluatePiece(piece, sources));
  const listed = ev.listed;
  const thumbs = listed ? await thumbnails([...listed.values()]) : new Map<string, string>();
  const rendering = await withTenant(await getOrm(), a, (em) =>
    em.count(RenderJobRow, { pieceId: piece.id, state: { $in: ["queued", "rendering"] } }),
  );
  return {
    piece: pieceWire(piece, sources, thumbs, listed ? new Set(listed.keys()) : null),
    check: { ...ev.check, checkedAt: new Date().toISOString() },
    athletes: ev.athletes.map(athleteWire),
    canPublish: mayPublish(a),
    videoRenderer: VIDEO_RENDERER,
    websiteEnabled: WEBSITE_ENABLED,
    rendering: rendering > 0,
  };
}

// --- validation -----------------------------------------------------------------------------------

function text(v: unknown, max: number, what: string): string {
  if (typeof v !== "string")
    throw coded.invalidArgument("showcase_invalid_argument", `${what} must be text`);
  const t = v.trim();
  if (t.length > max)
    throw coded.invalidArgument("showcase_text_too_long", `${what}: up to ${max} characters`);
  return t;
}

function title(v: unknown): string {
  const t = text(v, SHOWCASE_LIMITS.titleChars, "The title");
  if (t === "") throw coded.invalidArgument("showcase_invalid_argument", "Give the piece a title");
  return t;
}

/** Per language: heading, line, ribbon. Only the academy's languages Showcase renders. */
function words(v: Record<string, string[]>): WordsJson {
  const out: WordsJson = {};
  for (const [lang, list] of Object.entries(v)) {
    if (!isShowcaseLanguage(lang))
      throw coded.invalidArgument("showcase_invalid_argument", "unknown language");
    if (!Array.isArray(list) || list.length > 3)
      throw coded.invalidArgument("showcase_invalid_argument", "a heading, a line and a ribbon");
    const [heading = "", line = "", ribbon = ""] = list;
    out[lang] = [
      text(heading, SHOWCASE_LIMITS.headingChars, "The heading"),
      text(line, SHOWCASE_LIMITS.lineChars, "The line"),
      text(ribbon, SHOWCASE_LIMITS.headingChars, "The ribbon"),
    ];
  }
  return out;
}

function texts(v: Record<string, string>, max: number, what: string): TextJson {
  const out: TextJson = {};
  for (const [lang, t] of Object.entries(v)) {
    if (!isShowcaseLanguage(lang))
      throw coded.invalidArgument("showcase_invalid_argument", "unknown language");
    out[lang] = text(t, max, what);
  }
  return out;
}

function kindOf(v: string): ShowcaseKind {
  if (!isShowcaseKind(v)) throw coded.invalidArgument("showcase_invalid_argument", "unknown kind");
  return v;
}

/** The words of a piece name nobody (requirement 4.3): refused with a count, never the name. */
async function assertNameFree(all: readonly string[]): Promise<void> {
  const named = namedIn(all, await readRoster());
  if (named > 0)
    throw coded.failedPrecondition(
      "showcase_refused",
      named === 1
        ? "The words name an athlete. Use team or group words instead."
        : `The words name ${named} athletes. Use team or group words instead.`,
    );
}

// --- status of a piece ------------------------------------------------------------------------

function statusOf(jobs: { state: string }[], outputs: { state: string }[]): PieceStatus {
  if (outputs.some((o) => o.state === "published")) return "published";
  if (jobs.some((j) => j.state === "queued" || j.state === "rendering")) return "rendering";
  if (outputs.some((o) => o.state === "ready")) return "ready";
  if (outputs.length > 0 && outputs.every((o) => o.state === "taken_down")) return "taken_down";
  return "draft";
}

// --- home ---------------------------------------------------------------------------------------

export interface ShowcaseHomeWire {
  month: MonthWire;
  rendering: number;
  waiting: number;
  failed: number;
  pieces: number;
  canPublish: boolean;
  videoRenderer: boolean;
  websiteEnabled: boolean;
}

export const showcaseHome = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/showcase/home" },
  async (): Promise<ShowcaseHomeWire> =>
    guard(async () => {
      const a = editCaller();
      await assertModuleOn(a);
      const counts = await withTenant(await getOrm(), a, async (em) => ({
        rendering: await em.count(RenderJobRow, { state: "rendering" }),
        waiting: await em.count(RenderJobRow, { state: "queued" }),
        failed: await em.count(RenderJobRow, {
          state: "failed",
          finishedAt: { $gte: new Date(Date.now() - 86_400_000) },
        }),
        pieces: await em.count(PieceRow, {}),
      }));
      return {
        month: await monthWire(a.tenantID),
        ...counts,
        canPublish: mayPublish(a),
        videoRenderer: VIDEO_RENDERER,
        websiteEnabled: WEBSITE_ENABLED,
      };
    }),
);

// --- list -----------------------------------------------------------------------------------------

export const listPieces = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/showcase/pieces" },
  async (req: {
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<Page<PieceListItemWire>> =>
    guard(async () => {
      const a = editCaller();
      await assertModuleOn(a);
      const cursor = readCursor(req.cursor, "showcasePiece");
      const limit = limitOf(req.limit);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          PieceRow,
          cursor
            ? {
                $or: [
                  { updatedAt: { $lt: cursor.at } },
                  { updatedAt: cursor.at, id: { $lt: pid("showcasePiece", cursor.id) } },
                ],
              }
            : {},
          { orderBy: [{ updatedAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.updatedAt, id: r.id }));
        const ids = page.rows.map((r) => r.id);
        const [jobs, outputs] = ids.length
          ? await Promise.all([
              em.find(RenderJobRow, { pieceId: { $in: ids } }),
              em.find(OutputRow, { pieceId: { $in: ids } }),
            ])
          : [[], []];
        return {
          items: page.rows.map((p) => ({
            id: p.id,
            kind: p.kind,
            title: p.title,
            formats: [...p.formats],
            destinations: [...p.destinations],
            status: statusOf(
              jobs.filter((j) => j.pieceId === p.id),
              outputs.filter((o) => o.pieceId === p.id),
            ),
            updatedAt: p.updatedAt.toISOString(),
          })),
          nextCursor: page.nextCursor,
        };
      });
    }),
);

// --- create -------------------------------------------------------------------------------------

export const createPiece = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/showcase/pieces" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    title: string;
    layout?: string | null;
    languages?: string[];
  }): Promise<PieceDetailWire> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      const kind = kindOf(req.kind);
      const name = title(req.title);
      const layout =
        kind === "collage"
          ? req.layout && isShowcaseCollageLayout(req.layout)
            ? req.layout
            : "four_squares"
          : null;
      if (req.layout && kind !== "collage")
        throw coded.invalidArgument("showcase_invalid_argument", "only a collage has a layout");
      const languages = [...new Set(req.languages ?? ["en", "ar"])];
      if (languages.length === 0 || !languages.every(isShowcaseLanguage))
        throw coded.invalidArgument(
          "showcase_invalid_argument",
          "choose English, Arabic or Russian",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createPiece",
          key: req.idempotencyKey,
        },
        async () => {
          await assertNameFree([name]);
          const now = new Date();
          const piece = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(PieceRow, {
              id: newPublicId("showcasePiece"),
              tenantId: pid("tenant", a.tenantID),
              kind,
              layout,
              title: name,
              formats: [...SHOWCASE_KIND_FORMATS[kind]],
              languages,
              destinations: ["community"],
              words: {},
              caption: {},
              altText: {},
              athleteIds: [],
              inheritedAthleteIds: [],
              noAthletesConfirmed: false,
              noAthletesBy: null,
              noAthletesAt: null,
              createdBy: pid("user", a.userID),
              updatedBy: pid("user", a.userID),
              createdAt: now,
              updatedAt: now,
              version: 1,
            });
            await em.flush();
            return row;
          });
          await recordAudit(a, a.tenantID, {
            action: "showcase_piece.created",
            scopePath: auditScopePath(a),
            target: { type: "showcase_piece", id: piece.id, label: kind },
            changes: [
              { field: "kind", after: kind, class: "internal" },
              { field: "formats", after: piece.formats.join(","), class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return pieceDetail(a, piece, []);
        },
      );
    }),
);

// --- read ---------------------------------------------------------------------------------------

export const getPiece = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/showcase/pieces/:id" },
  async ({ id }: { id: string }): Promise<PieceDetailWire> =>
    guard(async () => {
      const a = editCaller();
      await assertModuleOn(a);
      checkId("showcasePiece", id);
      const { piece, sources } = await withTenant(await getOrm(), a, (em) => loadPiece(em, id));
      return pieceDetail(a, piece, sources);
    }),
);

// --- update -------------------------------------------------------------------------------------

interface UpdatePieceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** The version the editor last read: a stale one is `aborted` (reload). */
  version: number;
  title?: string;
  layout?: string;
  formats?: string[];
  languages?: string[];
  destinations?: string[];
  words?: Record<string, string[]>;
  caption?: Record<string, string>;
  altText?: Record<string, string>;
  /** Every athlete shown: must keep each one a picture carries. */
  athleteIds?: string[];
  /** "No athletes are shown": only with nobody shown or carried. */
  noAthletesConfirmed?: boolean;
  /** The pictures' order, by source id (every source once). */
  sourceOrder?: string[];
  /** A clip scene's seconds, by source id. */
  seconds?: { sourceId: string; seconds: number }[];
}

export const updatePiece = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/showcase/pieces/:id" },
  async (req: UpdatePieceRequest): Promise<PieceDetailWire> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      checkId("showcasePiece", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updatePiece",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const roster = await readRoster();
          const out = await withTenant(orm, a, async (em) => {
            const { piece, sources } = await loadPiece(em, req.id);
            if (piece.version !== req.version)
              throw coded.aborted(
                "showcase_version_conflict",
                "This piece changed since you opened it. Reload to see the latest.",
              );
            const kind = pieceKind(piece);
            const changed: string[] = [];
            if (req.title !== undefined) {
              piece.title = title(req.title);
              changed.push("title");
            }
            if (req.layout !== undefined) {
              if (kind !== "collage" || !isShowcaseCollageLayout(req.layout))
                throw coded.invalidArgument("showcase_invalid_argument", "unknown layout");
              piece.layout = req.layout;
              changed.push("layout");
            }
            if (req.formats !== undefined) {
              const allowed: readonly string[] = SHOWCASE_KIND_FORMATS[kind];
              const f = [...new Set(req.formats)];
              if (f.length === 0 || !f.every((x) => allowed.includes(x)))
                throw coded.invalidArgument(
                  "showcase_invalid_argument",
                  "choose this kind's formats",
                );
              piece.formats = f;
              changed.push("formats");
            }
            if (req.languages !== undefined) {
              const l = [...new Set(req.languages)];
              if (l.length === 0 || !l.every(isShowcaseLanguage))
                throw coded.invalidArgument(
                  "showcase_invalid_argument",
                  "choose English, Arabic or Russian",
                );
              piece.languages = SHOWCASE_LANGUAGES.filter((x) => l.includes(x));
              changed.push("languages");
            }
            if (req.destinations !== undefined) {
              const d = [...new Set(req.destinations)];
              if (!d.every(isShowcaseDestination))
                throw coded.invalidArgument("showcase_invalid_argument", "unknown destination");
              if (d.includes("website") && !WEBSITE_ENABLED)
                throw coded.failedPrecondition(
                  "showcase_destination_off",
                  "The website's News isn't switched on. Pieces go to the academy community.",
                );
              piece.destinations = d;
              changed.push("destinations");
            }
            if (req.words !== undefined) {
              piece.words = words(req.words);
              changed.push("words");
            }
            if (req.caption !== undefined) {
              piece.caption = texts(req.caption, SHOWCASE_LIMITS.captionChars, "The caption");
              changed.push("caption");
            }
            if (req.altText !== undefined) {
              piece.altText = texts(req.altText, SHOWCASE_LIMITS.altChars, "The alt text");
              changed.push("altText");
            }
            if (req.athleteIds !== undefined) {
              const ids = [...new Set(req.athleteIds)];
              if (ids.length > SHOWCASE_LIMITS.athletes)
                throw coded.invalidArgument(
                  "showcase_invalid_argument",
                  `Up to ${SHOWCASE_LIMITS.athletes} athletes`,
                );
              for (const x of ids) checkId("athlete", x);
              if (!piece.inheritedAthleteIds.every((x) => ids.includes(x)))
                throw coded.failedPrecondition(
                  "showcase_inherited_athlete",
                  "Someone a picture carries can't be taken off the piece. Remove the picture instead.",
                );
              if (!roster.ok || !ids.every((x) => roster.facts.has(x)))
                throw coded.notFound("showcase_athlete_not_found", "athlete not found");
              piece.athleteIds = ids;
              if (ids.length > 0) {
                piece.noAthletesConfirmed = false;
                piece.noAthletesBy = null;
                piece.noAthletesAt = null;
              }
              changed.push("athletes");
            }
            if (req.noAthletesConfirmed !== undefined) {
              if (req.noAthletesConfirmed) {
                if (piece.athleteIds.length > 0 || piece.inheritedAthleteIds.length > 0)
                  throw coded.failedPrecondition(
                    "showcase_refused",
                    "Someone is shown in this piece, so it can't be marked as showing nobody.",
                  );
                piece.noAthletesConfirmed = true;
                piece.noAthletesBy = pid("user", a.userID);
                piece.noAthletesAt = new Date();
              } else {
                piece.noAthletesConfirmed = false;
                piece.noAthletesBy = null;
                piece.noAthletesAt = null;
              }
              changed.push("noAthletesConfirmed");
            }
            if (req.sourceOrder !== undefined) {
              const order = req.sourceOrder;
              if (
                order.length !== sources.length ||
                new Set(order).size !== order.length ||
                !sources.every((s) => order.includes(s.id))
              )
                throw coded.invalidArgument("showcase_invalid_argument", "name every picture once");
              // Two passes: positions are unique only per piece through this update.
              for (const s of sources) s.position = order.indexOf(s.id);
              changed.push("order");
            }
            if (req.seconds !== undefined) {
              if (kind !== "clip")
                throw coded.invalidArgument("showcase_invalid_argument", "only a clip has scenes");
              for (const x of req.seconds) {
                const s = sources.find((y) => y.id === x.sourceId);
                if (!s) throw coded.notFound("showcase_source_not_found", "picture not found");
                if (
                  !Number.isInteger(x.seconds) ||
                  x.seconds < SHOWCASE_LIMITS.sceneSecondsMin ||
                  x.seconds > SHOWCASE_LIMITS.sceneSecondsMax
                )
                  throw coded.invalidArgument(
                    "showcase_invalid_argument",
                    `A scene lasts ${SHOWCASE_LIMITS.sceneSecondsMin} to ${SHOWCASE_LIMITS.sceneSecondsMax} seconds`,
                  );
                s.seconds = x.seconds;
              }
              const total = sources.reduce((n, s) => n + (s.seconds ?? 3), 0);
              if (total > SHOWCASE_LIMITS.clipSeconds)
                throw coded.invalidArgument(
                  "showcase_invalid_argument",
                  `A clip lasts up to ${SHOWCASE_LIMITS.clipSeconds} seconds`,
                );
              changed.push("seconds");
            }
            const named = namedIn(
              [
                piece.title,
                ...Object.values(piece.words).flatMap((w) => w ?? []),
                ...Object.values(piece.caption).map((t) => t ?? ""),
                ...Object.values(piece.altText).map((t) => t ?? ""),
              ],
              roster,
            );
            if (named > 0)
              throw coded.failedPrecondition(
                "showcase_refused",
                named === 1
                  ? "The words name an athlete. Use team or group words instead."
                  : `The words name ${named} athletes. Use team or group words instead.`,
              );
            piece.updatedAt = new Date();
            piece.updatedBy = pid("user", a.userID);
            piece.version += 1;
            await em.flush();
            return { piece, sources, changed };
          });
          if (out.changed.length > 0)
            await recordAudit(a, a.tenantID, {
              action: "showcase_piece.updated",
              scopePath: auditScopePath(a),
              target: { type: "showcase_piece", id: out.piece.id, label: out.piece.kind },
              // What changed, by field name; never the words themselves.
              changes: [
                { field: "fields", after: out.changed.join(","), class: "internal" },
                { field: "athletes", after: out.piece.athleteIds.length, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return pieceDetail(a, out.piece, out.sources);
        },
      );
    }),
);

// --- delete -------------------------------------------------------------------------------------

export const deletePiece = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/showcase/pieces/:id" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ deleted: true }> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      checkId("showcasePiece", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "deletePiece",
          key: req.idempotencyKey,
        },
        async () => {
          const removed = await withTenant(await getOrm(), a, async (em) => {
            const { piece } = await loadPiece(em, req.id);
            const live = await em.count(OutputRow, { pieceId: piece.id, state: "published" });
            if (live > 0)
              throw coded.failedPrecondition(
                "showcase_already_published",
                "This piece is published. It comes down with its community post.",
              );
            const rendering = await em.count(RenderJobRow, {
              pieceId: piece.id,
              state: { $in: ["queued", "rendering"] },
            });
            if (rendering > 0)
              throw coded.failedPrecondition(
                "showcase_piece_rendering",
                "Wait for its renders to finish, or cancel them first.",
              );
            const outputs = await em.find(OutputRow, { pieceId: piece.id });
            await em.nativeDelete(PieceRow, { id: piece.id });
            return {
              piece,
              outputIds: outputs.filter((o) => o.state !== "taken_down").map((o) => o.id),
            };
          });
          // Its unpublished files go now (they were never anywhere else).
          for (const outputId of removed.outputIds)
            await files.removeOwnedFiles({ ownerId: outputId, purpose: "showcase_output" });
          await recordAudit(a, a.tenantID, {
            action: "showcase_piece.deleted",
            scopePath: auditScopePath(a),
            target: { type: "showcase_piece", id: removed.piece.id, label: removed.piece.kind },
            changes: [{ field: "outputs", after: removed.outputIds.length, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { deleted: true as const };
        },
      );
    }),
);

// --- pictures -----------------------------------------------------------------------------------

/** The athletes the piece's pictures carry now, and the explicit additions kept. */
async function reinherit(
  piece: PieceEntity,
  keep: readonly ListedItem[],
): Promise<{ inherited: string[]; shown: string[] }> {
  const added = piece.athleteIds.filter((x) => !piece.inheritedAthleteIds.includes(x));
  const people = await picturePeople(keep);
  const inherited = [...new Set([...people.values()].flatMap((x) => x.athleteIds))];
  return { inherited, shown: [...new Set([...added, ...inherited])] };
}

export const addPieceSource = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/showcase/pieces/:id/sources",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    /** A media library item's file id (as `GET /showcase/media` lists it). */
    fileId: string;
  }): Promise<PieceDetailWire> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      checkId("showcasePiece", req.id);
      checkId("file", req.fileId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addPieceSource",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { piece, sources } = await withTenant(orm, a, (em) => loadPiece(em, req.id));
          const range = showcasePictureRange(pieceKind(piece), pieceLayout(piece));
          if (sources.length >= Math.min(range.max, SHOWCASE_LIMITS.sources))
            throw coded.failedPrecondition("showcase_piece_full", `Up to ${range.max} pictures`);
          if (sources.some((s) => s.fileId === req.fileId)) return pieceDetail(a, piece, sources);
          // The library's own answer, now: listed (consent, take-down) and of a Showcase purpose.
          // A staff photo waiting for its notice acknowledgement is never added (ACA-683 #8b).
          const { listed, noticePending } = await familyListing([
            ...sources.map((s) => s.fileId),
            req.fileId,
          ]);
          if (noticePending.has(req.fileId)) throw staffPhotoNoticeRefused();
          const item = listed?.get(req.fileId);
          if (!item) throw coded.notFound("showcase_source_not_found", "picture not found");
          if (!isShowcaseSourcePurpose(item.purpose))
            throw coded.failedPrecondition(
              "showcase_source_not_allowed",
              "Showcase uses community, goal and staff photos only",
            );
          const keep = [
            ...sources
              .map((s) => listed?.get(s.fileId))
              .filter((i): i is ListedItem => i !== undefined),
            item,
          ];
          const { inherited, shown } = await reinherit(piece, keep);
          const out = await withTenant(orm, a, async (em) => {
            const cur = await loadPiece(em, req.id);
            if (cur.piece.version !== piece.version)
              throw coded.aborted(
                "showcase_version_conflict",
                "This piece changed since you opened it. Reload to see the latest.",
              );
            const row = em.create(PieceSourceRow, {
              id: newPublicId("showcaseSource"),
              tenantId: pid("tenant", a.tenantID),
              pieceId: cur.piece.id,
              fileId: pid("file", item.fileId),
              purpose: item.purpose,
              ownerId: item.ownerId,
              position: cur.sources.length,
              seconds: cur.piece.kind === "clip" ? 3 : null,
              addedBy: pid("user", a.userID),
              addedAt: new Date(),
              takenDownAt: null,
            });
            cur.piece.inheritedAthleteIds = inherited;
            cur.piece.athleteIds = shown;
            if (shown.length > 0) {
              cur.piece.noAthletesConfirmed = false;
              cur.piece.noAthletesBy = null;
              cur.piece.noAthletesAt = null;
            }
            cur.piece.updatedAt = new Date();
            cur.piece.updatedBy = pid("user", a.userID);
            cur.piece.version += 1;
            await em.flush();
            return { piece: cur.piece, sources: [...cur.sources, row] };
          });
          await recordAudit(a, a.tenantID, {
            action: "showcase_piece.updated",
            scopePath: auditScopePath(a),
            target: { type: "showcase_piece", id: out.piece.id, label: out.piece.kind },
            changes: [
              { field: "pictureAdded", after: item.purpose, class: "internal" },
              { field: "pictures", after: out.sources.length, class: "internal" },
              { field: "athletes", after: out.piece.athleteIds.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return pieceDetail(a, out.piece, out.sources);
        },
      );
    }),
);

export const removePieceSource = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/showcase/pieces/:id/sources/:sourceId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    sourceId: string;
  }): Promise<PieceDetailWire> =>
    guard(async () => {
      const a = editWriter();
      await assertModuleOn(a);
      checkId("showcasePiece", req.id);
      checkId("showcaseSource", req.sourceId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removePieceSource",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { piece, sources } = await withTenant(orm, a, (em) => loadPiece(em, req.id));
          const gone = sources.find((s) => s.id === req.sourceId);
          if (!gone) throw coded.notFound("showcase_source_not_found", "picture not found");
          const rest = sources.filter((s) => s.id !== req.sourceId);
          const listed = await listedItems(rest.map((s) => s.fileId));
          const keep = rest
            .map((s) => listed?.get(s.fileId))
            .filter((i): i is ListedItem => i !== undefined);
          const { inherited, shown } = await reinherit(piece, keep);
          const out = await withTenant(orm, a, async (em) => {
            const cur = await loadPiece(em, req.id);
            await em.nativeDelete(PieceSourceRow, { id: pid("showcaseSource", req.sourceId) });
            const left = cur.sources.filter((s) => s.id !== req.sourceId);
            left.forEach((s, i) => {
              s.position = i;
            });
            cur.piece.inheritedAthleteIds = inherited;
            cur.piece.athleteIds = shown;
            cur.piece.updatedAt = new Date();
            cur.piece.updatedBy = pid("user", a.userID);
            cur.piece.version += 1;
            await em.flush();
            return { piece: cur.piece, sources: left };
          });
          await recordAudit(a, a.tenantID, {
            action: "showcase_piece.updated",
            scopePath: auditScopePath(a),
            target: { type: "showcase_piece", id: out.piece.id, label: out.piece.kind },
            changes: [
              { field: "pictureRemoved", after: gone.purpose, class: "internal" },
              { field: "pictures", after: out.sources.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return pieceDetail(a, out.piece, out.sources);
        },
      );
    }),
);

// --- the library as Showcase reads it ---------------------------------------------------------

export interface ShowcaseMediaItemWire {
  id: string;
  purpose: string;
  uploadedAt: string;
  thumbnailUrl: string;
  previewUrl: string;
  expiresAt: string;
}

/**
 * The media library for `showcase.edit` (requirement 7.2): the same items the library lists,
 * through the same consent checks, without `media.manage` and with no take-down.
 */
export const showcaseMedia = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/showcase/media" },
  async (req: {
    purpose?: Query<string>;
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<Page<ShowcaseMediaItemWire>> =>
    guard(async () => {
      const a = editCaller();
      await assertModuleOn(a);
      if (req.purpose !== undefined && !isShowcaseSourcePurpose(req.purpose))
        throw coded.invalidArgument("showcase_invalid_argument", "unknown kind of photo");
      const r = await files.showcaseLibrary({
        purpose: req.purpose,
        cursor: req.cursor,
        limit: req.limit,
      });
      return {
        items: r.items.map((i) => ({
          id: i.id,
          purpose: i.purpose,
          uploadedAt: i.uploadedAt,
          thumbnailUrl: i.thumbnailUrl,
          previewUrl: i.previewUrl,
          expiresAt: i.expiresAt,
        })),
        nextCursor: r.nextCursor,
      };
    }),
);

export { loadPiece };
