import type { OpsTemplateCardView, OpsTemplateDetailView } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  useOpsBringBackSiteTemplate,
  useOpsCreateSiteTemplate,
  useOpsEditSiteTemplate,
  useOpsNewTemplateVersion,
  useOpsPublishSiteTemplate,
  useOpsRetireSiteTemplate,
  useOpsSiteTemplate,
  useOpsSiteTemplates,
  useSupportSession,
} from "@academorix/api/react";
import { STARTER_LAYOUTS, STARTER_WORD_NAMES } from "@academorix/domain";
import { useMemo } from "react";

import { useI18n } from "./i18n";
import {
  TEMPLATE_LAYOUTS,
  type PublishPlan,
  type TemplateCard,
  type TemplateCheck,
  type TemplateDraft,
  type TemplatesActions,
  type TemplatesLoad,
  type TemplateVersion,
} from "./templates-view";
import { WORD_LOCALES, type WordLocale } from "./words-text";

/*
 * The Starter templates screen's data (Ops → Website → Templates): the server's answers over the
 * hooks of `@academorix/api/react`, mapped into the shapes of `templates-view.ts`. The server
 * decides who may read and write and what a publish needs (every language complete); this file
 * decides nothing about permission.
 */

const each = <T>(f: (l: WordLocale) => T) =>
  Object.fromEntries(WORD_LOCALES.map((l) => [l, f(l)])) as Record<WordLocale, T>;

/** A name in this language, else English, else any language it has. */
const nameIn = (text: Partial<Record<WordLocale, string>>, locale: string): string =>
  text[locale as WordLocale]?.trim() ||
  text.en?.trim() ||
  WORD_LOCALES.map((l) => text[l]).find(Boolean) ||
  "";

export function cardOf(c: OpsTemplateCardView, locale: string): TemplateCard {
  return {
    id: c.key,
    name: nameIn(c.name, locale),
    status: c.status,
    sports: c.suits.filter((s) => s !== "any"),
    sections: c.sections,
    ready: c.readiness.percent,
    gaps: c.readiness.gaps,
    version: c.live?.version ?? null,
    draft: c.draft ? String(c.draft.version) : null,
    at: c.retired?.at ?? c.shown.at,
    usedBy: c.academies,
    accent: null,
  };
}

/** What a publish would check, from the template's readiness (the server runs the same rule). */
export function planOf(d: OpsTemplateDetailView): PublishPlan {
  const checks: TemplateCheck[] = [];
  const done: WordLocale[] = [];
  for (const l of WORD_LOCALES) {
    const gaps = d.card.readiness.gaps[l];
    if (gaps.length === 0) {
      done.push(l);
      continue;
    }
    const titles = gaps.filter((g) => g === "name" || g === "description").length;
    checks.push({
      state: "gap",
      code: "language_gap",
      locale: l,
      phrases: gaps.length - titles,
      titles,
    });
  }
  if (done.length > 0) checks.push({ state: "ready", code: "languages_ready", locales: done });
  const live = d.versions.find((v) => d.card.live && v.version === d.card.live.version);
  return {
    from: d.card.live?.version ?? null,
    to: d.card.draft?.version ?? d.card.shown.version,
    changes: [],
    checks,
    keepers: live?.academies ?? 0,
  };
}

const versionsOf = (d: OpsTemplateDetailView): TemplateVersion[] =>
  d.versions.map((v) => ({
    version: v.version,
    author: { id: v.authorName, name: v.publishedByName ?? v.authorName },
    at: v.at,
    usedBy: v.academies,
    live: d.card.live?.version === v.version,
  }));

type Q<T> = { isPending: boolean; isError: boolean; error: unknown; data: T | undefined };

/** What a publish would change and check, for one template's draft. */
export function useTemplatePlan(id: string | null): Q<PublishPlan> {
  const q = useOpsSiteTemplate(id);
  return {
    isPending: id !== null && q.isPending,
    isError: q.isError,
    error: q.error,
    data: q.data ? planOf(q.data) : undefined,
  };
}

export function useTemplateVersions(id: string | null): Q<readonly TemplateVersion[]> {
  const q = useOpsSiteTemplate(id);
  return {
    isPending: id !== null && q.isPending,
    isError: q.isError,
    error: q.error,
    data: q.data ? versionsOf(q.data) : undefined,
  };
}

/** A template's draft (or live) fields for the edit drawer: every structural word, empty ones too. */
export function useTemplateDraft(id: string | null): Q<TemplateDraft> {
  const q = useOpsSiteTemplate(id);
  const data = useMemo<TemplateDraft | undefined>(() => {
    if (!q.data) return undefined;
    const c = q.data.card;
    return {
      name: each((l) => c.name[l] ?? ""),
      description: each((l) => c.description[l] ?? ""),
      suits: c.suits.filter((s) => s !== "any"),
      layout: c.layout,
      words: Object.fromEntries(
        STARTER_WORD_NAMES.map((n) => [n, each((l) => q.data!.texts.words[n]?.[l] ?? "")]),
      ),
    };
  }, [q.data]);
  return { isPending: id !== null && q.isPending, isError: q.isError, error: q.error, data };
}

const suitsOf = (suits: readonly string[]) => (suits.length === 0 ? ["any"] : [...suits]);

export function useTemplatesLoad(): TemplatesLoad {
  const { locale } = useI18n();
  const session = useSupportSession();
  const allowed = session.data?.capabilities?.includes("website_content") ?? false;
  const list = useOpsSiteTemplates({}, allowed);
  const create = useOpsCreateSiteTemplate();
  const edit = useOpsEditSiteTemplate();
  const newVersion = useOpsNewTemplateVersion();
  const publish = useOpsPublishSiteTemplate();
  const retire = useOpsRetireSiteTemplate();
  const bringBack = useOpsBringBackSiteTemplate();

  const actions: TemplatesActions = useMemo(() => {
    const saveFields = async (key: string, d: TemplateDraft) => {
      await edit.mutateAsync({
        key,
        name: d.name,
        description: d.description,
        suits: suitsOf(d.suits),
        layout: d.layout,
        words: d.words,
      });
    };
    return {
      publish: async (id, note) =>
        void (await publish.mutateAsync({ key: id, ...(note ? { note } : {}) })),
      newVersion: async (id) => void (await newVersion.mutateAsync({ key: id })),
      retire: async (id, reason) => void (await retire.mutateAsync({ key: id, reason })),
      bringBack: async (id) => void (await bringBack.mutateAsync({ key: id })),
      copy: async (id, input) =>
        void (await create.mutateAsync({
          name: { en: input.name },
          suits: suitsOf(input.sport ? [input.sport] : []),
          copyOf: id,
        })),
      create: async (d) => {
        const { key } = await create.mutateAsync({
          name: d.name,
          suits: suitsOf(d.suits),
          layout: d.layout,
        });
        await saveFields(key, d);
        return key;
      },
      saveDraft: saveFields,
      importFile: async (file) => {
        const raw = JSON.parse(await file.text()) as Partial<TemplateDraft> | null;
        if (!raw || typeof raw !== "object" || !raw.name || typeof raw.name !== "object")
          throw new Error("This file is not a template: it needs a name in each language.");
        const layout = (STARTER_LAYOUTS as readonly string[]).includes(raw.layout ?? "")
          ? (raw.layout as TemplateDraft["layout"])
          : TEMPLATE_LAYOUTS[0];
        const draft: TemplateDraft = {
          name: each((l) => String(raw.name?.[l] ?? "")),
          description: each((l) => String(raw.description?.[l] ?? "")),
          suits: Array.isArray(raw.suits) ? raw.suits.filter((s) => typeof s === "string") : [],
          layout,
          words: Object.fromEntries(
            STARTER_WORD_NAMES.map((n) => [n, each((l) => String(raw.words?.[n]?.[l] ?? ""))]),
          ),
        };
        const { key } = await create.mutateAsync({
          name: draft.name,
          suits: suitsOf(draft.suits),
          layout,
        });
        await saveFields(key, draft);
        return key;
      },
    };
    // `mutateAsync` identities are stable across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (session.isPending) return { status: "loading" };
  if (!allowed || (list.isError && isApiError(list.error, "not_found")))
    return { status: "forbidden" };
  if (list.isPending) return { status: "loading" };
  if (list.isError) return { status: "error", error: list.error, retry: () => void list.refetch() };
  return {
    status: "ready",
    cards: list.data.templates.map((c) => cardOf(c, locale)),
    noteMax: 500,
    actions,
  };
}
