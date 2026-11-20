/*
 * The panel slot holds one panel at a time (ui.md: side panels that work with the page push the
 * content, no scrim). Pure transitions, so the exclusivity is tested without a browser.
 */

export const PANEL_IDS = ["activity", "assistant", "help"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export type PanelRequest =
  | { type: "open"; id: PanelId }
  | { type: "toggle"; id: PanelId }
  | { type: "close" };

/** Which panel is open after `request`. Opening another panel replaces the open one. */
export function nextPanel(current: PanelId | null, request: PanelRequest): PanelId | null {
  switch (request.type) {
    case "open":
      return request.id;
    case "toggle":
      return current === request.id ? null : request.id;
    case "close":
      return null;
  }
}
