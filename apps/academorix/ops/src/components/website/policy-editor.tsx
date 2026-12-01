import {
  ArrowDown,
  ArrowUp,
  CircleExclamation,
  CircleInfo,
  Plus,
  TrashBin,
} from "@gravity-ui/icons";
import { Button, Description, FieldError, Input, Label, TextArea, TextField } from "@heroui/react";
import {
  SITE_POLICY_HEADING_MAX,
  SITE_POLICY_PARAGRAPH_MAX,
  SITE_POLICY_TITLE_MAX,
  type SitePolicyContent,
  type SitePolicyRecordKind,
} from "@academorix/domain";
import { stableErrorCode } from "@academorix/api";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { PillGroup } from "@/components/website/controls";
import { BetaTag, LanguageName, useLanguageName } from "@/components/website/words-languages";
import { useI18n } from "@/components/i18n/i18n";
import { issuesOf, SECTIONS_MAX } from "@/functions/policies-data.function";
import {
  blankSection,
  canAddSection,
  contentOf,
  formOf,
  issuesIn,
  policyReadiness,
  sameContent,
  type PolicyForm,
  type PolicyFormSection,
  type PolicyIssue,
  type PolicyVersion,
} from "@/functions/policies-view.function";
import { dirOfLocale, isBetaByDefault, languageInfo } from "@/functions/words-languages.function";
import {
  isCoreLocale,
  SOURCE_LOCALE,
  WORD_LOCALES,
  type WordLocale,
} from "@/functions/words-text.function";
import { PolicyTextField } from "@/components/website/policy-text-field";
import { ActionError } from "@/components/ui";

/*
 * Write the next version of a platform policy template (no board: the shape follows the Starter
 * templates editor and the Website editor's policy panel). The title and every section in the
 * language chosen at the top (all fifteen, English shown under each field as the source, the
 * percentage written beside each language); a template must be complete in English, Arabic and
 * Russian to be published, the other twelve are optional and fall back to the default language. Paragraphs are separated by a blank line. Publishing makes it the text new academies
 * start from; an academy that already published its own page keeps it and reviews what changed.
 */

export function PolicyEditorDrawer({
  kind,
  latest,
  noteMax,
  onClose,
  onPublish,
}: {
  kind: SitePolicyRecordKind | null;
  latest: PolicyVersion | null;
  noteMax: number;
  onClose: () => void;
  onPublish: (content: SitePolicyContent, note: string) => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <DetailDrawer
      wide
      eyebrow={t("ops.policies.title")}
      isOpen={kind !== null}
      title={
        kind
          ? t("ops.policies.editorTitle", {
              kind: t(`ops.policies.kind.${kind}`),
              version: (latest?.version ?? 0) + 1,
            })
          : ""
      }
      onClose={onClose}
    >
      {kind ? (
        <EditorForm
          key={`${kind}:${latest?.version ?? 0}`}
          latest={latest}
          noteMax={noteMax}
          onClose={onClose}
          onPublish={onPublish}
        />
      ) : null}
    </DetailDrawer>
  );
}

function EditorForm({
  latest,
  noteMax,
  onClose,
  onPublish,
}: {
  latest: PolicyVersion | null;
  noteMax: number;
  onClose: () => void;
  onPublish: (content: SitePolicyContent, note: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const name = useLanguageName();
  const [form, setForm] = useState<PolicyForm>(() => formOf(latest?.content ?? null));
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [tried, setTried] = useState(false);
  const [lang, setLang] = useState<WordLocale>(SOURCE_LOCALE);
  const issues = issuesOf(form);
  // The server's own list: the required languages, and any other the text has started.
  const blocking = issues;
  const unchanged = sameContent(latest?.content ?? null, form);
  const readiness = policyReadiness(contentOf(form));
  const dir = dirOfLocale(lang);
  const source = lang !== SOURCE_LOCALE;

  const setSection = (id: string, patch: (s: PolicyFormSection) => PolicyFormSection) =>
    setForm((f) => ({ ...f, sections: f.sections.map((s) => (s.id === id ? patch(s) : s)) }));
  const move = (index: number, by: -1 | 1) =>
    setForm((f) => {
      const next = [...f.sections];
      const to = index + by;
      if (to < 0 || to >= next.length) return f;
      [next[index], next[to]] = [next[to]!, next[index]!];
      return { ...f, sections: next };
    });

  const publish = async () => {
    setTried(true);
    if (blocking.length > 0 || unchanged) return;
    setPending(true);
    setFailure(null);
    try {
      await onPublish(contentOf(form), note.trim());
      onClose();
    } catch (e) {
      setFailure(e);
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void publish();
      }}
    >
      <div className="space-y-2">
        <PillGroup<string>
          label={t("ops.policies.editLanguage")}
          options={WORD_LOCALES.map((l) => {
            const bad = tried && blocking.some((i) => i.locale === l);
            return {
              id: l as string,
              label: (
                <>
                  {bad ? <CircleExclamation aria-hidden className="size-3 text-danger" /> : null}
                  <bdi dir={dirOfLocale(l)} lang={l}>
                    {languageInfo(l).nativeName}
                  </bdi>
                  {readiness.percent[l] < 100 ? (
                    <span className="tabular-nums text-muted">{` ${readiness.percent[l]}%`}</span>
                  ) : null}
                </>
              ),
            };
          })}
          value={lang}
          onChange={(next) => setLang(next as WordLocale)}
        />
        <p className="flex flex-wrap items-center gap-2 type-caption text-muted">
          <span>
            <LanguageName locale={lang} />
          </span>
          {isBetaByDefault(lang) ? <BetaTag /> : null}
          <span>
            {isCoreLocale(lang) ? t("ops.policies.langRequired") : t("ops.policies.langOptional")}
          </span>
          <span className="tabular-nums" role="status">
            {readiness.gaps[lang].length === 0
              ? t("ops.policies.langDone")
              : t("ops.policies.langGaps", { count: readiness.gaps[lang].length })}
          </span>
        </p>
      </div>

      <TextField
        key={`title-${lang}`}
        isInvalid={tried && shownIssues(issues, lang, null).length > 0}
        name={`title-${lang}`}
        value={form.title[lang]}
        onChange={(v) => setForm((f) => ({ ...f, title: { ...f.title, [lang]: v } }))}
      >
        <Label>{t("ops.policies.titleIn", { language: name(lang) })}</Label>
        <Input dir={dir} lang={lang} maxLength={SITE_POLICY_TITLE_MAX + 20} />
        {source ? (
          <Description>
            {t("ops.policies.sourceLabel")}{" "}
            <bdi dir="ltr" lang="en">
              {form.title.en.trim() || t("ops.policies.sourceEmpty")}
            </bdi>
          </Description>
        ) : null}
        <FieldError>{issueText(t, shownIssues(issues, lang, null)[0])}</FieldError>
      </TextField>

      <ol aria-label={t("ops.policies.sections")} className="space-y-4">
        {form.sections.map((s, index) => (
          <li key={s.id} className="space-y-3 rounded-surface border border-separator p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="type-small font-semibold">
                {t("ops.policies.sectionNo", { n: index + 1 })}
              </h3>
              <div className="flex items-center gap-1">
                <Button
                  isIconOnly
                  aria-label={t("ops.policies.moveUp", { n: index + 1 })}
                  isDisabled={index === 0}
                  size="sm"
                  type="button"
                  variant="ghost"
                  onPress={() => move(index, -1)}
                >
                  <ArrowUp aria-hidden className="size-4" />
                </Button>
                <Button
                  isIconOnly
                  aria-label={t("ops.policies.moveDown", { n: index + 1 })}
                  isDisabled={index === form.sections.length - 1}
                  size="sm"
                  type="button"
                  variant="ghost"
                  onPress={() => move(index, 1)}
                >
                  <ArrowDown aria-hidden className="size-4" />
                </Button>
                <Button
                  isIconOnly
                  aria-label={t("ops.policies.removeSection", { n: index + 1 })}
                  size="sm"
                  type="button"
                  variant="ghost"
                  onPress={() =>
                    setForm((f) => ({ ...f, sections: f.sections.filter((x) => x.id !== s.id) }))
                  }
                >
                  <TrashBin aria-hidden className="size-4" />
                </Button>
              </div>
            </div>
            {s.isNew ? (
              <TextField
                isInvalid={
                  tried &&
                  issuesIn(issues, { section: s.id }).some(
                    (i) =>
                      i.problem === "section_id_invalid" || i.problem === "section_id_duplicate",
                  )
                }
                name={`id-${s.id}`}
                value={s.id}
                onChange={(v) => setSection(s.id, (x) => ({ ...x, id: v.toLowerCase() }))}
              >
                <Label>{t("ops.policies.sectionId")}</Label>
                <Input dir="ltr" maxLength={40} />
                <Description>{t("ops.policies.sectionIdHint")}</Description>
                <FieldError>{t("ops.policies.problem.section_id_invalid")}</FieldError>
              </TextField>
            ) : (
              <p className="type-caption text-muted">
                {t("ops.policies.sectionIdFixed")} <code dir="ltr">{s.id}</code>
              </p>
            )}
            <SectionLanguage
              key={lang}
              issues={tried ? shownIssues(issues, lang, s.id) : []}
              locale={lang}
              section={s}
              onChange={(patch) => setSection(s.id, (x) => ({ ...x, ...patch }))}
            />
          </li>
        ))}
      </ol>
      <Button
        isDisabled={!canAddSection(form, SECTIONS_MAX)}
        size="sm"
        type="button"
        variant="secondary"
        onPress={() =>
          setForm((f) => ({ ...f, sections: [...f.sections, blankSection(f.sections)] }))
        }
      >
        <Plus aria-hidden className="size-4" />
        {t("ops.policies.addSection")}
      </Button>
      {!canAddSection(form, SECTIONS_MAX) ? (
        <p className="type-caption text-muted">
          {t("ops.policies.sectionsLimit", { max: SECTIONS_MAX })}
        </p>
      ) : null}

      <TextField name="what-changed" value={note} onChange={setNote}>
        <Label>{t("ops.policies.noteLabel")}</Label>
        <TextArea maxLength={noteMax} rows={2} />
        <Description>{t("ops.policies.noteHint", { max: noteMax })}</Description>
      </TextField>

      <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 type-small text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <p>{t("ops.policies.publishRule")}</p>
      </div>
      {tried && blocking.length > 0 ? (
        <div
          className="flex items-center gap-3 rounded-control bg-danger-soft p-3 type-small text-danger"
          role="alert"
        >
          <CircleExclamation aria-hidden className="size-4 shrink-0" />
          <span>{t("ops.policies.fixFirst", { count: blocking.length })}</span>
        </div>
      ) : null}
      {unchanged ? (
        <p className="type-caption text-muted">{t("ops.policies.nothingChanged")}</p>
      ) : null}
      <PublishFailure error={failure} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onPress={onClose}>
          {t("ops.tenants.cancel")}
        </Button>
        <Button isDisabled={unchanged} isPending={pending} type="submit" variant="primary">
          {t("ops.policies.publish", { version: (latest?.version ?? 0) + 1 })}
        </Button>
      </div>
    </form>
  );
}

function SectionLanguage({
  locale,
  section,
  issues,
  onChange,
}: {
  locale: WordLocale;
  section: PolicyFormSection;
  issues: readonly PolicyIssue[];
  onChange: (patch: Partial<Pick<PolicyFormSection, "heading" | "paragraphs">>) => void;
}) {
  const { t } = useI18n();
  const dir = dirOfLocale(locale);
  const bad = issues.length > 0;
  const english = locale !== SOURCE_LOCALE;
  return (
    <div className="space-y-2 rounded-control bg-surface-secondary p-3">
      <p className="type-caption font-semibold text-muted">
        <LanguageName locale={locale} />
      </p>
      {english ? (
        <div
          className="space-y-0.5 rounded-control border border-separator bg-surface p-2 type-caption"
          dir="ltr"
        >
          <p className="font-semibold text-muted">{t("ops.policies.sourceHeading")}</p>
          <p className="font-semibold">{section.heading.en || t("ops.policies.sourceEmpty")}</p>
          <p className="whitespace-pre-line text-muted">{section.paragraphs.en}</p>
        </div>
      ) : null}
      <TextField
        isInvalid={bad}
        name={`heading-${section.id}-${locale}`}
        value={section.heading[locale]}
        onChange={(v) => onChange({ heading: { ...section.heading, [locale]: v } })}
      >
        <Label>{t("ops.policies.heading")}</Label>
        <Input dir={dir} lang={locale} maxLength={SITE_POLICY_HEADING_MAX + 20} />
      </TextField>
      <PolicyTextField
        error={issueText(t, issues[0])}
        hint={t("ops.policies.paragraphsHint", { max: SITE_POLICY_PARAGRAPH_MAX })}
        invalid={bad}
        locale={locale}
        name={`paragraphs-${section.id}-${locale}`}
        value={section.paragraphs[locale]}
        onChange={(v) => onChange({ paragraphs: { ...section.paragraphs, [locale]: v } })}
      />
    </div>
  );
}

/**
 * A refused publish. The server names the first problem it found ("a template is written in all
 * three languages: link_unsafe"); a problem the screen has words for is said in them, anything
 * else (a step-up that failed, a network error) is the general failure with its request id.
 */
function PublishFailure({ error }: { error: unknown }) {
  const { t } = useI18n();
  if (!error) return null;
  const problem =
    stableErrorCode(error) === "marketing_policy_invalid" && error instanceof Error
      ? (error.message.split(": ").pop() ?? "")
      : "";
  if (!/^[a-z_]+$/.test(problem) || problem === "text_missing")
    return <ActionError error={error} />;
  return (
    <p className="type-small text-danger" role="alert">
      {t.dynamic(`ops.policies.problem.${problem}`, problem, {
        max:
          problem === "title_long"
            ? SITE_POLICY_TITLE_MAX
            : problem === "heading_long"
              ? SITE_POLICY_HEADING_MAX
              : SITE_POLICY_PARAGRAPH_MAX,
      })}
    </p>
  );
}

type T = ReturnType<typeof useI18n>["t"];

/** The problems to show beside a field of one language and section. */
const shownIssues = (issues: readonly PolicyIssue[], locale: WordLocale, section: string | null) =>
  issuesIn(issues, { locale, section });

/** The words for the first thing wrong (the server runs the same rules and says the same). */
function issueText(t: T, issue: PolicyIssue | undefined): string {
  if (!issue) return "";
  switch (issue.problem) {
    case "title_long":
      return t("ops.policies.problem.title_long", { max: SITE_POLICY_TITLE_MAX });
    case "heading_long":
      return t("ops.policies.problem.heading_long", { max: SITE_POLICY_HEADING_MAX });
    case "paragraph_long":
      return t("ops.policies.problem.paragraph_long", { max: SITE_POLICY_PARAGRAPH_MAX });
    default:
      return t.dynamic(`ops.policies.problem.${issue.problem}`, issue.problem);
  }
}
