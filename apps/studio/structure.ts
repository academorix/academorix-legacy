/**
 * Desk structure: singletons pinned under Settings (one fixed-id document per language), then
 * one group per document type. Lists show every language; the i18n plugin's language badge
 * and "Translations" menu sit on each document.
 */
import CogIcon from "@sanity/icons/Cog";
import DocumentIcon from "@sanity/icons/Document";
import DocumentTextIcon from "@sanity/icons/DocumentText";
import MenuIcon from "@sanity/icons/Menu";
import RocketIcon from "@sanity/icons/Rocket";
import StarIcon from "@sanity/icons/Star";
import UsersIcon from "@sanity/icons/Users";
import type { ComponentType } from "react";
import type { StructureBuilder, StructureResolver } from "sanity/structure";

import { LANGUAGES } from "./env";

function localizedSingleton(S: StructureBuilder, type: string, title: string, icon: ComponentType) {
  return S.listItem()
    .id(type)
    .title(title)
    .icon(icon)
    .child(
      S.list()
        .title(title)
        .items(
          LANGUAGES.map((l) =>
            S.listItem()
              .id(`${type}-${l.id}`)
              .title(`${title} (${l.id.toUpperCase()})`)
              .icon(icon)
              .child(
                S.document()
                  .schemaType(type)
                  .documentId(`${type}-${l.id}`)
                  .initialValueTemplate(`${type}-${l.id}`)
                  .title(`${title} (${l.id.toUpperCase()})`),
              ),
          ),
        ),
    );
}

function typeGroup(S: StructureBuilder, type: string, title: string, icon: ComponentType) {
  return S.listItem()
    .id(type)
    .title(title)
    .icon(icon)
    .child(
      S.list()
        .title(title)
        .items(
          LANGUAGES.map((l) =>
            S.listItem()
              .id(`${type}-${l.id}`)
              .title(`${title} — ${l.title}`)
              .icon(icon)
              .child(
                S.documentTypeList(type)
                  .title(`${title} (${l.id.toUpperCase()})`)
                  .filter(`_type == $type && coalesce(language, "en") == $language`)
                  .params({ type, language: l.id })
                  .initialValueTemplates([S.initialValueTemplateItem(`${type}-${l.id}`)]),
              ),
          ),
        ),
    );
}

export const structure: StructureResolver = (S) =>
  S.list()
    .title("Content")
    .items([
      typeGroup(S, "page", "Pages", DocumentIcon),
      typeGroup(S, "sport", "Sports", StarIcon),
      typeGroup(S, "solution", "Solutions", UsersIcon),
      typeGroup(S, "resource", "Resources", RocketIcon),
      typeGroup(S, "legal", "Legal", DocumentTextIcon),
      S.divider(),
      S.listItem()
        .id("settings")
        .title("Settings")
        .icon(CogIcon)
        .child(
          S.list()
            .title("Settings")
            .items([
              localizedSingleton(S, "navigation", "Navigation", MenuIcon),
              localizedSingleton(S, "siteSettings", "Site settings", CogIcon),
            ]),
        ),
    ]);
