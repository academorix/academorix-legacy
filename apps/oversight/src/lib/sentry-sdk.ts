// The only Sentry calls Oversight makes (ACA-812). `lib/sentry.ts` imports this module lazily, after the first
// paint: a dynamic import of "@sentry/react" itself would pull the whole SDK (replay, feedback) into the chunk.
export {
  breadcrumbsIntegration,
  captureException,
  dedupeIntegration,
  eventFiltersIntegration,
  functionToStringIntegration,
  init,
  linkedErrorsIntegration,
  withScope,
} from "@sentry/react";
