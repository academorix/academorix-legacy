import { useEffect } from "react";
import { useNavigate } from "react-router";

import { OPEN_ACCOUNT_EVENT, OPEN_PREFERENCES_EVENT } from "../events";

import { youHref, type YouPageId } from "./model";

/** The views of the old account drawer, as "You" pages (`OPEN_ACCOUNT_EVENT`'s `detail.view`). */
const VIEW_PAGE: Readonly<Record<string, YouPageId>> = {
  profile: "profile",
  security: "security",
  preferences: "appearance",
  notifications: "notifications",
  privacy: "privacy",
  apps: "apps",
};

/**
 * Under the new shell nothing listens for the drawer's events, so the rail foot does: a request for a
 * view opens "Your settings" on that page (plan 6.4: `/me/notifications` and the preferences shortcut),
 * and a plain request opens the account menu (`openMenu`).
 */
export function useAccountEvents(openMenu: () => void) {
  const navigate = useNavigate();
  useEffect(() => {
    const onAccount = (e: Event) => {
      const view = (e as CustomEvent<{ view?: string } | undefined>).detail?.view;
      const page = view ? VIEW_PAGE[view] : undefined;
      if (page) void navigate(youHref(page));
      else openMenu();
    };
    const onPreferences = () => void navigate(youHref("appearance"));
    window.addEventListener(OPEN_ACCOUNT_EVENT, onAccount);
    window.addEventListener(OPEN_PREFERENCES_EVENT, onPreferences);
    return () => {
      window.removeEventListener(OPEN_ACCOUNT_EVENT, onAccount);
      window.removeEventListener(OPEN_PREFERENCES_EVENT, onPreferences);
    };
  }, [navigate, openMenu]);
}
