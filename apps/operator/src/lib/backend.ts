import { createHttpClient } from "@academorix/api/http";
import { createWebIdentityClient } from "@academorix/identity/web";

/*
 * The ops console only calls its own origin: `/api/*` is proxied to the Encore API by the Worker
 * (production) or Vite (development), which keep the operator session in host-only cookies
 * (ADR-0015). No API origin, no token and no tenant live in the page.
 */
const base = `${window.location.origin}/api`;

export const api = createHttpClient({
  baseURL: base,
  auth: { kind: "cookie" },
  services: ["support", "verification"],
});

export const identity = createWebIdentityClient({ baseURL: `${base}/auth`, apiBaseURL: base });
