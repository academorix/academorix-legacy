import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import {
  cardDataWithin,
  MCP_APP_MIME_TYPE,
  MCP_CARD_KINDS,
  MCP_CARD_RESULT_META,
  MCP_CARD_URI,
  mcpCardFor,
  mcpCardKindFor,
  mcpCardKindOfUri,
  recordIdsIn,
  type McpCardKind,
} from "@academorix/domain";

import type { McpToolListing } from "../catalogue";
import { RpcError, type ToolResult } from "../protocol";
import { MCP_APP_BUNDLES, type McpAppBundle } from "./generated/bundles";

/*
 * Cards inside outside assistants: the MCP Apps side of the server (ACA-2727; Stackra ADR 0348
 * decision 2; apps/academorix/docs/src/internal/standards/ui.md "Cards inside outside assistants"). Pure apart from unpacking
 * the bundles.
 *
 * With `ai.mcp.apps` on for the grant's academy (server.ts reads it on every message):
 *
 *   tools/list      a tool that opts in (`@academorix/domain` MCP_CARD_TOOLS, and every write for
 *                   the approval preview) names its card: `_meta.ui.resourceUri` (and the older
 *                   `ui/resourceUri` key), visible to the model only, so the card can call no tool
 *   tools/call      the result of such a tool carries its card model in `_meta` (hosts give
 *                   `_meta` to the card, not to the model), built from the result alone and only
 *                   when it holds no record id and no value the result doesn't (`mcpCardFor`,
 *                   `cardDataWithin`, `recordIdsIn`); otherwise no card, and the host shows text
 *   resources/list  the four cards (`ui://academorix/<kind>`, `text/html;profile=mcp-app`)
 *   resources/read  one card: the single-file bundle the console built from the Stackra parts
 *                   (`apps/academorix/console/scripts/mcp-apps.mjs`), never built here, with its policy
 *
 * The bundles hold no data: the same four files serve every academy and every person. The policy
 * a host applies to the frame (`_meta.ui.csp`) names no outside domain at all, and the bundle's own
 * meta policy allows only its inline script and style by hash (no network, no form, no base).
 * Off, nothing names a card, the list is empty and a read is "Resource not found", as for any
 * resource we don't have.
 */

/** The flag for the cards, per academy (off in production; staging: the demo academy only). */
export const MCP_APPS_FLAG = "ai.mcp.apps";

/** MCP's code for a resource the server doesn't have. */
export const RESOURCE_NOT_FOUND = -32002;

/** The frame policy and look a host applies to every card (MCP Apps `UIResourceMeta`). */
export const CARD_RESOURCE_META = {
  ui: {
    csp: { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] },
    permissions: {},
    prefersBorder: true,
  },
} as const;

const CARD_TITLE: Readonly<Record<McpCardKind, string>> = {
  kpis: "Academorix figures",
  table: "Academorix list",
  chart: "Academorix chart",
  approval: "Academorix approval preview",
};

const CARD_DESCRIPTION: Readonly<Record<McpCardKind, string>> = {
  kpis: "Draws a tool's figures as KPIs.",
  table: "Draws the rows a tool listed as a table.",
  chart: "Draws a tool's figures as a bar chart.",
  approval:
    "Shows what a write will do while the person approves it in Academorix; it approves nothing.",
};

/** A resource as `resources/list` lists it. */
export interface CardResourceListing {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: string;
  _meta: typeof CARD_RESOURCE_META;
}

export const cardResources = (): CardResourceListing[] =>
  MCP_CARD_KINDS.map((k) => ({
    uri: MCP_CARD_URI[k],
    name: `${k}-card`,
    title: CARD_TITLE[k],
    description: CARD_DESCRIPTION[k],
    mimeType: MCP_APP_MIME_TYPE,
    _meta: CARD_RESOURCE_META,
  }));

const unpacked = new Map<McpCardKind, string>();

/** A bundle's HTML, unpacked once and checked against its digest (a damaged bundle is never served). */
export function cardHtml(
  kind: McpCardKind,
  bundles: Readonly<Record<McpCardKind, McpAppBundle>> = MCP_APP_BUNDLES,
): string {
  const known = bundles === MCP_APP_BUNDLES ? unpacked.get(kind) : undefined;
  if (known !== undefined) return known;
  const b = bundles[kind];
  const html = gunzipSync(Buffer.from(b.gz, "base64")).toString("utf8");
  if (createHash("sha256").update(html, "utf8").digest("hex") !== b.sha256)
    throw new RpcError(RESOURCE_NOT_FOUND, "Resource not found");
  if (bundles === MCP_APP_BUNDLES) unpacked.set(kind, html);
  return html;
}

/** `resources/read`: one card's bundle with its policy, or "Resource not found". */
export function readCardResource(uri: unknown): {
  contents: { uri: string; mimeType: string; text: string; _meta: typeof CARD_RESOURCE_META }[];
} {
  const kind = mcpCardKindOfUri(uri);
  if (!kind) throw new RpcError(RESOURCE_NOT_FOUND, "Resource not found");
  return {
    contents: [
      {
        uri: MCP_CARD_URI[kind],
        mimeType: MCP_APP_MIME_TYPE,
        text: cardHtml(kind),
        _meta: CARD_RESOURCE_META,
      },
    ],
  };
}

/** A tool listing that names its card, when it has one. */
export type CardToolListing = McpToolListing & {
  _meta?: { ui: { resourceUri: string; visibility: ["model"] }; "ui/resourceUri": string };
};

export function withCard(listing: McpToolListing, kind: "read" | "write"): CardToolListing {
  const card = mcpCardKindFor(listing.name, kind);
  if (!card) return listing;
  const uri = MCP_CARD_URI[card];
  return {
    ...listing,
    _meta: { ui: { resourceUri: uri, visibility: ["model"] }, "ui/resourceUri": uri },
  };
}

/** A tool result with its card model in `_meta`, when it has a card the result fully backs. */
export type CardToolResult = ToolResult & { _meta?: Record<string, unknown> };

export function withCardModel(tool: string, kind: "read" | "write", r: ToolResult): CardToolResult {
  const card = mcpCardFor(tool, kind, r);
  if (!card || !cardDataWithin(card, r) || recordIdsIn(card).length) return r;
  return { ...r, _meta: { [MCP_CARD_RESULT_META]: card } };
}
