/**
 * GROQ for every content loader. Types are generated from these by `sanity typegen`
 * (`pnpm --filter @academorix/studio typegen` → `./sanity.types.ts`).
 *
 * Each document query also counts the documents of its type, so the loader can tell "the
 * dataset has no content of this type yet" (serve the local fallback) from "this slug does not
 * exist" (404); `langCount` tells a locale with no translations of the type yet (serve the local
 * stub) from one whose translation of this slug is missing (serve English, marked pending).
 */
import { defineQuery } from "next-sanity";

export const DOC_BY_SLUG_QUERY = defineQuery(`{
  "doc": *[_type in ["page", "sport", "solution", "resource", "legal"] && _type == $type && slug.current == $slug && coalesce(language, "en") == $language][0]{
    ...,
    "slug": slug.current
  },
  "count": count(*[_type == $type]),
  "langCount": count(*[_type == $type && coalesce(language, "en") == $language])
}`);

export const DOCS_BY_TYPE_QUERY = defineQuery(`{
  "docs": *[_type in ["page", "sport", "solution", "resource", "legal"] && _type == $type && coalesce(language, "en") == $language && defined(slug.current)]
    | order(_createdAt asc, _id asc){
      ...,
      "slug": slug.current
    },
  "count": count(*[_type == $type])
}`);

export const NAVIGATION_QUERY =
  defineQuery(`*[_type == "navigation" && coalesce(language, "en") == $language][0]{
  ...,
  menus[]{
    ...,
    "featured": featured[0]{
      ...,
      "kind": select(
        _type == "navFeaturedAi" => "ai",
        _type == "navFeaturedPreview" => "preview",
        _type == "navFeaturedWhatsNew" => "whatsNew",
        _type == "navFeaturedTrust" => "trust",
        _type == "navFeaturedEngine" => "engine"
      )
    }
  }
}`);

export const SITE_SETTINGS_QUERY =
  defineQuery(`*[_type == "siteSettings" && coalesce(language, "en") == $language][0]{
  siteName,
  description,
  ogImage
}`);
