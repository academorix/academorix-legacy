import type { PeerView } from "@academorix/collaboration";
import { createContext, useContext } from "react";

/*
 * The other members on the shared live draft (`sites.coedit`, plan §18.7), for the section rows'
 * "Editing" markers. Null outside the shared draft: with the flag off every marker renders nothing.
 */

const CoeditPeers = createContext<readonly PeerView[] | null>(null);

export const CoeditPeersProvider = CoeditPeers.Provider;

/** The others on the shared draft, or null when the editor is not co-editing. */
export function useCoeditPeers(): readonly PeerView[] | null {
  return useContext(CoeditPeers);
}
