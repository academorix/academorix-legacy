/**
 * The athletes' faces inside a product screen (owner, 15 Nov: the new character is the only athlete face
 * everywhere; apps/academorix/help/src/internal/standards/ui.md "Avatars").
 *
 * A captured screen draws its people as `<img class="av ...">` whose picture is the canvas's old drawn head
 * (an SVG) and whose `alt` is empty. Here each of those heads is swapped, once per shot, for one of the
 * eight characters served from `/cast`. The head is picked by a stable hash of the OLD picture's address,
 * so the same person (the same old head) wears the same character in every row and in every shot, and
 * nothing is repeated by position. Photographs (`/photos/...`) are not touched: they are adults, and an
 * adult never gets a character by hash (a guardian or staff person without a photo shows initials, which
 * needs the name; that is the generator's job, not this swap's).
 */

export const CAST_HEADS = [
  "char-hana",
  "char-idris",
  "char-layla",
  "char-lina",
  "char-maya",
  "char-musa",
  "char-noura",
  "char-zayd",
] as const;

/** FNV-1a over the old picture's address: stable across builds and machines. */
function stable(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** `<img class="av ..." src="<an SVG>">`: the canvas's old drawn head, in the file form or the inline form. */
const OLD_HEAD =
  /(<img\b[^>]*?\bclass="av(?:\s[^"]*)?"[^>]*?\bsrc=")(\/shots\/_blob\/[0-9a-f]+\.svg|data:image\/svg\+xml[^"]*)(")/g;

export function characterHeads(html: string): string {
  if (!html.includes('class="av')) return html;
  return html.replace(
    OLD_HEAD,
    (_whole, before: string, src: string, after: string) =>
      `${before}/cast/${CAST_HEADS[stable(src) % CAST_HEADS.length]}.webp${after}`,
  );
}
