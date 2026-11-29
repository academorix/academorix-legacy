import { useTours } from "@academorix/api/react";
import { useMemo } from "react";

import { useConsoleSession } from "@/components/console-session/console-session";

import { consoleToursStore } from "./tours-store";

/**
 * The signed-in person's Seen Records and autoplay setting (spec 053), with the local per-user
 * copy, and when their account was made (the server's `Me.user.createdAt`, null when the payload
 * has none): a brand-new account's first screens stay quiet (ACA-2229).
 */
export function useConsoleTours() {
  const user = useConsoleSession().me?.user;
  const userId = user?.id ?? "anonymous";
  const store = useMemo(() => consoleToursStore(userId), [userId]);
  return { ...useTours(store), accountCreatedAt: user?.createdAt ?? null };
}
