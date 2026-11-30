import type { CastId } from "@academorix/ui/person";

/**
 * The cast heads bundled with the app (`assets/cast`, byte-equal copies of the landing's
 * `apps/academorix/landing/public/cast` heads, checked by `src/functions/__tests__/people-avatars.test.ts`). Metro needs one literal
 * `require()` per file, so the table is written out, keyed by `CAST_IDS` (`@academorix/ui/person`).
 */
/** Metro asset ids (a bundled image is a number), for expo-image's `source`. */
export const CAST_HEADS: Record<CastId, number> = {
  "char-hana": require("@/assets/cast/char-hana.webp"),
  "char-idris": require("@/assets/cast/char-idris.webp"),
  "char-layla": require("@/assets/cast/char-layla.webp"),
  "char-lina": require("@/assets/cast/char-lina.webp"),
  "char-maya": require("@/assets/cast/char-maya.webp"),
  "char-musa": require("@/assets/cast/char-musa.webp"),
  "char-noura": require("@/assets/cast/char-noura.webp"),
  "char-zayd": require("@/assets/cast/char-zayd.webp"),
};
