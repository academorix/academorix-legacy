// The settings window (R1-06). The router loads this file as its own chunk; the rail foot imports
// `account-events.ts` and lazy-loads `account-menu.tsx` directly, so the shell never pulls the registry.
export { SettingsWindowLayout } from "./settings-window";
export {
  ACADEMY_PAGES,
  closeTarget,
  resolveAddress,
  youHref,
  type AcademyPageId,
  type SettingsWindowKind,
  type YouPageId,
} from "./model";
