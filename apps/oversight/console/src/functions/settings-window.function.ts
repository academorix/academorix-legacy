import type { Capabilities } from "@academorix/oversight-api";
import { useCallback, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

/*
 * Settings is one window over the page (apps/academorix/help/src/internal/standards/ui.md "Settings, split in two"), never a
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
  // Keys for what talks to the authority without a person (`manageSettings`).
  "api-keys",
  "boundaries",
  // The presence lock and the numbers beside it (`manageSettings`: an administrator's).
  "visit-rules",
  "audit",
  // The identity service's security log: an administrator's, said again by the page (`getAuthorityPrincipal`).
  "security",
  "plan",
  // Every official's own: where they are signed in (spec 7.8.6). Not behind a capability.
  "devices",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** The sections the server lets this official open, in the navigation's order. */
export function settingsSectionsFor(can: Capabilities): SettingsSection[] {
  const own = can.sections.includes("settings");
  return SETTINGS_SECTIONS.filter((s) =>
    s === "devices"
      ? true
      : !own
        ? false
        : s === "officials" || s === "approvals"
          ? can.viewAccess
          : s === "audit"
            ? can.viewAudit
            : s === "security"
              ? can.viewAudit || can.manageSettings
              : s === "plan"
                ? can.managePlan
                : can.manageSettings,
  );
}

export const settingsHref = (section: SettingsSection) => `?${SETTINGS_PARAM}=${section}`;

/*
 * A form that stacks on the window is named beside the section, `?settings=approvals&sheet=add-chain`,
 * so Back closes it and a reload opens it again over the same section. A name only counts under
 * the section it belongs to.
 */
export const SETTINGS_SHEET_PARAM = "sheet";
export const SETTINGS_SHEETS = {
  "add-chain": "approvals",
  "add-connection": "connections",
} as const satisfies Record<string, SettingsSection>;
export type SettingsSheetName = keyof typeof SETTINGS_SHEETS;

export function parseSettingsSheet(params: URLSearchParams): SettingsSheetName | null {
  const name = (Object.keys(SETTINGS_SHEETS) as SettingsSheetName[]).find(
    (n) => n === params.get(SETTINGS_SHEET_PARAM),
  );
  return name && SETTINGS_SHEETS[name] === params.get(SETTINGS_PARAM) ? name : null;
}

export function useSettingsWindow() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const raw = params.get(SETTINGS_PARAM);
  const key = params.toString();
  const sheet = useMemo(() => parseSettingsSheet(new URLSearchParams(key)), [key]);
  const sheetOpenedHere = (location.state as { settingsSheet?: boolean } | null)?.settingsSheet;
  const section = useMemo(() => SETTINGS_SECTIONS.find((s) => s === raw) ?? null, [raw]);
  // Opened from this page: closing is the way back, so Back never opens the window again.
  const openedHere = (location.state as { settings?: boolean } | null)?.settings === true;

  return {
    /** The open section, or `null` while the window is closed. */
    section,
    /** The form named in the address over the open section, if any. */
    sheet,
    openSheet: useCallback(
      (name: SettingsSheetName) =>
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            out.set(SETTINGS_SHEET_PARAM, name);
            return out;
          },
          { state: { ...(location.state as object | null), settingsSheet: true } },
        ),
      [setParams, location.state],
    ),
    /** Closes the form: the way back when it was opened from here, else it leaves the address. */
    closeSheet: useCallback(() => {
      if (sheetOpenedHere) void navigate(-1);
      else
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            out.delete(SETTINGS_SHEET_PARAM);
            return out;
          },
          { replace: true },
        );
    }, [sheetOpenedHere, navigate, setParams]),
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
            out.delete(SETTINGS_SHEET_PARAM);
            return out;
          },
          {
            replace: true,
            state: { settings: (location.state as { settings?: boolean } | null)?.settings },
          },
        ),
      [setParams, location.state],
    ),
    close: useCallback(() => {
      // With a form in the address the window leaves in one step (the entry is replaced).
      if (openedHere && !sheet) void navigate(-1);
      else
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            out.delete(SETTINGS_PARAM);
            out.delete(SETTINGS_SHEET_PARAM);
            return out;
          },
          { replace: true },
        );
    }, [openedHere, sheet, navigate, setParams]),
  };
}
