/*
 * ACA-2144: the first import of main.tsx. Takes a staff invite link's code (or an older email's
 * token) out of the address bar before anything else reads the address: the router, analytics
 * page views and error-report breadcrumbs only ever see `/invite/accept`. See invite-flow.ts.
 *
 * ACA-2952: the same moment takes every other credential page's value out of the fragment (reset
 * password, "This wasn't me", the address-change undo, the assistant's approval and brief opt-out
 * links, a website widget's connect request), BEFORE any third-party script or analytics loads.
 * See link-credentials.ts.
 */
import { captureInviteLink } from "./invite-flow.function";
import { captureLinkCredentials } from "./link-credentials";

if (typeof window !== "undefined") {
  captureInviteLink(window);
  captureLinkCredentials(window);
}
