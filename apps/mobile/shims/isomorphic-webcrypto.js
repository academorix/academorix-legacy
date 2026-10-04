// Metro alias for `isomorphic-webcrypto/src/react-native`, which lib0 (Yjs, via the shared
// collaboration hooks) requires on React Native but no package here provides. lib0 only needs
// secure random bytes; expo-crypto supplies them. `subtle` is unused on mobile.
const { getRandomValues } = require("expo-crypto");

module.exports = {
  ensureSecure() {},
  getRandomValues: (array) => getRandomValues(array),
  subtle: globalThis.crypto?.subtle,
};
