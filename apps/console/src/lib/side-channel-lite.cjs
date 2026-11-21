"use strict";
/*
 * `side-channel` without its error-message machinery. The only importer is `qs` (through
 * @refinedev/core and @refinedev/react-router), which uses `get`, `has` and `set` and never calls
 * `assert`. The real package links object-inspect, get-intrinsic and ten more modules for the text of
 * an `assert` error (~6 KiB gzip of the first load, ACA-1974). vite.config.ts aliases `side-channel`
 * to this file. Same data model: a keyed store per channel, weak for object keys.
 */
const isObject = (key) => (typeof key === "object" && key !== null) || typeof key === "function";

module.exports = function getSideChannel() {
  let weak;
  let strong;
  const store = (key, create) => {
    if (isObject(key)) return weak || (create ? (weak = new WeakMap()) : undefined);
    return strong || (create ? (strong = new Map()) : undefined);
  };
  const channel = {
    assert(key) {
      if (!channel.has(key)) throw new TypeError("Side channel does not contain the given key");
    },
    delete(key) {
      const s = store(key, false);
      return !!s && s.delete(key);
    },
    get(key) {
      const s = store(key, false);
      return s && s.get(key);
    },
    has(key) {
      const s = store(key, false);
      return !!s && s.has(key);
    },
    set(key, value) {
      store(key, true).set(key, value);
    },
  };
  return channel;
};
