import { rememberLink, systemPathFor } from "@/lib/deep-link";
import { joinPathOf } from "@/lib/join-link";
import { magicLinkPathOf } from "@/lib/magic-link";
import { hiddenModuleAt } from "@/lib/modules";
import { noteIncomingLink } from "@/lib/opening-model";
import { oauthConnectPathOf } from "@/lib/oauth-connect";
import { sharePathOf } from "@/lib/share";

/*
 * Incoming links, before expo-router matches them. Universal / app links for
 * `https://academorix.com/s/<token>` and the Arabic landing's `/ar/s/<token>` both open
 * `app/s/[token].tsx` (the snapshot carries its own locale). A magic link
 * (`https://academorix.com/auth/magic?token=…`) opens `app/magic-link.tsx`; a family invite
 * (`/join/<token>`) opens `app/join/[token].tsx`. An outside assistant's consent link
 * (`https://auth.academorix.com/oauth/authorize?…`, or `academorix://oauth/authorize?…`) opens
 * the OAuth consent sheet `app/ai/connect.tsx` with the request as it came (ACA-2726). Every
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
    path;
  // Signed out, a protected route falls back to sign-in; remember it so sign-in resumes it.
  rememberLink(next);
  // A module that is off here (the community, …) opens "Coming soon" at once (review F9).
  return systemPathFor(next, hiddenModuleAt);
}
