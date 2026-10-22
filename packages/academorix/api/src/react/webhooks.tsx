import type { EndpointSpec } from "../endpoint-registry";
import type { WebhookDeliveryStatus } from "../webhooks";
import { useEndpointQuery } from "./endpoint-hooks";
import { usePageWrite } from "./page-write";

/*
 * Settings → Integrations → Webhooks (rows 20.29 + 2.35). Every write refreshes "webhooks"
 * (endpoints and the delivery log share the root) plus "audit".
 */

const CATALOG: EndpointSpec = { resource: "webhooks", op: "get", method: "GET" };
const ENDPOINTS: EndpointSpec = { resource: "webhooks", op: "list", method: "GET" };
const DELIVERIES: EndpointSpec = {
  resource: "webhooks",
  op: "list",
  method: "GET",
  params: ["endpointId", "status", "cursor", "limit"],
  paginated: "cursor",
};

export const useWebhookCatalog = (enabled = true) =>
  useEndpointQuery(CATALOG, { catalog: true }, (api) => api.webhookCatalog(), { enabled });

export const useWebhookEndpoints = (enabled = true) =>
  useEndpointQuery(ENDPOINTS, { endpoints: true }, (api) => api.webhookEndpoints(), { enabled });

export const useWebhookDeliveries = (
  filter: { endpointId?: string; status?: WebhookDeliveryStatus } = {},
  enabled = true,
) =>
  useEndpointQuery(
    DELIVERIES,
    { deliveries: true, ...filter },
    (api) => api.webhookDeliveries({ ...filter, limit: 100 }),
    { enabled },
  );

export const useCreateWebhookEndpoint = () => usePageWrite("createWebhookEndpoint", ["webhooks"]);
export const useUpdateWebhookEndpoint = () => usePageWrite("updateWebhookEndpoint", ["webhooks"]);
export const useRotateWebhookSecret = () => usePageWrite("rotateWebhookSecret", ["webhooks"]);
export const useSendWebhookTest = () => usePageWrite("sendWebhookTest", ["webhooks"]);
export const useReplayWebhookDelivery = () => usePageWrite("replayWebhookDelivery", ["webhooks"]);
