/**
 * Wearables (Footbar) routes — connection status / connect / confirm / disconnect, imported
 * sessions, paid EPTS timelines and the Settings → Integrations overview. `teamLoad` /
 * `eventLoad` (the same service) live in routes-competition.ts.
 *
 * Tokens never reach a client: connect returns the authorize URL (PKCE + state held by the
 * backend), and every read is a view without tokens. The wire cast is made honest by
 * `services/platform/service-kit/contracts-wearables.test.ts`.
 */
import type { AcademorixClient } from "../client";
import type {
  EptsTimelineView,
  FootbarIntegrationOverview,
  WearableConnectionView,
  WearableSessionDetail,
  WearableSessionRow,
} from "../coaching/wearables";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

/**
 * The backend also has a `failed` timeline (Footbar refused / the job gave up); the contract
 * has no such state, so screens see "no timeline" and can quote again.
 */
const timeline = (t: { status: string } | null): EptsTimelineView | null =>
  t && t.status !== "failed" ? (t as unknown as EptsTimelineView) : null;

export const WEARABLES_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  footbarStatus: {
    service: "wearables",
    endpoint: "GET /wearables/footbar/status/:athleteId",
    impl: (c) => (athleteId) =>
      wire<WearableConnectionView>(c.enc.wearables.footbarStatus(athleteId)),
  },
  connectFootbar: {
    service: "wearables",
    endpoint: "POST /wearables/footbar/connect",
    impl: (c) => (i) =>
      wire(
        c.enc.wearables.connectFootbar({
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          consent: i.consent,
          shownTextVersion: i.shownTextVersion ?? null,
        }),
      ),
  },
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
  disconnectFootbar: {
    service: "wearables",
    endpoint: "POST /wearables/footbar/disconnect",
    impl: (c) => (i) =>
      wire(
        c.enc.wearables.disconnectFootbar({
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          keepImported: i.keepImported,
        }),
      ),
  },
  wearableSessions: {
    service: "wearables",
    endpoint: "GET /wearables/sessions",
    impl: (c) => async (q) =>
      (
        await wire<{ sessions: WearableSessionRow[] }>(
          c.enc.wearables.wearableSessions({
            ...(q.athleteId ? { athleteId: q.athleteId } : {}),
            ...(q.teamId ? { teamId: q.teamId } : {}),
            ...(q.from ? { from: q.from } : {}),
            ...(q.to ? { to: q.to } : {}),
          }),
        )
      ).sessions,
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
  quoteEpts: {
    service: "wearables",
    endpoint: "POST /wearables/epts/quote",
    impl: (c) => (wearableSessionId) => wire(c.enc.wearables.quoteEpts({ wearableSessionId })),
  },
  fetchEpts: {
    service: "wearables",
    endpoint: "POST /wearables/epts/fetch",
    // A fresh fetch is always queued (preparing); "failed" only appears on later reads.
    impl: (c) => (i) =>
      wire<EptsTimelineView>(
        c.enc.wearables.fetchEpts({
          idempotencyKey: i.idempotencyKey,
          wearableSessionId: i.wearableSessionId,
          confirmationToken: i.confirmationToken,
        }),
      ),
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
