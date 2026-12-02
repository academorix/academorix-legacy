/**
 * The people's faces inside a product screen (owner, 15 Nov: the new character is the only athlete face
 * everywhere; apps/academorix/docs/src/internal/standards/ui.md "Avatars"; ACA-2814: one face per
 * name, so a name and its face can never drift apart).
 *
 * A captured screen draws its people as `<img class="av ...">` whose picture is the canvas's old drawn head
 * (an SVG) and whose `alt` is usually empty, with the person's name written beside it. Here every face of
 * a shot is chosen by ONE rule, `faceFor`, from the name the picture belongs to (its `alt`, else the first
 * text after it):
 *
 * - a cast athlete (Hana, Idris, Layla, Lina, Maya, Musa, Noura, Zayd) wears their own character;
 * - a guardian on an old drawn head wears the brand's drawn guardian, never a child's character, and
 *   so does every other adult a shot can only name by what they do: a relative on a pickup list, and
 *   the payer of an invoice ("Fatima Al Zaabi · INV-2026-1163 · Card", the Stripe payout row; ACA-3126);
 * - any other name wears the character its name hashes to, so the same name is the same face in every
 *   row and every shot; a head with no name falls back to a hash of the old picture's address;
 * - a staff member with an official library photo (`STAFF_PHOTOS`) wears that photo wherever the shot
 *   names them, so a toast never shows another person's photograph. Other photographs (`/photos/...`)
 *   are adults and are never turned into a character.
 *
 * The pickup dialog's collector photo (`.att-photo`) was captured as an empty box with a person glyph:
 * it shows the drawn guardian too (`collectorPhotos`), never a stock photo (ACA-2814 item 5).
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

/** The drawn guardian of the brand's role avatars (`public/brand/avatars`). */
export const GUARDIAN_HEAD = "/brand/avatars/guardian.svg";

/**
 * Staff with an official photo, by the full name the shots write (titles such as "Dr" aside). The
 * pairs are the ones the shots already show beside the name; one person, one photo.
 */
export const STAFF_PHOTOS: Readonly<Record<string, string>> = {
  "Khalid Al Mansoori": "/photos/img-034.webp",
  "Mariam Saleh": "/photos/img-036.webp",
  "Omar Haddad": "/photos/img-038.webp",
  "Sara Nasser": "/photos/img-040.webp",
  "Leila Farouk": "/photos/img-042.webp",
  "Noor Kareem": "/photos/img-048.webp",
};

/** The words under a name that make the person an adult (their role on the list). */
const ADULT_ROLE = /^(?:Guardian|Parent|Mother|Father|Relative)\b/i;

/** A payer's line: the name, then the invoice it pays ("Fatima Al Zaabi · INV-2026-1163 · Card"). */
const PAYER = /\bINV-\d/;

/** FNV-1a: stable across builds and machines. */
function stable(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

const castHead = (id: string) => `/cast/${id}.webp`;

/** A name without a title in front ("Dr Leila Farouk" → "Leila Farouk"). */
const bare = (name: string) => name.replace(/^(?:Dr\.?|Coach|Mr\.?|Mrs\.?|Ms\.?)\s+/i, "").trim();

/** The staff member a text starts with, if they have an official photo. */
function staffPhoto(name: string): string | undefined {
  const n = bare(name);
  for (const [who, src] of Object.entries(STAFF_PHOTOS)) {
    if (n === who || n.startsWith(`${who} `) || n.startsWith(`${who},`)) return src;
  }
  return undefined;
}

/**
 * The one face a named person wears in a shot.
 *
 * @param name - the person's name as the shot writes it ("Maya H.", "Dr Leila Farouk"); "" if none
 * @param role - the line written under the name ("Guardian · 2 children"), if any
 * @param oldSrc - the picture the shot was captured with (the fallback seed, and a photo's own path)
 * @returns the picture's new address
 */
export function faceFor(name: string, role: string, oldSrc: string): string {
  const photo = oldSrc.startsWith("/photos/");
  const staff = name ? staffPhoto(name) : undefined;
  if (photo) return staff ?? oldSrc;
  if (staff) return staff;
  const given = /^[^\s,.·]+/.exec(bare(name))?.[0]?.toLowerCase() ?? "";
  const own = CAST_HEADS.find((id) => id === `char-${given}`);
  if (own) return castHead(own);
  if (ADULT_ROLE.test(role.trim()) || PAYER.test(name)) return GUARDIAN_HEAD;
  const seed = bare(name) || oldSrc;
  return castHead(CAST_HEADS[stable(seed) % CAST_HEADS.length]!);
}

/** `<img class="av ..." src="<an SVG>">`: the canvas's old drawn head, in the file form or the inline form. */
const OLD_HEAD = /^(?:\/shots\/_blob\/[0-9a-f]+\.svg|data:image\/svg\+xml.*)$/;
const IMG = /<img\b[^>]*>/g;

/** Text an HTML fragment shows, piece by piece (entities left as they are: names have none). */
function texts(html: string): string[] {
  return html
    .split(/<[^>]*>/)
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** The collector photo slot of the pickup dialog as captured: an empty box with a person glyph. */
const EMPTY_COLLECTOR = /<span class="att-photo"><svg\b[^>]*>[\s\S]*?<\/svg><\/span>/g;

/** The picture fills the slot (inline: live-shots.css is generated from the board). */
const COLLECTOR_PIC = "width: 100%; height: 100%; object-fit: cover; border-radius: inherit";

/**
 * The pickup dialog's collector photo, drawn: the brand's drawn guardian stands in the empty slot
 * (the person on a pickup list is an adult), never a stock photo and never a child's character.
 *
 * @param html - a shot's markup
 * @returns the markup with each empty collector slot filled
 */
export function collectorPhotos(html: string): string {
  if (!html.includes("att-photo")) return html;
  return html.replace(
    EMPTY_COLLECTOR,
    `<span class="att-photo"><img class="att-pic" src="${GUARDIAN_HEAD}" alt="" loading="lazy" decoding="async" style="${COLLECTOR_PIC}"></span>`,
  );
}

/**
 * Every face of a shot, chosen by `faceFor`, once the empty collector slots are filled.
 *
 * @param input - a shot's markup
 * @returns the markup with each old drawn head (and a mismatched staff photo) replaced
 */
export function characterHeads(input: string): string {
  const html = collectorPhotos(input);
  if (!html.includes("<img")) return html;
  return html.replace(IMG, (tag: string, at: number) => {
    const src = /\bsrc="([^"]*)"/.exec(tag)?.[1];
    if (!src) return tag;
    const head = /\bclass="av(?:\s[^"]*)?"/.test(tag) && OLD_HEAD.test(src);
    if (!head && !src.startsWith("/photos/")) return tag;
    // The name this picture belongs to: its own alt, else the text right after it (up to the next picture).
    const after = html.slice(at + tag.length, at + tag.length + 600).split(/<img\b/)[0] ?? "";
    const near = texts(after);
    const alt = /\balt="([^"]*)"/.exec(tag)?.[1]?.trim() ?? "";
    const name = alt.replace(/,.*$/, "") || near[0] || "";
    const role = alt ? (near.find((t) => t !== alt && !alt.startsWith(t)) ?? "") : (near[1] ?? "");
    const next = faceFor(name, role, src);
    return next === src ? tag : tag.replace(`src="${src}"`, `src="${next}"`);
  });
}
