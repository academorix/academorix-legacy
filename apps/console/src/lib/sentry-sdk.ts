// The only Sentry calls the console makes. error-reporting.ts imports this module lazily: a
// dynamic import of "@sentry/react" itself keeps the whole SDK (replay, feedback) in the chunk.
export { addBreadcrumb, captureException, init, withScope } from "@sentry/react";
