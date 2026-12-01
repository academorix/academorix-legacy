import { documentInternationalization } from "@sanity/document-internationalization";
import { visionTool } from "@sanity/vision";
import { defineConfig, type DocumentBadgeComponent, type Template } from "sanity";
import { presentationTool } from "sanity/presentation";
import { structureTool } from "sanity/structure";

import {
  apiVersion,
  BASE_LANGUAGE,
  dataset,
  LANGUAGES,
  previewOrigin,
  projectId,
} from "./src/constants/env.constant";
import { resolve } from "./src/functions/presentation/resolve.function";
import {
  CONSOLE_CONTENT_TYPES,
  HELP_TYPES,
  LIBRARY_TYPES,
  PAGE_BUILDER_TYPES,
  SINGLETON_TYPES,
  schemaTypes,
} from "./src/constants/schema-types";
import {
  isPinnedTemplate,
  isRepoPinned,
  isWriteAction,
  REPO_PINNED_NOTE,
} from "./src/constants/schema-types/documents/repo-pinned.constant";
import { structure } from "./src/functions/structure.function";

/** The footer badge of a document the site serves from the repo, never from the dataset. */
const RepoPinnedBadge: DocumentBadgeComponent = () => ({
  label: "Read-only: from repo",
  title: REPO_PINNED_NOTE,
  color: "warning",
});

const TRANSLATED_TYPES: readonly string[] = [
  ...PAGE_BUILDER_TYPES,
  ...LIBRARY_TYPES,
  ...HELP_TYPES,
  ...CONSOLE_CONTENT_TYPES,
];
const LOCALIZED_TYPES: readonly string[] = [...TRANSLATED_TYPES, ...SINGLETON_TYPES];

export default defineConfig({
  name: "academorix-web",
  title: "Academorix Web",
  projectId,
  dataset,

  plugins: [
    structureTool({ structure }),
    presentationTool({
      resolve,
      previewUrl: {
        origin: previewOrigin,
        previewMode: { enable: "/api/draft-mode/enable", disable: "/api/draft-mode/disable" },
      },
      allowOrigins: ["http://localhost:*"],
    }),
    documentInternationalization({
      supportedLanguages: [...LANGUAGES],
      // Singletons are localised by fixed id (`navigation-ar`), not by the plugin.
      schemaTypes: [...TRANSLATED_TYPES],
      languageField: "language",
    }),
    visionTool({ defaultApiVersion: apiVersion }),
  ],

  schema: {
    types: schemaTypes,
    // Every new document is born with its language: the i18n plugin adds `<type>-en` / `<type>-ar`
    // templates for the page-builder types; the singletons get the same here. The default
    // language-less template of every localised type is dropped.
    templates: (prev): Template[] => [
      ...prev.filter((t) => !(LOCALIZED_TYPES.includes(t.schemaType) && t.id === t.schemaType)),
      ...SINGLETON_TYPES.flatMap((schemaType) =>
        LANGUAGES.map((l) => ({
          id: `${schemaType}-${l.id}`,
          title: `${schemaType} (${l.id.toUpperCase()})`,
          schemaType,
          value: { language: l.id },
        })),
      ),
    ],
  },

  document: {
    // Singletons cannot be created from the global "New document" menu or duplicated. Legal
    // documents are never created here at all (`src/constants/schema-types/documents/repo-pinned.constant.ts`).
    newDocumentOptions: (prev, { creationContext }) => {
      const creatable = prev.filter((item) => !isPinnedTemplate(item.templateId));
      return creationContext.type === "global"
        ? creatable.filter(
            (item) =>
              !SINGLETON_TYPES.some((t) => item.templateId.startsWith(`${t}-`)) &&
              !item.templateId.endsWith("-parameterized") &&
              item.templateId.endsWith(`-${BASE_LANGUAGE}`),
          )
        : creatable;
    },
    // A legal document or the /legal index is served from the repo (apps/academorix/docs/src/internal/policies/legal/v1.0.2): no action
    // that writes (publish, unpublish, discard, duplicate, delete, restore, schedule).
    actions: (prev, { schemaType, documentId }) => {
      if (isRepoPinned(schemaType, documentId))
        return prev.filter(({ action }) => !isWriteAction(action));
      return (SINGLETON_TYPES as readonly string[]).includes(schemaType)
        ? prev.filter(({ action }) => action !== "duplicate" && action !== "delete")
        : prev;
    },
    // The read-only note, on every pinned document's footer.
    badges: (prev, { schemaType, documentId }) =>
      isRepoPinned(schemaType, documentId) ? [...prev, RepoPinnedBadge] : prev,
  },
});
