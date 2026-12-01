/**
 * Wearables (Footbar) read models and client surface. Tokens never reach a
 * client: connect returns an authorize URL (PKCE + state held server-side), the
 * backend callback exchanges the code, and screens only see connection status.
 */
import type {
  AttributeSuggestion,
  ConnectionStatus,
  EventKind,
  ExternalConnection,
  Id,
  Iso,
  Money,
  ProviderTier,
  SessionMatch,
  SuggestionStatus,
  WearableActivity,
  WearableMetrics,
  WearableProvider,
  WearableScope,
  WearableSession,
  WeeklyLoad,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/** One athlete's Footbar link, as the family / athlete / coach sees it. */
export interface WearableConnectionView {
  athleteId: Id<"athlete">;
  athleteName: string;
  provider: WearableProvider;
  /** null = never connected. */
  status: ConnectionStatus | null;
  connection:
    | (Pick<ExternalConnection, "id" | "scope" | "connectedAt" | "lastSyncAt" | "statusReason"> & {
        connectedByName: string;
      })
    | null;
  /** Server's answer: may the viewer start / manage a connection for this athlete? */
  canConnect: boolean;
  /** Why not (e.g. "Footbar is only available to Football athletes", "Ask a parent to connect"). */
  blockedReason: string | null;
  /** The recorded "Share Footbar data with <academy>" consent. */
  consent: { granted: boolean; byName: string | null; at: Iso | null };
  academyName: string;
  sessionCount: number;
}

export interface ConnectStart {
  /** `https://api.footbar.com/oauth/authorize/?…&code_challenge_method=S256&state=…`. */
  authorizeUrl: string;
  state: string;
  /** The auth code lives 60 s; the whole attempt expires after 10 min. */
  expiresAt: Iso;
  /** Fixture / sandbox: don't open the URL — call `confirmFootbarConnect` directly. */
  sandbox: boolean;
}

export interface WearableSessionRow {
  id: Id<"wearableSession">;
  athleteId: Id<"athlete">;
  athleteName: string;
  title: string;
  activity: WearableActivity;
  startsAt: Iso;
  endsAt: Iso;
  durationS: number;
  distanceM: number;
  hsrPlusM: number | null;
  sprintCount: number;
  maxSprintSpeedMps: number | null;
  shotCount: number;
  match: SessionMatch;
  /** "U10 Boys training", "vs Dubai Stars FC" or "Own training". */
  matchLabel: string;
  eptsStatus: EptsStatus;
}

export type EptsStatus = "none" | "preparing" | "ready";

export interface EptsTimelineView {
  status: "preparing" | "ready";
  requestId: Id<"eptsRequest">;
  requestedBy: string;
  requestedAt: Iso;
  cost: Money;
  /** Set while preparing (Footbar answered 503 + Retry-After). */
  retryAfterS: number | null;
  /** Aggregates only — the raw stream is never stored. */
  summary: {
    speedBands: { key: string; label: string; seconds: number; meters: number }[];
    highAccCount: number;
    highDecCount: number;
    maxSpeedMps: number;
    gestureSeconds: Record<string, number>;
    shots: { at: Iso; speedMps: number }[];
    phases: { at: Iso; phase: string }[];
  } | null;
}

export interface WearableSessionDetail extends Omit<WearableSession, "connectionId"> {
  athleteName: string;
  matchedEvent: {
    id: Id<"event">;
    title: string;
    kind: EventKind;
    startsAt: Iso;
    teamName: string;
  } | null;
  matchLabel: string;
  epts: EptsTimelineView | null;
  /** Server's answer: may the viewer trigger a paid EPTS fetch for this session? */
  canFetchEpts: boolean;
  eptsBlockedReason: string | null;
}

export interface WearableSessionQuery {
  athleteId?: Id<"athlete">;
  teamId?: Id<"team">;
  from?: Iso;
  to?: Iso;
}

export interface TeamLoadRow {
  athleteId: Id<"athlete">;
  athleteName: string;
  connection: ConnectionStatus | null;
  sessions: number;
  distanceM: number;
  hsrPlusM: number;
  sprints: number;
  maxSprintSpeedMps: number | null;
  weekly: WeeklyLoad[];
}

export interface TeamLoadReport {
  teamId: Id<"team">;
  teamName: string;
  weeks: number;
  weekStarts: Iso[];
  rows: TeamLoadRow[];
  connectedCount: number;
  rosterCount: number;
}

/** Coach view: every rostered player's data for one scheduled session / match. */
export interface EventLoad {
  eventId: Id<"event">;
  title: string;
  kind: EventKind;
  startsAt: Iso;
  rows: {
    athleteId: Id<"athlete">;
    athleteName: string;
    connection: ConnectionStatus | null;
    session: WearableSessionRow | null;
  }[];
}

export interface SuggestionView extends AttributeSuggestion {
  athleteName: string;
  teamName: string;
  attributeLabel: string;
  /** Server's answer: the viewer coaches this athlete and the suggestion is pending. */
  canDecide: boolean;
}

export interface EptsQuote {
  wearableSessionId: Id<"wearableSession">;
  /** Billed per session: tracking + events in one unit. */
  units: number;
  price: Money;
  /** Footbar tier the price comes from. */
  tier: ProviderTier;
  /** Pass back to `fetchEpts` — proves the cost was shown. Expires. */
  confirmationToken: string;
  expiresAt: Iso;
  /** A timeline already exists; fetching again bills again. */
  alreadyFetched: boolean;
}

export interface FootbarIntegrationOverview {
  provider: WearableProvider;
  appName: string;
  scope: WearableScope;
  tier: ProviderTier;
  fleet: { registered: boolean; trackers: number; note: string };
  connections: {
    athleteId: Id<"athlete">;
    athleteName: string;
    teamName: string | null;
    status: ConnectionStatus;
    connectedAt: Iso;
    lastSyncAt: Iso | null;
    sessions: number;
    statusReason: string | null;
  }[];
  counts: Record<ConnectionStatus, number>;
  budget: {
    used: number;
    cap: number | null;
    ratio: number | null;
    level: "ok" | "warning" | "exhausted" | "uncapped";
    resetsAt: Iso;
    alertAt: number;
  };
  /** Footbar webhook health (`services/academorix/coaching/wearables/src/modules/wearables/services/integration.service.ts`). */
  webhook: {
    status: "not_configured" | "healthy" | "failing";
    lastDeliveryAt: Iso | null;
    note: string;
  };
  eptsPricePerUnit: Money;
  pendingSuggestions: number;
}

export interface WearablesClient {
  footbarStatus(athleteId: Id<"athlete">): Promise<WearableConnectionView>;
  /** Records the consent, returns the Footbar authorize URL (PKCE + state). */
  connectFootbar(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      consent: true;
      /**
       * The consent wording the app showed (`FOOTBAR_CONSENT_TEXT_VERSION`). A yes against other
       * words is refused with `wearables_consent_wording_changed`.
       */
      shownTextVersion?: string | null;
    },
  ): Promise<ConnectStart>;
  /** After the browser returns (or directly in sandbox): the connection's state. */
  confirmFootbarConnect(
    input: Idempotent & { athleteId: Id<"athlete">; state: string },
  ): Promise<WearableConnectionView>;
  /** Deletes tokens and stops sync; `keepImported: false` also deletes imported sessions. */
  disconnectFootbar(
    input: Idempotent & { athleteId: Id<"athlete">; keepImported: boolean },
  ): Promise<WearableConnectionView>;
  wearableSessions(query: WearableSessionQuery): Promise<readonly WearableSessionRow[]>;
  wearableSession(id: Id<"wearableSession">): Promise<WearableSessionDetail>;
  teamLoad(query: { teamId: Id<"team">; weeks?: number }): Promise<TeamLoadReport>;
  eventLoad(eventId: Id<"event">): Promise<EventLoad>;
  attributeSuggestions(query?: {
    status?: SuggestionStatus;
    athleteId?: Id<"athlete">;
  }): Promise<readonly SuggestionView[]>;
  decideSuggestion(
    input: Idempotent & {
      suggestionId: Id<"suggestion">;
      decision: "approve" | "reject";
      note?: string;
    },
  ): Promise<SuggestionView>;
  quoteEpts(wearableSessionId: Id<"wearableSession">): Promise<EptsQuote>;
  /** Coach-triggered, paid. Returns `preparing` while Footbar computes (503 + Retry-After). */
  fetchEpts(
    input: Idempotent & { wearableSessionId: Id<"wearableSession">; confirmationToken: string },
  ): Promise<EptsTimelineView>;
  eptsTimeline(wearableSessionId: Id<"wearableSession">): Promise<EptsTimelineView | null>;
  footbarIntegration(): Promise<FootbarIntegrationOverview>;
}

export type { WearableMetrics };
