/**
 * Demo ids for the landing's sample people (CTO, 27 Nov: a person never gets initials, ui.md "J
 * PersonAvatar"). The fictional cast has no public ids, and a face is never seeded by a name, so a
 * picture numbers its people in the order they first appear: `<scope>-person-1`, `-2`, … One person
 * keeps one face everywhere in the picture and in every language (the order is the content's, not
 * the words'). Pure: the server sections call it and hand the id to `LandPerson`.
 */
export function demoPeople(
  scope: string,
  names: Iterable<string | null | undefined>,
): (name: string) => string {
  const ids = new Map<string, string>();
  for (const name of names)
    if (name && !ids.has(name)) ids.set(name, `${scope}-person-${ids.size + 1}`);
  return (name) => ids.get(name) ?? `${scope}-person-0`;
}
