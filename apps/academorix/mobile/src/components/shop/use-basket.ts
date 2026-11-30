/*
 * React binding for the basket store (`basket-store.ts`): one module-level store, read with
 * `useSyncExternalStore`, so the product page, the shop home and the basket agree.
 */
import { useTenant } from "@academorix/tenancy";
import { useCallback, useSyncExternalStore } from "react";

import { registerRequestKeyReset } from "@/src/functions/request-keys.function";

import {
  EMPTY_BASKET,
  addLine,
  removeLine,
  setLineQuantity,
  type BasketLine,
  type BasketState,
} from "./basket-store";

let state: BasketState = EMPTY_BASKET;
const listeners = new Set<() => void>();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const getSnapshot = () => state;
const publish = (next: BasketState) => {
  state = next;
  for (const l of listeners) l();
};

const NONE: readonly BasketLine[] = [];

// Sign-out forgets the basket with the other per-person request state.
registerRequestKeyReset(() => publish(EMPTY_BASKET));

/**
 * The signed-in user's basket lines in the active academy and the three ways to change them. The
 * basket belongs to the person AND the academy: switching academy shows an empty basket, never the
 * other academy's lines. `add` answers false when there is no owner yet (nothing was added).
 */
export function useBasket(userId: string | null | undefined) {
  const tenantId = useTenant().tenant?.id ?? null;
  const owner = userId && tenantId ? `${userId}@${tenantId}` : null;
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const lines = owner && snap.userId === owner ? snap.lines : NONE;
  const add = useCallback(
    (line: Parameters<typeof addLine>[2]): boolean => {
      if (!owner) return false;
      publish(addLine(state, owner, line));
      return true;
    },
    [owner],
  );
  const setQuantity = useCallback(
    (key: string, quantity: number) => {
      if (owner) publish(setLineQuantity(state, owner, key, quantity));
    },
    [owner],
  );
  const remove = useCallback(
    (key: string) => {
      if (owner) publish(removeLine(state, owner, key));
    },
    [owner],
  );
  return { lines, add, setQuantity, remove };
}
