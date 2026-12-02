// /openapi.json (ACA-2743): the public API's OpenAPI 3.1 document with its MCP and OAuth guide.

import doc from "@/src/content/api/openapi.public.generated.json";

/** Written by `pnpm academorix gen openapi` at the repository root; a change ships with a deploy. */
export const dynamic = "force-static";

/**
 * `/openapi.json` on the Help Centre: the operations marked public (`meta.public`), the academy API
 * key and OAuth security schemes, the error shape, and the guide in `info.description`. It is the
 * document the Developers tab (ACA-2703) can link to. Public and cookie-free, so any API
 * tool may fetch it.
 *
 * @returns The document as JSON, readable from any origin.
 */
export function GET(): Response {
  return new Response(JSON.stringify(doc), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
}
