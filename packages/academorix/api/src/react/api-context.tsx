import { createContext, useContext, type ReactNode } from "react";

import type { AcademorixClient } from "../client";

const ApiContext = createContext<AcademorixClient | null>(null);

/** Provides the client. The app owns the QueryClientProvider (one per app). */
export function ApiProvider({
  client,
  children,
}: {
  client: AcademorixClient;
  children: ReactNode;
}) {
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApi(): AcademorixClient {
  const c = useContext(ApiContext);
  if (!c) throw new Error("useApi must be used inside <ApiProvider>");
  return c;
}
