import { sharePathOf } from "@/lib/share";

/*
 * Incoming links, before expo-router matches them. Universal / app links for
 * `https://academorix.com/s/<token>` and the Arabic landing's `/ar/s/<token>` both open
 * `app/s/[token].tsx` (the snapshot carries its own locale). Every other path passes through.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return sharePathOf(path) ?? path;
}
