/*
 * @academorix/api/http — the Encore adapter. A separate subpath so fixture-only test builds never
 * bundle the generated client.
 */
export {
  createHttpClient,
  type HttpAcademorixClient,
  type HttpAuth,
  type HttpClientOptions,
  type MethodBacking,
} from "./client";
export { apiCoverage, type Backing, type CoverageReport, type CoverageRow } from "./coverage";
export { HttpApiError, isReportableError, toApiError } from "./errors";
export { clampLimit, collectAll, pages, MAX_PAGE_SIZE, type CursorPage } from "./pagination";
export { backoffMs, retryAfterMs, retryingFetch, type RetryOptions, type UrlFetch } from "./retry";
export { stepUpFetch, type StepUpOptions } from "./step-up";
export {
  DEFAULT_HTTP_SERVICES,
  HTTP_ROUTES,
  type HttpRoute,
  type HttpRoutes,
  type RouteContext,
} from "./routes";
export { LOCAL_API_URL, resolveApiMode, type ApiMode } from "./mode";
export { createUnavailableClient } from "./unavailable";
export {
  createChangeFeed,
  parseLiveFrame,
  type ChangeFeed,
  type LiveChange,
  type LiveChangeListener,
  type LiveChangeOp,
} from "./live-changes";
export {
  createCommunityFeed,
  parseCommunityFrame,
  type CommunityEvent,
  type CommunityFeed,
  type CommunityListener,
} from "./community-stream";
export {
  createMessagingFeed,
  parseMessagingFrame,
  type MessagingEvent,
  type MessagingFeed,
  type MessagingListener,
} from "./messaging-stream";
export {
  createAssistantChat,
  type AssistantChat,
  type AssistantChatAsk,
  type AssistantChatHandlers,
  type AssistantTurn,
  type AssistantTurnHandlers,
  type AssistantTurnStart,
} from "./assistant-chat";
export {
  createRealtime,
  webSocketOpener,
  wsUrl,
  type Realtime,
  type RealtimeAuth,
  type RealtimeOptions,
} from "./realtime";
