import { joinPathOf } from "@/lib/join-link";
import { magicLinkPathOf } from "@/lib/magic-link";
import { sharePathOf } from "@/lib/share";

/*
 * Incoming links, before expo-router matches them. Universal / app links for
 * `https://academorix.com/s/<token>` and the Arabic landing's `/ar/s/<token>` both open
 * `app/s/[token].tsx` (the snapshot carries its own locale). A magic link
 * (`https://academorix.com/auth/magic?token=…`) opens `app/magic-link.tsx`; a family invite
 * (`/join/<token>`) opens `app/join/[token].tsx`. Every other path passes through.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return sharePathOf(path) ?? joinPathOf(path) ?? magicLinkPathOf(path) ?? path;
}
