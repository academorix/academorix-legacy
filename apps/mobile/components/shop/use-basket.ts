/*
 * React binding for the basket store (`basket-store.ts`): one module-level store, read with
 * `useSyncExternalStore`, so the product page, the shop home and the basket agree.
 */
import { useCallback, useSyncExternalStore } from "react";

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

/** The signed-in user's basket lines and the three ways to change them. */
export function useBasket(userId: string | null | undefined) {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const lines = userId && snap.userId === userId ? snap.lines : NONE;
  const add = useCallback(
    (line: Parameters<typeof addLine>[2]) => {
      if (userId) publish(addLine(state, userId, line));
    },
    [userId],
  );
  const setQuantity = useCallback(
    (key: string, quantity: number) => {
      if (userId) publish(setLineQuantity(state, userId, key, quantity));
    },
    [userId],
  );
  const remove = useCallback(
    (key: string) => {
      if (userId) publish(removeLine(state, userId, key));
    },
    [userId],
  );
  return { lines, add, setQuantity, remove };
}
