import { useCallback } from "react";
import { useNavigate } from "react-router";

import { openPath } from "@/functions/product-path.function";

/*
 * The one way a Venue screen goes to an address (ADR 0079, ui.md 5k). Addresses are written as the real paths of the
 * host: Venue's own (`/venue/…`) navigate inside the app, and anything else (`/academy/facilities`, `/vision/cameras`)
 * is the console's, a full-document load: the console is another build. A screen never calls `navigate` with a
 * console path, because the router's basename would turn it into `/venue/academy/…`.
 */
export function useOpenPath(): (href: string) => void {
  const navigate = useNavigate();
  return useCallback((href: string) => openPath(href, (to) => void navigate(to)), [navigate]);
}
