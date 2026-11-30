import { rememberLink, systemPathFor } from "@/src/functions/deep-link.function";
import { joinPathOf } from "@/src/functions/join-link.function";
import { magicLinkPathOf } from "@/src/functions/magic-link.function";
import { hiddenModuleAt } from "@/src/functions/modules.function";
import { sharePathOf } from "@/src/functions/share.function";

/*
 * Incoming links, before expo-router matches them. Universal / app links for
 * `https://academorix.com/s/<token>` and the Arabic landing's `/ar/s/<token>` both open
 * `src/app/s/[token].tsx` (the snapshot carries its own locale). A magic link
 * (`https://academorix.com/auth/magic?token=…`) opens `src/app/magic-link.tsx`; a family invite
 * (`/join/<token>`) opens `src/app/join/[token].tsx`. Every other path passes through, and one that
 * needs a session is remembered so it opens after sign-in (spec 050, 16.4). A path whose module
 * is off here opens "Coming soon" directly.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const next = sharePathOf(path) ?? joinPathOf(path) ?? magicLinkPathOf(path) ?? path;
  // Signed out, a protected route falls back to sign-in; remember it so sign-in resumes it.
  rememberLink(next);
  // A module that is off here (the community, …) opens "Coming soon" at once (review F9).
  return systemPathFor(next, hiddenModuleAt);
}
