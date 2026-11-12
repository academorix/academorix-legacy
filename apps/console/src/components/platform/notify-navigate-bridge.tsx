import { useEffect } from "react";
import { useNavigate } from "react-router";

import { setNotifyNavigator } from "./notify";

/**
 * Gives `notify` the router's navigate, so a toast action ("Complete business details") moves
 * inside the app instead of reloading it. Mounted once inside the router (the dashboard shell).
 */
export function NotifyNavigateBridge() {
  const navigate = useNavigate();
  useEffect(() => setNotifyNavigator((path) => void navigate(path)), [navigate]);
  return null;
}
