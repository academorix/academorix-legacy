import { addNetworkStateListener, getNetworkStateAsync } from "expo-network";

import type { NetworkSource } from "./network-wiring.function";

/*
 * The native half of FA-14: `expo-network` adapted to the small `NetworkSource` shape that
 * `connectOnlineManager` (src/functions/network-wiring.function.ts) takes. `src/app/_layout.tsx` connects it once at
 * start, so React Query's `onlineManager` (and every `useIsOnline` gate: payment methods, extras,
 * the desk register, the emergency answer) follows the phone's real connection.
 */
export const expoNetworkSource: NetworkSource = {
  current: () => getNetworkStateAsync(),
  subscribe(listener) {
    const subscription = addNetworkStateListener(listener);
    return () => subscription.remove();
  },
};
