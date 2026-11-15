import {
  SITE_TEMPLATE_COLOURS,
  STARTER_DESCRIPTION_MAX,
  STARTER_TEXT_MAX,
  type SiteTemplateColour,
} from "@academorix/domain";
import { Button, Input, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer";
import { useI18n } from "@/lib/i18n";
import { sportLabel, TEMPLATE_SPORTS } from "@/lib/sport-label";
import {
  TEMPLATE_LAYOUTS,
  TEMPLATE_TINTS,
  type TemplateCard,
  type TemplateDraft,
  type TemplateLayout,
  type TemplatesActions,
} from "@/lib/templates-view";
import { useTemplateDraft } from "@/lib/templates-data";
import { WORD_LOCALES, type WordLocale } from "@/lib/words-text";
import { ActionError, Choice, MultiChoice } from "@/ui";

/*
 * Edit a template's draft, or make a new template: its name and description in each language,
 * the sports it suits, the page structure it starts and the structural words (page names, button
 * words) it places. Saving changes the draft only; nothing reaches an academy until a version is
 * published, and a published version is never changed.
 */

const blank = (): TemplateDraft => ({
  name: { en: "", ar: "", ru: "" },
  description: { en: "", ar: "", ru: "" },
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
        <p className="text-sm text-muted" role="status">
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
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const set = (field: "name" | "description", l: WordLocale, v: string) =>
    setDraft((d) => ({ ...d, [field]: { ...d[field], [l]: v } }));
  const complete = WORD_LOCALES.every((l) => draft.name[l].trim() !== "");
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
      {WORD_LOCALES.map((l) => (
        <TextField
          key={`name-${l}`}
          isRequired
          name={`name-${l}`}
          value={draft.name[l]}
          onChange={(v) => set("name", l, v)}
        >
          <Label>{t("ops.templates.nameIn", { language: t(`ops.words.lang.${l}`) })}</Label>
          <Input dir={l === "ar" ? "rtl" : "ltr"} lang={l} maxLength={STARTER_TEXT_MAX} />
        </TextField>
      ))}
      {WORD_LOCALES.map((l) => (
        <TextField
          key={`description-${l}`}
          name={`description-${l}`}
          value={draft.description[l]}
          onChange={(v) => set("description", l, v)}
        >
          <Label>{t("ops.templates.descriptionIn", { language: t(`ops.words.lang.${l}`) })}</Label>
          <TextArea
            dir={l === "ar" ? "rtl" : "ltr"}
            lang={l}
            maxLength={STARTER_DESCRIPTION_MAX}
            rows={2}
          />
        </TextField>
      ))}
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
              className="size-3 rounded-full border border-separator"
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
          <legend className="text-sm font-semibold">{t("ops.templates.wordsLegend")}</legend>
          {Object.entries(draft.words).map(([key, text]) => (
            <div key={key} className="space-y-2 rounded-control bg-surface-secondary p-3">
              <p className="text-xs font-semibold text-muted">
                {t.dynamic(`ops.templates.word.${key}`, key)}
              </p>
              {WORD_LOCALES.map((l) => (
                <TextField
                  key={l}
                  aria-label={`${t.dynamic(`ops.templates.word.${key}`, key)} · ${t(`ops.words.lang.${l}`)}`}
                  name={`${key}-${l}`}
                  value={text[l]}
                  onChange={(v) =>
                    setDraft((d) => ({
                      ...d,
                      words: { ...d.words, [key]: { ...d.words[key]!, [l]: v } },
                    }))
                  }
                >
                  <Input dir={l === "ar" ? "rtl" : "ltr"} lang={l} maxLength={STARTER_TEXT_MAX} />
                </TextField>
              ))}
            </div>
          ))}
        </fieldset>
      ) : null}
      <p className="text-xs text-muted">{t("ops.templates.editNote")}</p>
      <ActionError error={failure} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="tertiary" onPress={onClose}>
          {t("ops.tenants.cancel")}
        </Button>
        <Button isDisabled={!complete} isPending={pending} type="submit" variant="primary">
          {id ? t("ops.templates.saveDraft") : t("ops.templates.makeTemplate")}
        </Button>
      </div>
    </form>
  );
}
