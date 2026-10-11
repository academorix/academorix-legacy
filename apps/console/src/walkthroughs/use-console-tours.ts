import { useTours } from "@academorix/api/react";
import { useMemo } from "react";

import { useConsoleSession } from "@/lib/console-session";

import { consoleToursStore } from "./tours-store";

/** The signed-in person's Seen Records and autoplay setting (spec 053), with the local per-user copy. */
export function useConsoleTours() {
  const userId = useConsoleSession().me?.user.id ?? "anonymous";
  const store = useMemo(() => consoleToursStore(userId), [userId]);
  return useTours(store);
}
