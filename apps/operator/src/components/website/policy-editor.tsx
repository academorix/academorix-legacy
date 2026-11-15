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

import { DetailDrawer } from "@/components/detail-drawer";
import { useI18n } from "@/lib/i18n";
import { issuesOf, SECTIONS_MAX } from "@/lib/policies-data";
import {
  blankSection,
  canAddSection,
  contentOf,
  formOf,
  issuesIn,
  sameContent,
  type PolicyForm,
  type PolicyFormSection,
  type PolicyIssue,
  type PolicyVersion,
} from "@/lib/policies-view";
import { WORD_LOCALES, type WordLocale } from "@/lib/words-text";
import { PolicyTextField } from "@/components/website/policy-text-field";
import { ActionError } from "@/ui";

/*
 * Write the next version of a platform policy template (no board: the shape follows the Starter
 * templates editor and the Website editor's policy panel). The title and every section in English,
 * Arabic (right to left) and Russian; a template is written in all three languages or it cannot be
 * published. Paragraphs are separated by a blank line. Publishing makes it the text new academies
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
  const [form, setForm] = useState<PolicyForm>(() => formOf(latest?.content ?? null));
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [tried, setTried] = useState(false);
  const issues = issuesOf(form);
  const unchanged = sameContent(latest?.content ?? null, form);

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
    if (issues.length > 0 || unchanged) return;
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
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">{t("ops.policies.titleLegend")}</legend>
        {WORD_LOCALES.map((l) => (
          <TextField
            key={l}
            isInvalid={tried && issuesIn(issues, { locale: l, section: null }).length > 0}
            name={`title-${l}`}
            value={form.title[l]}
            onChange={(v) => setForm((f) => ({ ...f, title: { ...f.title, [l]: v } }))}
          >
            <Label>{t(`ops.policies.titleIn.${l}`)}</Label>
            <Input
              dir={l === "ar" ? "rtl" : "ltr"}
              lang={l}
              maxLength={SITE_POLICY_TITLE_MAX + 20}
            />
            <FieldError>
              {issueText(t, issuesIn(issues, { locale: l, section: null })[0])}
            </FieldError>
          </TextField>
        ))}
      </fieldset>

      <ol aria-label={t("ops.policies.sections")} className="space-y-4">
        {form.sections.map((s, index) => (
          <li key={s.id} className="space-y-3 rounded-surface border border-separator p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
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
              <p className="text-xs text-muted">
                {t("ops.policies.sectionIdFixed")} <code dir="ltr">{s.id}</code>
              </p>
            )}
            {WORD_LOCALES.map((l) => (
              <SectionLanguage
                key={l}
                issues={tried ? issuesIn(issues, { locale: l, section: s.id }) : []}
                locale={l}
                section={s}
                onChange={(patch) => setSection(s.id, (x) => ({ ...x, ...patch }))}
              />
            ))}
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
        <p className="text-xs text-muted">
          {t("ops.policies.sectionsLimit", { max: SECTIONS_MAX })}
        </p>
      ) : null}

      <TextField name="what-changed" value={note} onChange={setNote}>
        <Label>{t("ops.policies.noteLabel")}</Label>
        <TextArea maxLength={noteMax} rows={2} />
        <Description>{t("ops.policies.noteHint", { max: noteMax })}</Description>
      </TextField>

      <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 text-sm text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <p>{t("ops.policies.publishRule")}</p>
      </div>
      {tried && issues.length > 0 ? (
        <div
          className="flex items-center gap-3 rounded-control bg-danger-soft p-3 text-sm text-danger"
          role="alert"
        >
          <CircleExclamation aria-hidden className="size-4 shrink-0" />
          <span>{t("ops.policies.fixFirst", { count: issues.length })}</span>
        </div>
      ) : null}
      {unchanged ? <p className="text-xs text-muted">{t("ops.policies.nothingChanged")}</p> : null}
      <PublishFailure error={failure} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="tertiary" onPress={onClose}>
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
  const rtl = locale === "ar";
  const bad = issues.length > 0;
  return (
    <div className="space-y-2 rounded-control bg-surface-secondary p-3">
      <p className="text-xs font-semibold text-muted">
        {t(rtl ? "ops.words.lang.ar.rtl" : `ops.words.lang.${locale}`)}
      </p>
      <TextField
        isInvalid={bad}
        name={`heading-${section.id}-${locale}`}
        value={section.heading[locale]}
        onChange={(v) => onChange({ heading: { ...section.heading, [locale]: v } })}
      >
        <Label>{t("ops.policies.heading")}</Label>
        <Input dir={rtl ? "rtl" : "ltr"} lang={locale} maxLength={SITE_POLICY_HEADING_MAX + 20} />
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
    <p className="text-sm text-danger" role="alert">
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
