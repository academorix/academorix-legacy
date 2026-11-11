/**
 * Record identity + Activity (spec 056 §14, §16) — services/platform/activity: display ids, QR tokens,
 * comments, reactions, mentionable people.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const ACTIVITY_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  appPing: {
    service: "activity",
    endpoint: "POST /activity/app-ping",
    impl: (c) => (surface) => wire(c.enc.activity.appPing({ surface })),
  },
  recordRefs: {
    service: "activity",
    endpoint: "PUT /records/refs",
    impl: (c) => async (ids) =>
      ids.length ? wire((await c.enc.activity.recordRefs({ publicIds: [...ids] })).refs) : [],
  },
  resolveRecordRef: {
    service: "activity",
    endpoint: "GET /records/refs/:displayId",
    impl: (c) => (displayId) => wire(c.enc.activity.resolveRecordRef(displayId)),
  },
  recordQrTokens: {
    service: "activity",
    endpoint: "GET /records/qr-tokens",
    impl: (c) => async (publicId) =>
      wire((await c.enc.activity.recordQrTokens({ publicId })).tokens),
  },
  issueRecordQr: {
    service: "activity",
    endpoint: "POST /records/qr-tokens",
    impl: (c) => (i) =>
      wire(
        c.enc.activity.issueRecordQr({ idempotencyKey: i.idempotencyKey, publicId: i.publicId }),
      ),
  },
  revokeRecordQr: {
    service: "activity",
    endpoint: "PUT /records/qr-tokens/:id/revoke",
    impl: (c) => (i) =>
      wire(c.enc.activity.revokeRecordQr(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  resolveRecordQr: {
    service: "activity",
    endpoint: "POST /records/qr-resolve",
    impl: (c) => (token) => wire(c.enc.activity.resolveRecordQr({ token })),
  },
  recordActivity: {
    service: "activity",
    endpoint: "GET /activity/records/:entityType/:entityId",
    impl: (c) => (i) =>
      wire(
        c.enc.activity.recordActivity(i.entityType, i.entityId, {
          ...(i.cursor ? { cursor: i.cursor } : {}),
          ...(i.limit ? { limit: i.limit } : {}),
        }),
      ),
  },
  addActivityComment: {
    service: "activity",
    endpoint: "POST /activity/records/:entityType/:entityId/comments",
    impl: (c) => (i) =>
      wire(
        c.enc.activity.addComment(i.entityType, i.entityId, {
          idempotencyKey: i.idempotencyKey,
          body: i.body,
          ...(i.parentId ? { parentId: i.parentId } : {}),
          ...(i.attachments?.length ? { attachments: [...i.attachments] } : {}),
          ...(i.anchor ? { anchor: { ...i.anchor } } : {}),
        }),
      ),
  },
  editActivityComment: {
    service: "activity",
    endpoint: "PATCH /activity/comments/:id",
    impl: (c) => (i) =>
      wire(c.enc.activity.editComment(i.id, { idempotencyKey: i.idempotencyKey, body: i.body })),
  },
  setActivityCommentState: {
    service: "activity",
    endpoint: "PUT /activity/comments/:id/state",
    impl: (c) => (i) =>
      wire(
        c.enc.activity.setCommentState(i.id, {
          idempotencyKey: i.idempotencyKey,
          action: i.action,
        }),
      ),
  },
  setActivityReaction: {
    service: "activity",
    endpoint: "PUT /activity/comments/:id/reactions",
    impl: (c) => (i) =>
      wire(
        c.enc.activity.setReaction(i.id, {
          idempotencyKey: i.idempotencyKey,
          emoji: i.emoji,
          on: i.on,
        }),
      ),
  },
  activityMentionable: {
    service: "activity",
    endpoint: "GET /activity/mentionable",
    impl: (c) => async (record) =>
      wire(
        (
          await c.enc.activity.mentionable(
            record ? { entityType: record.entityType, entityId: record.entityId } : {},
          )
        ).people,
      ),
  },
};
