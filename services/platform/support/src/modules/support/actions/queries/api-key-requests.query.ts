import { defineQuery } from "../../../../../../service-kit/kit/declaration";

export const apiKeyRequests = defineQuery({
  key: "api_key_requests.get",
  doc: "One key's requests, newest first, and its meter (owners / admins of the academy).",
  endpoint: { method: "GET", path: "/support/api-keys/:keyId/requests" },
  permission: { key: "settings.tenant.edit", scope: null },
  prepare: { file: "../api-key-requests.action", export: "prepareApiKeyRequests" },
  input: `{
    keyId: string;
    /** The \`nextCursor\` of the previous page. */
    cursor?: Query<string>;
    limit?: Query<number>;
  }`,
  output: "ApiKeyRequestsWire",
  typeImports: [{ from: "../api-key-requests.action", names: ["ApiKeyRequestsWire"] }],
  handler: { file: "../api-key-requests.action", export: "apiKeyRequestsHandler" },
  meta: { risk: "L3", app: null, sensitive: false },
});
