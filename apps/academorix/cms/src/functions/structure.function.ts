/**
 * Desk structure: singletons pinned under Settings (one fixed-id document per language), then
 * one group per document type. Each group lists English, Arabic and Russian, then "More languages
 * (Beta)" with the twelve others (fifteen in all, `env.ts`); the i18n plugin's language badge
 * and "Translations" menu sit on each document.
 */
import BookIcon from "@sanity/icons/Book";
import CaseIcon from "@sanity/icons/Case";
import ClockIcon from "@sanity/icons/Clock";
import CogIcon from "@sanity/icons/Cog";
import DocumentIcon from "@sanity/icons/Document";
import DocumentTextIcon from "@sanity/icons/DocumentText";
import DocumentsIcon from "@sanity/icons/Documents";
import FolderIcon from "@sanity/icons/Folder";
import HelpCircleIcon from "@sanity/icons/HelpCircle";
import ImageIcon from "@sanity/icons/Image";
import PlayIcon from "@sanity/icons/Play";
import MenuIcon from "@sanity/icons/Menu";
import RocketIcon from "@sanity/icons/Rocket";
import StarIcon from "@sanity/icons/Star";
import UsersIcon from "@sanity/icons/Users";
import type { ComponentType } from "react";
import type { StructureBuilder, StructureResolver } from "sanity/structure";

import { DESK_MAIN_LANGUAGES, LANGUAGES } from "../constants/env.constant";

type Language = (typeof LANGUAGES)[number];
const MAIN = LANGUAGES.filter((l) => DESK_MAIN_LANGUAGES.includes(l.id));
const MORE = LANGUAGES.filter((l) => !DESK_MAIN_LANGUAGES.includes(l.id));

/**
 * One entry per language. With fifteen languages a flat list is long, so English, Arabic and
 * Russian sit directly in the group and the twelve other languages under "More languages (Beta)".
 */
function perLanguage(
  S: StructureBuilder,
  id: string,
  title: string,
  icon: ComponentType,
  item: (l: Language) => ReturnType<StructureBuilder["listItem"]>,
) {
  return S.list()
    .title(title)
    .items([
      ...MAIN.map(item),
      S.listItem()
        .id(`${id}-more-languages`)
        .title("More languages (Beta)")
        .icon(icon)
        .child(S.list().title(`${title}: more languages (Beta)`).items(MORE.map(item))),
    ]);
}

function localizedSingleton(S: StructureBuilder, type: string, title: string, icon: ComponentType) {
  return S.listItem()
    .id(type)
    .title(title)
    .icon(icon)
    .child(
      perLanguage(S, type, title, icon, (l) =>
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
    );
}

function typeGroup(S: StructureBuilder, type: string, title: string, icon: ComponentType) {
  return S.listItem()
    .id(type)
    .title(title)
    .icon(icon)
    .child(
      perLanguage(S, type, title, icon, (l) =>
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
      typeGroup(S, "legal", "Legal (read-only, from repo)", DocumentTextIcon),
      S.divider(),
      S.listItem()
        .id("library")
        .title("Resource library")
        .icon(BookIcon)
        .child(
          S.list()
            .title("Resource library")
            .items([
              typeGroup(S, "post", "Blog posts & guides", BookIcon),
              typeGroup(S, "helpArticle", "Help center", HelpCircleIcon),
              typeGroup(S, "template", "Templates", DocumentsIcon),
              typeGroup(S, "webinar", "Webinars", PlayIcon),
              typeGroup(S, "changelogEntry", "Changelog", ClockIcon),
              typeGroup(S, "caseStudy", "Case studies", CaseIcon),
            ]),
        ),
      S.listItem()
        .id("in-app-help")
        .title("In-app help")
        .icon(HelpCircleIcon)
        .child(
          S.list()
            .title("In-app help")
            .items([
              typeGroup(S, "helpTopic", "Help topics", HelpCircleIcon),
              typeGroup(S, "helpCategory", "Help categories", FolderIcon),
            ]),
        ),
      S.listItem()
        .id("console-content")
        .title("Console content")
        .icon(ImageIcon)
        .child(
          S.list()
            .title("Console content")
            .items([
              typeGroup(S, "signInSlide", "Sign-in slides", ImageIcon),
              typeGroup(S, "whatsNewNote", "What's new", RocketIcon),
            ]),
        ),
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
