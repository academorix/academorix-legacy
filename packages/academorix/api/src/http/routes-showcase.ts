import type { HttpRoutes } from "./routes";

/*
 * Showcase (spec 059, services/comms/showcase) — spread into `HTTP_ROUTES`. The contract's views
 * are the wire types themselves, so nothing is narrowed here. Every endpoint answers
 * failed_precondition `showcase_module_off` while the module is off for the academy.
 */

export const SHOWCASE_ROUTES: HttpRoutes = {
  showcaseHome: {
    service: "showcase",
    endpoint: "GET /showcase/home",
    impl: (c) => () => c.enc.showcase.showcaseHome(),
  },
  showcasePieces: {
    service: "showcase",
    endpoint: "GET /showcase/pieces",
    impl: (c) => (q) => c.enc.showcase.listPieces({ cursor: q.cursor, limit: q.limit }),
  },
  showcasePiece: {
    service: "showcase",
    endpoint: "GET /showcase/pieces/:id",
    impl: (c) => (id) => c.enc.showcase.getPiece(id),
  },
  createShowcasePiece: {
    service: "showcase",
    endpoint: "POST /showcase/pieces",
    impl: (c) => (i) =>
      c.enc.showcase.createPiece({
        idempotencyKey: i.idempotencyKey,
        kind: i.kind,
        title: i.title,
        layout: i.layout ?? null,
        languages: i.languages,
      }),
  },
  updateShowcasePiece: {
    service: "showcase",
    endpoint: "PATCH /showcase/pieces/:id",
    impl: (c) => (i) => {
      const { id, ...rest } = i;
      return c.enc.showcase.updatePiece(id, rest);
    },
  },
  deleteShowcasePiece: {
    service: "showcase",
    endpoint: "DELETE /showcase/pieces/:id",
    impl: (c) => (i) => c.enc.showcase.deletePiece(i.id, { idempotencyKey: i.idempotencyKey }),
  },
  addShowcaseSource: {
    service: "showcase",
    endpoint: "POST /showcase/pieces/:id/sources",
    impl: (c) => (i) =>
      c.enc.showcase.addPieceSource(i.id, { idempotencyKey: i.idempotencyKey, fileId: i.fileId }),
  },
  removeShowcaseSource: {
    service: "showcase",
    endpoint: "DELETE /showcase/pieces/:id/sources/:sourceId",
    impl: (c) => (i) =>
      c.enc.showcase.removePieceSource(i.id, i.sourceId, { idempotencyKey: i.idempotencyKey }),
  },
  showcaseMedia: {
    service: "showcase",
    endpoint: "GET /showcase/media",
    impl: (c) => (q) =>
      c.enc.showcase.showcaseMedia({ purpose: q.purpose, cursor: q.cursor, limit: q.limit }),
  },
  renderShowcasePiece: {
    service: "showcase",
    endpoint: "POST /showcase/pieces/:id/render",
    impl: (c) => (i) => c.enc.showcase.renderPiece(i.id, { idempotencyKey: i.idempotencyKey }),
  },
  showcaseRenders: {
    service: "showcase",
    endpoint: "GET /showcase/renders",
    impl: (c) => (q) =>
      c.enc.showcase.listRenders({ state: q.state, cursor: q.cursor, limit: q.limit }),
  },
  cancelShowcaseRender: {
    service: "showcase",
    endpoint: "POST /showcase/renders/:id/cancel",
    impl: (c) => (i) => c.enc.showcase.cancelRender(i.id, { idempotencyKey: i.idempotencyKey }),
  },
  retryShowcaseRender: {
    service: "showcase",
    endpoint: "POST /showcase/renders/:id/retry",
    impl: (c) => (i) => c.enc.showcase.retryRender(i.id, { idempotencyKey: i.idempotencyKey }),
  },
  showcaseOutputs: {
    service: "showcase",
    endpoint: "GET /showcase/pieces/:id/outputs",
    impl: (c) => (pieceId) => c.enc.showcase.pieceOutputs(pieceId),
  },
  publishShowcaseRender: {
    service: "showcase",
    endpoint: "POST /showcase/renders/:id/publish",
    impl: (c) => (i) =>
      c.enc.showcase.publishRender(i.id, {
        idempotencyKey: i.idempotencyKey,
        destination: i.destination,
        scopePath: i.scopePath,
      }),
  },
  downloadShowcaseOutput: {
    service: "showcase",
    endpoint: "POST /showcase/outputs/:id/download",
    impl: (c) => (i) => c.enc.showcase.downloadOutput(i.id, { idempotencyKey: i.idempotencyKey }),
  },
};
