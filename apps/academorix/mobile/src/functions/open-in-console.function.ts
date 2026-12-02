import * as Linking from "expo-linking";

import { consoleLink, handoffLink, type ConsoleTarget } from "./console-url.function";
import { identity } from "./identity.function";

/**
 * "Open in console" (spec 054 OD-4, owner decision 2026-10-18): Safari opens the record already
 * signed in, through a one-time handoff token for this session's user and academy. If minting
 * fails (offline, older backend, support session) it opens the plain link instead: Safari's own
 * console cookie, or sign-in that keeps the path. Never throws: false means no browser took the
 * link (the caller says so; a copy-link fallback needs a clipboard module, not installed).
 */
export async function openInConsole(
  target: ConsoleTarget,
  workspaceSlug: string,
): Promise<boolean> {
  const plain = consoleLink(target, workspaceSlug);
  const handoff = await identity
    .consoleHandoff()
    .then(({ token }) => handoffLink(target, token))
    .catch(() => null);
  const url = handoff ?? plain;
  if (!url) return false;
  return Linking.openURL(url).then(
    () => true,
    () => false,
  );
}
