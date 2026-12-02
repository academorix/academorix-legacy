import type { OpsTemplateCardView, OpsTemplateDetailView } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  useApi,
  useOpsBringBackSiteTemplate,
  useOpsCreateSiteTemplate,
  useOpsEditSiteTemplate,
  useOpsImportSiteTemplate,
  useOpsNewTemplateVersion,
  useOpsPublishSiteTemplate,
  useOpsRetireSiteTemplate,
  useOpsSiteTemplate,
  useOpsSiteTemplates,
  useSupportSession,
} from "@academorix/api/react";
import {
  parseTemplateExportText,
  STARTER_WORD_NAMES,
  type TemplateExportFile,
} from "@academorix/domain";
import { useMemo } from "react";

import { useI18n } from "../components/i18n/i18n";
import {
  ImportFileError,
  type PublishPlan,
  type TemplateCard,
  type TemplateCheck,
  type TemplateDraft,
  type TemplatesActions,
  type TemplatesLoad,
  type TemplateVersion,
} from "./templates-view.function";
import { eachLocale, WORD_LOCALES, type WordLocale } from "./words-text.function";

/*
 * The Starter templates screen's data (Ops → Website → Templates): the server's answers over the
 * hooks of `@academorix/api/react`, mapped into the shapes of `templates-view.ts`. The server
 * decides who may read and write and what a publish needs (every language complete); this file
 * decides nothing about permission.
 */

const each = eachLocale;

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
    names: each((l) => c.name[l] ?? ""),
    status: c.status,
    sports: c.suits.filter((s) => s !== "any"),
    sections: c.sections,
    ready: c.readiness.percent,
    gaps: c.readiness.gaps,
    version: c.live?.version ?? null,
    draft: c.draft ? String(c.draft.version) : null,
    at: c.retired?.at ?? c.shown.at,
    usedBy: c.academies,
    colour: c.colour,
  };
}

/**
 * What a publish would change and check, as the server answers it: the draft against the live
 * version (Changed / Added / Updated) and the checks the server makes (every language ready, every
 * text within its limit). The server runs the same checks when the publish is sent.
 */
export function planOf(d: OpsTemplateDetailView): PublishPlan {
  const checks: TemplateCheck[] = [];
  const done: WordLocale[] = [];
  const optional: WordLocale[] = [];
  for (const c of d.checks) {
    if (c.check === "limits") {
      checks.push(
        c.ok
          ? { state: "ready", code: "limits_ok" }
          : { state: "gap", code: "limits", names: c.names },
      );
    } else if (c.check !== "language_ready") {
      // A check added on the server after this screen was written: shown by its name, never dropped.
      const other = c as { check: string; ok: boolean };
      checks.push({ state: other.ok ? "ready" : "gap", code: "other", name: other.check });
    } else if (c.ok) {
      done.push(c.locale);
    } else if (c.optional) {
      // A language beyond English, Arabic and Russian is optional: its gap is said, never a stop.
      optional.push(c.locale);
    } else {
      checks.push({
        state: "gap",
        code: "language_gap",
        locale: c.locale,
        phrases: c.missingWords,
        titles: c.missingTitles,
      });
    }
  }
  if (optional.length > 0)
    checks.push({ state: "warning", code: "languages_optional_gap", locales: optional });
  if (done.length > 0) checks.unshift({ state: "ready", code: "languages_ready", locales: done });
  const live = d.versions.find((v) => d.card.live && v.version === d.card.live.version);
  return {
    from: d.card.live?.version ?? null,
    to: d.card.draft?.version ?? d.card.shown.version,
    changes: d.changes,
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
      needs: c.needs,
      colour: c.colour,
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
  const api = useApi();
  const create = useOpsCreateSiteTemplate();
  const importing = useOpsImportSiteTemplate();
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
        needs: d.needs,
        colour: d.colour,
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
          // A language with no name (the original had none) is left out, never sent empty.
          name: Object.fromEntries(
            Object.entries(input.names).filter(([, v]) => v.trim() !== ""),
          ) as Partial<Record<WordLocale, string>>,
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
        const read = parseTemplateExportText(await file.text());
        if (!read.ok) throw new ImportFileError(read.problem);
        const { key } = await importing.mutateAsync({ file: read.file });
        return key;
      },
      exportFile: async (id) => {
        const file: TemplateExportFile = await api.opsExportSiteTemplate(id);
        const url = URL.createObjectURL(
          new Blob([`${JSON.stringify(file, null, 2)}\n`], { type: "application/json" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = `${id}.template.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
    };
    // `mutateAsync` identities are stable across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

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
