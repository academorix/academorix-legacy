/*
 * ACA-2144: the first import of main.tsx. Takes a staff invite link's code (or an older email's
 * token) out of the address bar before anything else reads the address: the router, analytics
 * page views and error-report breadcrumbs only ever see `/invite/accept`. See invite-flow.ts.
 */
import { captureInviteLink } from "./invite-flow.function";

if (typeof window !== "undefined") captureInviteLink(window);
