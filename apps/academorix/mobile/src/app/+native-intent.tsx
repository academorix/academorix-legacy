import { rememberLink, systemPathFor } from "@/src/functions/deep-link.function";
import { joinPathOf } from "@/src/functions/join-link.function";
import { magicLinkPathOf } from "@/src/functions/magic-link.function";
import { hiddenModuleAt } from "@/src/functions/modules.function";
import { noteIncomingLink } from "@/src/functions/opening-model.function";
import { oauthConnectPathOf } from "@/src/functions/oauth-connect.function";
import { sharePathOf } from "@/src/functions/share.function";
import { supportEnterPathOf } from "@/src/functions/support-session.function";

/*
 * Incoming links, before expo-router matches them. Universal / app links for
 * `https://academorix.com/s/<token>` and the Arabic landing's `/ar/s/<token>` both open
 * `src/app/s/[token].tsx` (the snapshot carries its own locale). A magic link
 * (`https://academorix.com/auth/magic?token=…`) opens `src/app/magic-link.tsx`; a family invite
 * (`/join/<token>`) opens `src/app/join/[token].tsx`. An outside assistant's consent link
 * (`https://auth.academorix.com/oauth/authorize?…`, or `academorix://oauth/authorize?…`) opens
 * the OAuth consent sheet `src/app/ai/connect.tsx` with the request as it came (ACA-2726). The
 * operator's support link `academorix://support/enter#token=…` (ACA-2989) opens `src/app/support/enter.tsx`
 * with the token held in memory, never in the route. Every
 * other path passes through, and one that needs a session is remembered so it opens after
 * sign-in (spec 050, 16.4). A path whose module is off here opens "Coming soon" directly.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  // A followed link never shows the first-open opening (ACA-2835): it goes straight to its page.
  noteIncomingLink(path);
  const next =
    sharePathOf(path) ??
    joinPathOf(path) ??
    magicLinkPathOf(path) ??
    oauthConnectPathOf(path) ??
    supportEnterPathOf(path) ??
    path;
  // Signed out, a protected route falls back to sign-in; remember it so sign-in resumes it.
  rememberLink(next);
  // A module that is off here (the community, …) opens "Coming soon" at once (review F9).
  return systemPathFor(next, hiddenModuleAt);
}
