import { useCallback, useState, type Dispatch, type SetStateAction } from "react";

/*
 * State that belongs to one key: a selection made in one tab, a draft made for one record. When the key changes the
 * state starts again from `initial`, in the same render (no frame that shows the old value under the new key, which
 * an effect that resets it would). The rule is `keyedValue` (pure, tested); the hook only holds it.
 */

export interface Keyed<K, V> {
  key: K;
  value: V;
}

/** What is held for `key`: the same object while the key is the same, a fresh one when it changed. */
export function keyedValue<K, V>(held: Keyed<K, V>, key: K, initial: () => V): Keyed<K, V> {
  return Object.is(held.key, key) ? held : { key, value: initial() };
}

/** `initial` must be the same function every render (a module-level one), as it is read when the key changes. */
export function useKeyedState<K, V>(key: K, initial: () => V): [V, Dispatch<SetStateAction<V>>] {
  const [held, setHeld] = useState<Keyed<K, V>>(() => ({ key, value: initial() }));
  const current = keyedValue(held, key, initial);
  if (current !== held) setHeld(current);
  const set = useCallback<Dispatch<SetStateAction<V>>>(
    (next) =>
      setHeld((prev) => {
        const base = keyedValue(prev, key, initial);
        return {
          key,
          value: typeof next === "function" ? (next as (v: V) => V)(base.value) : next,
        };
      }),
    [key, initial],
  );
  return [current.value, set];
}
