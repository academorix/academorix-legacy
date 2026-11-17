/**
 * Wearables (Footbar) routes written by hand: the ones that map or join more than one field
 * (`confirmFootbarConnect`, `wearableSession`, `eptsTimeline`, `footbarIntegration`). The rest of
 * the part is generated into routes-wearables.ts from tools/scripts/data/contract-parts/wearables.json.
 * `teamLoad` / `eventLoad` (the same service) live in routes-competition.ts.
 *
 * Tokens never reach a client: connect returns the authorize URL (PKCE + state held by the
 * backend), and every read is a view without tokens. The wire cast is made honest by
 * `services/lib/contracts-wearables.test.ts`.
 */
import type { AcademorixClient } from "../client";
import type {
  EptsTimelineView,
  FootbarIntegrationOverview,
  WearableConnectionView,
  WearableSessionDetail,
} from "../wearables";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

/**
 * The backend also has a `failed` timeline (Footbar refused / the job gave up); the contract
 * has no such state, so screens see "no timeline" and can quote again.
 */
const timeline = (t: { status: string } | null): EptsTimelineView | null =>
  t && t.status !== "failed" ? (t as unknown as EptsTimelineView) : null;

export const WEARABLES_CUSTOM_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  confirmFootbarConnect: {
    service: "wearables",
    endpoint: "POST /wearables/footbar/confirm",
    impl: (c) => async (i) => {
      // Read-only on the backend (the callback did the exchange): no idempotency key to send.
      const { outcome: _outcome, ...view } = await c.enc.wearables.confirmFootbarConnect({
        athleteId: i.athleteId,
        state: i.state,
      });
      return wire<WearableConnectionView>(view);
    },
  },
  wearableSession: {
    service: "wearables",
    endpoint: "GET /wearables/sessions/:id",
    impl: (c) => async (id) => {
      const d = await c.enc.wearables.wearableSession(id);
      return wire<WearableSessionDetail>({
        id: d.id,
        athleteId: d.athleteId,
        provider: d.provider,
        externalId: d.externalId,
        title: d.title,
        activity: d.activity,
        position: d.position,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        metrics: d.metrics,
        match: d.match,
        importedAt: d.importedAt,
        athleteName: d.athleteName,
        matchedEvent: d.matchedEvent,
        matchLabel: d.matchLabel,
        epts: timeline(d.epts),
        canFetchEpts: d.canFetchEpts,
        eptsBlockedReason: d.eptsBlockedReason,
      });
    },
  },
  eptsTimeline: {
    service: "wearables",
    endpoint: "GET /wearables/epts/timeline/:wearableSessionId",
    impl: (c) => async (wearableSessionId) =>
      timeline((await c.enc.wearables.eptsTimeline(wearableSessionId)).timeline),
  },
  footbarIntegration: {
    service: "wearables",
    endpoint: "GET /wearables/footbar-integration",
    impl: (c) => async () => {
      const [{ sandbox: _sandbox, ...o }, queue] = await Promise.all([
        c.enc.wearables.footbarIntegration(),
        // Card suggestions from measured data live in development's suggestion queue.
        c.enc.development.pbSuggestions({ status: "pending" }),
      ]);
      const pendingSuggestions = queue.suggestions.filter((s) => s.source === "wearable").length;
      return wire<FootbarIntegrationOverview>({ ...o, pendingSuggestions });
    },
  },
};
