/*
 * The default cast character of a person: pure data, no React, no DOM, so the backend (the emails),
 * the web part and the phone's part all read the same rule from one place (hotfix, 29 Nov: the
 * backend must not import a UI package; ui.md "Avatars" and "J PersonAvatar").
 *
 * `@academorix/ui/person` re-exports these names for the screens; `@academorix/emails` imports them
 * from here.
 */

/**
 * The cast heads every app ships (webp; `apps/academorix/landing/public/cast`, `apps/academorix/console/public/cast`,
 * `apps/academorix/mobile/src/assets/cast`, kept byte-equal by the apps' tests). The default character of a person
 * is one of these. Append-only: never rename, reorder or remove one, or every default moves.
 */
export const CAST_IDS = [
  "char-hana",
  "char-idris",
  "char-layla",
  "char-lina",
  "char-maya",
  "char-musa",
  "char-noura",
  "char-zayd",
] as const;
export type CastId = (typeof CAST_IDS)[number];

/**
 * The default cast character of a person: FNV-1a (32 bit) over their public id, onto `CAST_IDS`.
 * Deterministic, so the same person is the same character on every screen, in every app and after
 * every reload. Only ever a public id: a name would give two people with one name one face and
 * change the face when the name is corrected.
 */
export function defaultCastId(publicId: string): CastId {
  let h = 0x811c9dc5;
  for (let i = 0; i < publicId.length; i++) {
    h ^= publicId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return CAST_IDS[h % CAST_IDS.length] ?? "char-zayd";
}
