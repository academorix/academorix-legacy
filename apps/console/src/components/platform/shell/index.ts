// Light parts only: pages import `usePageCrumb` from here, so nothing heavy may be re-exported.
// The frame (`console-shell-v2`) is a lazy chunk chosen in app/root.tsx; import it from its file.
export { registerPanel, useRegisterPanel, usePanelSlot } from "./panel-slot";
export { PANEL_IDS, nextPanel, type PanelId, type PanelRequest } from "./panel-model";
export { usePageCrumb } from "./page-crumb";
