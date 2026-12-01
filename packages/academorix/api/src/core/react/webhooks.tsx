/*
 * Settings → Integrations → Webhooks (rows 20.29 + 2.35). Every write refreshes "webhooks"
 * (endpoints and the delivery log share the root) plus "audit".
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/webhooks.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. The delivery log is a cursor list:
 * `useWebhookDeliveries(filter)` reads one page, `useInfiniteWebhookDeliveries(filter)` page by page.
 */

export {
  useCreateWebhookEndpointMutation as useCreateWebhookEndpoint,
  useInfiniteWebhookDeliveries,
  useReplayWebhookDeliveryMutation as useReplayWebhookDelivery,
  useRotateWebhookSecretMutation as useRotateWebhookSecret,
  useSendWebhookTestMutation as useSendWebhookTest,
  useUpdateWebhookEndpointMutation as useUpdateWebhookEndpoint,
  useWebhookCatalog,
  useWebhookDeliveries,
  useWebhookEndpoints,
} from "../generated/hooks/webhooks";
