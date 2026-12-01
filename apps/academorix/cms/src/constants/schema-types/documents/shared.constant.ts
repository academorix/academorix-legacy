/** Fields shared by every localised document type. */
import { defineField, type SlugValidationContext } from "sanity";

import { apiVersion } from "#constants/env.constant";

export const languageField = defineField({
  name: "language",
  type: "string",
  readOnly: true,
  hidden: true,
});

export async function isUniquePerLanguage(
  slug: string,
  ctx: SlugValidationContext,
): Promise<boolean> {
  const { document, getClient } = ctx;
  if (!document) return true;
  const id = document._id.replace(/^drafts\./, "");
  return getClient({ apiVersion }).fetch<boolean>(
    `!defined(*[_type == $type && slug.current == $slug && coalesce(language, "en") == $language
      && !(_id in [$id, "drafts." + $id])][0]._id)`,
    { type: document._type, slug, language: (document.language as string | undefined) ?? "en", id },
  );
}
