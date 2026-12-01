import type {
  WidgetConnectionWire,
  WidgetConnectPlatform,
  WidgetConnectPreviewWire,
} from "@academorix/domain";
import { WIDGET_CONNECT_SECRET_PATTERN, isWidgetConnectPlatform } from "@academorix/domain";

/*
 * Connecting a WordPress plugin or a Shopify app, the console's side (boards EmbedWordPress,
 * EmbedShopify, EmbedUsage; apps/academorix/docs/src/internal/integrations/connect-contract.md). Pure, so the approval page's
 * states, the address the sign-in brings a person back to, and the cards' grouping are tested
 * without a browser.
 *
 * The approval page is a console route (`/connect/wordpress`, `/connect/shopify`), never a page
 * on a public site host: the session cookie belongs to the console, and a site host drops it.
 */

/**
 * The approval address a sign-in may return to: the platform's page, bare. ACA-2952: the request
 * code (the capability) rides in the link's fragment and the page holds it since boot
 * (lib/link-credentials.ts), never in `next`. `safeNext` accepts exactly this shape.
 */
export const CONNECT_NEXT = /^\/connect\/(wordpress|shopify)$/;

/** The code in a page's (held) query (`code=…`), or null when it is missing or not a code. */
export function connectCodeFrom(search: string): string | null {
  const code = new URLSearchParams(search).get("code");
  return code && WIDGET_CONNECT_SECRET_PATTERN.test(code) ? code : null;
}

/** The platform a route names, or null. */
export const connectPlatformFrom = (param: string | undefined): WidgetConnectPlatform | null =>
  isWidgetConnectPlatform(param) ? param : null;

/** Where the sign-in brings the person back to: the bare page (ACA-2952). */
export const connectPath = (platform: WidgetConnectPlatform, _code: string): string =>
  `/connect/${platform}`;

/**
 * What the approval page shows:
 *  - `ask`      the board's question with Cancel and Allow
 *  - `denied`   this person may not say yes (the server's `canManage`): ask an admin
 *  - `done`     already answered yes for this academy
 *  - `closed`   already answered yes for another academy
 *  - `declined` somebody pressed Cancel
 *  - `expired`  ten minutes passed
 */
export type ApprovalView = "ask" | "denied" | "done" | "closed" | "declined" | "expired";

export function approvalView(p: WidgetConnectPreviewWire): ApprovalView {
  switch (p.state) {
    case "expired":
      return "expired";
    case "declined":
      return "declined";
    case "approved":
      return p.alreadyConnected ? "done" : "closed";
    case "pending":
      return p.canManage ? "ask" : "denied";
  }
}

/** The shop as a person reads it: no scheme. */
export const shopHost = (shop: string): string => shop.replace(/^https?:\/\//, "");

/**
 * An address inside a sentence in any language: isolated, so an Arabic sentence does not reorder
 * its dots and slashes (the console's other messages isolate an email the same way).
 */
export const isolated = (text: string): string => `\u2068${text}\u2069`;

/** Connections by platform, oldest first. */
export function connectionsByPlatform(
  connections: readonly WidgetConnectionWire[],
): Record<WidgetConnectPlatform, WidgetConnectionWire[]> {
  const out: Record<WidgetConnectPlatform, WidgetConnectionWire[]> = { wordpress: [], shopify: [] };
  for (const c of [...connections].sort((a, b) => a.approvedAt.localeCompare(b.approvedAt)))
    out[c.platform].push(c);
  return out;
}

/**
 * Which cards a screen draws. Usage (the board) always shows both platforms: Connected where a shop
 * is connected, "Ready to install" where none is. Keys shows only what is connected.
 */
export function connectCards(
  connections: readonly WidgetConnectionWire[],
  screen: "usage" | "keys",
): { platform: WidgetConnectPlatform; connected: WidgetConnectionWire[] }[] {
  const by = connectionsByPlatform(connections);
  return (["wordpress", "shopify"] as const)
    .map((platform) => ({ platform, connected: by[platform] }))
    .filter((c) => screen === "usage" || c.connected.length > 0);
}

/**
 * The Install steps, in the order a person does them; the words are `connect.steps.*`. Both
 * platforms start a connection from the other side that an admin allows on the approval page:
 * the WordPress plugin from its settings, the Shopify app (packages/integrations/shopify/academorix-app)
 * from its screen in Shopify admin, where the shop owner presses Connect.
 */
export const INSTALL_STEPS: Record<WidgetConnectPlatform, readonly string[]> = {
  wordpress: ["search", "activate", "connect", "allow", "block"],
  shopify: ["install", "open", "connect", "approve", "block"],
};

/**
 * The by-hand route, kept as the fallback ("if you prefer, or the app is not available yet"); the
 * words are `connect.byHand.*`. Shopify's theme extension also works with the site address and the
 * publishable key pasted into the block, and the shop's address then added under Allowed sites.
 * The WordPress plugin has no by-hand route here.
 */
export const BY_HAND_STEPS: Record<WidgetConnectPlatform, readonly string[]> = {
  wordpress: [],
  shopify: ["online", "customize", "add", "paste", "allow"],
};

/** Whether the platform's steps start a connection the console's approval page answers. */
export const connectsByItself = (platform: WidgetConnectPlatform): boolean =>
  platform === "wordpress" || platform === "shopify";
