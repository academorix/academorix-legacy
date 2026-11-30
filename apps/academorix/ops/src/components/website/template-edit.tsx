import {
  SITE_TEMPLATE_COLOURS,
  STARTER_DESCRIPTION_MAX,
  STARTER_TEXT_MAX,
  type SiteTemplateColour,
} from "@academorix/domain";
import { Button, Description, Input, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { PillGroup } from "@/components/website/controls";
import { BetaTag, LanguageName, useLanguageName } from "@/components/website/words-languages";
import { useI18n } from "@/components/i18n/i18n";
import { sportLabel, TEMPLATE_SPORTS } from "@/functions/sport-label.function";
import {
  draftGaps,
  draftReadiness,
  draftSavable,
  TEMPLATE_LAYOUTS,
  TEMPLATE_TINTS,
  type TemplateCard,
  type TemplateDraft,
  type TemplateLayout,
  type TemplatesActions,
} from "@/functions/templates-view.function";
import { useTemplateDraft } from "@/functions/templates-data.function";
import { dirOfLocale, isBetaByDefault, languageInfo } from "@/functions/words-languages.function";
import {
  isCoreLocale,
  SOURCE_LOCALE,
  WORD_LOCALES,
  eachLocale,
  type WordLocale,
} from "@/functions/words-text.function";
import { ActionError, Choice, MultiChoice } from "@/components/ui";

/*
 * Edit a template's draft, or make a new template: its name and description and the structural
 * words (page names, button words) in the language chosen at the top (all fifteen, English shown
 * under each field as the source, the percentage of each language beside it), the sports it suits
 * and the page structure it starts. Saving changes the draft only; nothing reaches an academy until a version is
 * published, and a published version is never changed.
 */

const blank = (): TemplateDraft => ({
  name: eachLocale(() => ""),
  description: eachLocale(() => ""),
  suits: [],
  layout: "one",
  needs: null,
  colour: "green",
  words: {},
});

type Needs = "none" | "branches" | "sports";

export function TemplateEditDrawer({
  editing,
  actions,
  onClose,
}: {
  editing: TemplateCard | "new" | null;
  actions: TemplatesActions;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = editing && editing !== "new" ? editing.id : null;
  const loaded = useTemplateDraft(id);
  const title =
    editing === "new"
      ? t("ops.templates.newTemplate")
      : editing
        ? t("ops.templates.editTitle", { name: editing.name })
        : "";
  return (
    <DetailDrawer
      eyebrow={t("ops.templates.title")}
      isOpen={editing !== null}
      title={title}
      onClose={onClose}
    >
      {editing === null ? null : id && loaded.isPending ? (
        <p className="type-small text-muted" role="status">
          {t("ops.state.loading")}
        </p>
      ) : id && loaded.isError ? (
        <ActionError error={loaded.error} />
      ) : (
        <EditForm
          key={id ?? "new"}
          actions={actions}
          id={id}
          initial={loaded.data ?? blank()}
          onClose={onClose}
        />
      )}
    </DetailDrawer>
  );
}

function EditForm({
  id,
  initial,
  actions,
  onClose,
}: {
  id: string | null;
  initial: TemplateDraft;
  actions: TemplatesActions;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState(initial);
  const [lang, setLang] = useState<WordLocale>(SOURCE_LOCALE);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const name = useLanguageName();
  const ready = draftReadiness(draft);
  const gaps = draftGaps(draft, lang);
  const dir = dirOfLocale(lang);
  const source = lang !== SOURCE_LOCALE;
  const sourceLine = (en: string) => (
    <>
      {t("ops.templates.sourceLabel")}{" "}
      <bdi dir="ltr" lang="en">
        {en.trim() === "" ? t("ops.templates.sourceEmpty") : en}
      </bdi>
    </>
  );
  const set = (field: "name" | "description", l: WordLocale, v: string) =>
    setDraft((d) => ({ ...d, [field]: { ...d[field], [l]: v } }));
  const complete = draftSavable(draft);
  const save = async () => {
    setPending(true);
    setFailure(null);
    try {
      if (id) await actions.saveDraft(id, draft);
      else await actions.create(draft);
      onClose();
    } catch (e) {
      setFailure(e);
    } finally {
      setPending(false);
    }
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete) void save();
      }}
    >
      <div className="space-y-2">
        <PillGroup<string>
          label={t("ops.templates.editLanguage")}
          options={WORD_LOCALES.map((l) => ({
            id: l as string,
            label: (
              <>
                <bdi dir={dirOfLocale(l)} lang={l}>
                  {languageInfo(l).nativeName}
                </bdi>
                {ready[l] < 100 ? (
                  <span className="tabular-nums text-muted">{` ${ready[l]}%`}</span>
                ) : null}
              </>
            ),
          }))}
          value={lang}
          onChange={(next) => setLang(next as WordLocale)}
        />
        <p className="flex flex-wrap items-center gap-2 type-caption text-muted">
          <span>
            <LanguageName locale={lang} muted />
          </span>
          {isBetaByDefault(lang) ? <BetaTag /> : null}
          <span>
            {isCoreLocale(lang) ? t("ops.templates.langRequired") : t("ops.templates.langOptional")}
          </span>
          <span className="tabular-nums" role="status">
            {gaps.length === 0
              ? t("ops.templates.langDone")
              : t("ops.templates.langGaps", { count: gaps.length })}
          </span>
        </p>
      </div>
      <TextField
        key={`name-${lang}`}
        isRequired={isCoreLocale(lang)}
        name={`name-${lang}`}
        value={draft.name[lang]}
        onChange={(v) => set("name", lang, v)}
      >
        <Label>{t("ops.templates.nameIn", { language: name(lang) })}</Label>
        <Input dir={dir} lang={lang} maxLength={STARTER_TEXT_MAX} />
        {source ? <Description>{sourceLine(draft.name.en)}</Description> : null}
      </TextField>
      <TextField
        key={`description-${lang}`}
        name={`description-${lang}`}
        value={draft.description[lang]}
        onChange={(v) => set("description", lang, v)}
      >
        <Label>{t("ops.templates.descriptionIn", { language: name(lang) })}</Label>
        <TextArea dir={dir} lang={lang} maxLength={STARTER_DESCRIPTION_MAX} rows={2} />
        {source ? <Description>{sourceLine(draft.description.en)}</Description> : null}
      </TextField>
      <MultiChoice
        label={t("ops.templates.copySports")}
        options={TEMPLATE_SPORTS.map((k) => ({ id: k, label: sportLabel(k, locale) }))}
        value={draft.suits}
        onChange={(suits) => setDraft((d) => ({ ...d, suits }))}
      />
      <Choice<TemplateLayout>
        label={t("ops.templates.layoutLabel")}
        options={TEMPLATE_LAYOUTS.map((l) => ({ id: l, label: t(`ops.templates.layout.${l}`) }))}
        value={draft.layout}
        onChange={(layout) => setDraft((d) => ({ ...d, layout }))}
      />
      <Choice<SiteTemplateColour>
        label={t("ops.templates.colourLabel")}
        options={SITE_TEMPLATE_COLOURS.map((c) => ({
          id: c,
          label: t(`ops.templates.colour.${c}`),
          mark: (
            <span
              aria-hidden
              className="size-3 rounded-xs border border-separator"
              style={{ background: TEMPLATE_TINTS[c].accent }}
            />
          ),
        }))}
        value={draft.colour}
        onChange={(colour) => setDraft((d) => ({ ...d, colour }))}
      />
      <Choice<Needs>
        label={t("ops.templates.needsLabel")}
        options={(["none", "branches", "sports"] as const).map((n) => ({
          id: n,
          label: t(`ops.templates.needs.${n}`),
        }))}
        value={draft.needs?.what ?? "none"}
        onChange={(n) =>
          setDraft((d) => ({
            ...d,
            needs: n === "none" ? null : { what: n, min: d.needs?.min ?? 2 },
          }))
        }
      />
      {draft.needs ? (
        <TextField
          name="needs-min"
          value={String(draft.needs.min)}
          onChange={(v) =>
            setDraft((d) =>
              d.needs
                ? {
                    ...d,
                    needs: {
                      ...d.needs,
                      min: Math.min(20, Math.max(1, Math.trunc(Number(v.replace(/\D/g, ""))) || 1)),
                    },
                  }
                : d,
            )
          }
        >
          <Label>
            {t("ops.templates.needsMin", { what: t(`ops.templates.needs.${draft.needs.what}`) })}
          </Label>
          <Input inputMode="numeric" maxLength={2} />
        </TextField>
      ) : null}
      {Object.keys(draft.words).length > 0 ? (
        <fieldset className="space-y-3">
          <legend className="type-small font-semibold">{t("ops.templates.wordsLegend")}</legend>
          {Object.entries(draft.words).map(([key, text]) => (
            <TextField
              key={`${key}-${lang}`}
              name={`${key}-${lang}`}
              value={text[lang]}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  words: { ...d.words, [key]: { ...d.words[key]!, [lang]: v } },
                }))
              }
            >
              <Label>{t.dynamic(`ops.templates.word.${key}`, key)}</Label>
              <Input dir={dir} lang={lang} maxLength={STARTER_TEXT_MAX} />
              {source ? <Description>{sourceLine(draft.words[key]?.en ?? "")}</Description> : null}
            </TextField>
          ))}
        </fieldset>
      ) : null}
      <p className="type-caption text-muted">{t("ops.templates.editNote")}</p>
      <ActionError error={failure} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onPress={onClose}>
          {t("ops.tenants.cancel")}
        </Button>
        <Button isDisabled={!complete} isPending={pending} type="submit" variant="primary">
          {id ? t("ops.templates.saveDraft") : t("ops.templates.makeTemplate")}
        </Button>
      </div>
    </form>
  );
}
