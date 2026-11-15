import type { Capabilities } from "@academorix/oversight-api";
import { useCallback, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

/*
 * Settings is one window over the page (docs/standards/ui.md "Settings, split in two"), never a
 * section of the rail. It is named in the address, `?settings=officials`, so Back closes it, a
 * reload opens it again and a link can point at a section. The sections an official sees are
 * the server's answers (`session.can`), never the role.
 */

export const SETTINGS_PARAM = "settings";

export const SETTINGS_SECTIONS = [
  "officials",
  "approvals",
  "sign-in",
  "brand",
  "connections",
  "boundaries",
  "audit",
  "plan",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** The sections the server lets this official open, in the navigation's order. */
export function settingsSectionsFor(can: Capabilities): SettingsSection[] {
  if (!can.sections.includes("settings")) return [];
  return SETTINGS_SECTIONS.filter((s) =>
    s === "officials" || s === "approvals"
      ? can.viewAccess
      : s === "audit"
        ? can.viewAudit
        : s === "plan"
          ? can.managePlan
          : can.manageSettings,
  );
}

export const settingsHref = (section: SettingsSection) => `?${SETTINGS_PARAM}=${section}`;

export function useSettingsWindow() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const raw = params.get(SETTINGS_PARAM);
  const section = useMemo(() => SETTINGS_SECTIONS.find((s) => s === raw) ?? null, [raw]);
  // Opened from this page: closing is the way back, so Back never opens the window again.
  const openedHere = (location.state as { settings?: boolean } | null)?.settings === true;

  return {
    /** The open section, or `null` while the window is closed. */
    section,
    isOpen: raw !== null,
    open: useCallback(
      (next: SettingsSection) =>
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            out.set(SETTINGS_PARAM, next);
            return out;
          },
          { state: { settings: true } },
        ),
      [setParams],
    ),
    /** Another section of the open window: it replaces the entry, so Back still closes. */
    go: useCallback(
      (next: SettingsSection) =>
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            out.set(SETTINGS_PARAM, next);
            return out;
          },
          { replace: true, state: location.state },
        ),
      [setParams, location.state],
    ),
    close: useCallback(() => {
      if (openedHere) void navigate(-1);
      else
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            out.delete(SETTINGS_PARAM);
            return out;
          },
          { replace: true },
        );
    }, [openedHere, navigate, setParams]),
  };
}
