import { createContext, useContext, type ReactNode } from "react";

import type { OversightApi } from "../../contracts/api";

const OversightApiContext = createContext<OversightApi | null>(null);

/** Provides the client. The app owns the QueryClientProvider (one per app). */
export function OversightApiProvider({
  client,
  children,
}: {
  client: OversightApi;
  children: ReactNode;
}) {
  return <OversightApiContext.Provider value={client}>{children}</OversightApiContext.Provider>;
}

export function useOversightApi(): OversightApi {
  const c = useContext(OversightApiContext);
  if (!c) throw new Error("useOversightApi must be used inside <OversightApiProvider>");
  return c;
}
