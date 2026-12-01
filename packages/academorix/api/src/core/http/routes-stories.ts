/**
 * Auto stories (plan ai-full-scope §17): the story draft approval queue (services/academorix/insights/assistant
 * stories/api.ts). Spread into `HTTP_ROUTES` (routes.ts); the wire cast is checked by
 * `routes-stories.fit.ts`.
 */
import type { HttpRoutes } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const STORIES_ROUTES: HttpRoutes = {
  storyDrafts: {
    service: "assistant",
    endpoint: "GET /assistant/stories/drafts",
    impl: (c) => (q) =>
      wire(
        c.enc.assistant.storyDrafts({
          ...(q?.status ? { status: q.status } : {}),
          ...(q?.fixtureId ? { fixtureId: q.fixtureId } : {}),
        }),
      ),
  },
  createStoryDraft: {
    service: "assistant",
    endpoint: "POST /assistant/stories/drafts",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.createStoryDraft({
          idempotencyKey: i.idempotencyKey,
          trigger: i.trigger,
          teamId: i.teamId,
          ...(i.athleteIds ? { athleteIds: [...i.athleteIds] } : {}),
          ...(i.media
            ? { media: i.media.map((m) => ({ fileId: m.fileId, athleteIds: [...m.athleteIds] })) }
            : {}),
          ...(i.result != null ? { result: i.result } : {}),
          ...(i.label != null ? { label: i.label } : {}),
          ...(i.drillId != null ? { drillId: i.drillId } : {}),
          ...(i.fixtureId != null ? { fixtureId: i.fixtureId } : {}),
          ...(i.audience ? { audience: i.audience } : {}),
          ...(i.saveToHighlights != null ? { saveToHighlights: i.saveToHighlights } : {}),
        }),
      ),
  },
  editStoryDraft: {
    service: "assistant",
    endpoint: "PATCH /assistant/stories/drafts/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.editStoryDraft(i.id, {
          idempotencyKey: i.idempotencyKey,
          ...(i.captions ? { captions: { ...i.captions } } : {}),
          ...(i.audience ? { audience: i.audience } : {}),
          ...(i.saveToHighlights != null ? { saveToHighlights: i.saveToHighlights } : {}),
        }),
      ),
  },
  approveStoryDraft: {
    service: "assistant",
    endpoint: "POST /assistant/stories/drafts/:id/approve",
    impl: (c) => (i) =>
      wire(c.enc.assistant.approveStoryDraft(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  discardStoryDraft: {
    service: "assistant",
    endpoint: "POST /assistant/stories/drafts/:id/discard",
    impl: (c) => (i) =>
      wire(c.enc.assistant.discardStoryDraft(i.id, { idempotencyKey: i.idempotencyKey })),
  },
};
