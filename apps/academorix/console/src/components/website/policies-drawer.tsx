import {
  SITE_POLICY_HEADING_MAX,
  SITE_POLICY_PARAGRAPHS_MAX,
  SITE_POLICY_PARAGRAPH_MAX,
  SITE_POLICY_SECTIONS_MAX,
  SITE_POLICY_SHOWN_IN,
  SITE_POLICY_TITLE_MAX,
  SITE_TRIAL_PRICE_MAX_MINOR,
  formatMoney,
  policyProblems,
  type SitePolicyProblem,
  type SiteLocale,
  type SitePolicyContent,
  type SitePolicyRecordKind,
  type SitePolicySection,
} from "@academorix/domain";
import {
  ChevronLeft,
  CircleCheck,
  CircleInfo,
  Clock,
  Lock,
  Pencil,
  Plus,
  TrashBin,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Input, Label, Radio, RadioGroup, Skeleton, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import type { SitePreviewState } from "@academorix/api/react";
import { OverlaySheet } from "@/components/dashboard/drawer";
import { formatDate, formatDateTime } from "@/components/dashboard/format";
import { ErrorState, Notice, StatusChip, notify } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { useT } from "@/components/i18n/i18n";
import { minorToInput, parseMinor } from "@/functions/money-input.function";

import { useDrawerWidth } from "./drawer-width";
import { dirOf, type LangProps } from "./fields";
import { LanguageSwitch, useLanguageName } from "./language-switch";
import { policyLanguagesToCheck } from "./languages.ts";
import { policyProblemOf } from "./policy-markup";
import { PolicyTextField } from "./policy-text-field";
import { PolicyBlocks } from "./policy-blocks";
import { PreviewFrame } from "./preview-frame";
import type { Device } from "./website-model";
import {
  useDiscardSitePolicyDraft,
  usePublishSitePolicy,
  useRestoreSitePolicy,
  useReviewSitePolicy,
  useSaveSitePolicy,
  useSaveSiteTerms,
  useSitePolicies,
  useSitePolicy,
  useStartSitePolicy,
} from "./wording-api";
import { EditorDrawer } from "./editor-bits";

/*
 * The Policies drawer (canvas SitePolicies): the pages the website links to (privacy, refund and
 * cancellation, terms), each started from the platform's template, then the academy's own. Each is
 * read and changed here, published as a version (every publish is kept; an older one can be
 * restored as a draft), and when the platform's template moves in a way worth a look the academy
 * reviews it section by section: keep its own text or take the new wording. A website cannot go
 * live without a published privacy policy. Below, "Trial and prices": the words that say whether a
 * trial is free or what it costs and how VAT is mentioned; prices and VAT on invoices stay in
 * Finance (the rate is Finance's, never typed here). Everything here comes from the server's
 * answer; nothing decides which template or version is newest on this side.
 */

type View = { kind: SitePolicyRecordKind; mode: "edit" | "review" | "versions" } | null;

/** The words for one problem in the policy text (limits filled in). */
function problemWords(t: ReturnType<typeof useT>, p: SitePolicyProblem): string {
  return t.dynamic(`console.website.policies.problem.${p}`, p, {
    max:
      p === "title_long"
        ? SITE_POLICY_TITLE_MAX
        : p === "heading_long"
          ? SITE_POLICY_HEADING_MAX
          : p === "paragraph_long"
            ? SITE_POLICY_PARAGRAPH_MAX
            : p === "paragraphs_many"
              ? SITE_POLICY_PARAGRAPHS_MAX
              : SITE_POLICY_SECTIONS_MAX,
  });
}

export function PoliciesDrawer({
  isOpen,
  onOpenChange,
  lang,
  defaultLocale,
  siteHost,
  preview,
  origin = null,
}: LangProps & {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  siteHost: string | null;
  /** The editor's preview token and the site's origin: with both, the previews are drawn. */
  preview?: SitePreviewState;
  origin?: string | null;
}) {
  const t = useT();
  const q = useSitePolicies(isOpen);
  // A terms save reloads the two previews (they show the site's own pages with the new words).
  const [saves, setSaves] = useState(0);
  const width = useDrawerWidth("policies", "narrow", "standard");
  const [view, setView] = useState<View>(null);
  const close = (open: boolean) => {
    if (!open) setView(null);
    onOpenChange(open);
  };
  return (
    <OverlaySheet
      ariaLabel={t("console.website.policies.title")}
      isOpen={isOpen}
      size={width.size}
      onOpenChange={close}
    >
      <EditorDrawer
        cancelLabel={t("console.website.policies.close")}
        footerStart={
          <span className="type-caption text-muted">{t("console.website.words.savedAsYouGo")}</span>
        }
        headerActions={width.button}
        hideCancel={!!view}
        trail={t("console.website.policies.title")}
        title={t("console.website.policies.title")}
      >
        {view ? (
          <PolicyDetail
            defaultLocale={defaultLocale}
            lang={lang}
            mode={view.mode}
            kind={view.kind}
            onBack={() => setView(null)}
            onMode={(mode) => setView({ kind: view.kind, mode })}
          />
        ) : q.isPending ? (
          <div aria-busy className="grid gap-3">
            <Skeleton className="h-28 w-full rounded-surface" />
            <Skeleton className="h-28 w-full rounded-surface" />
          </div>
        ) : q.isError || !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <div className="grid gap-6">
            <p className="type-small text-muted">{t("console.website.policies.intro")}</p>
            {q.data.policies.map((p) => (
              <PolicyCard
                key={p.kind}
                policy={p}
                siteHost={siteHost}
                onOpen={(mode) => setView({ kind: p.kind, mode })}
              />
            ))}
            <TrialAndPrices terms={q.data.terms} onSaved={() => setSaves((n) => n + 1)} />
            {preview && origin ? (
              <TrialPreviews
                defaultLocale={defaultLocale}
                lang={lang}
                origin={origin}
                preview={preview}
                saves={saves}
                siteHost={siteHost}
              />
            ) : null}
          </div>
        )}
      </EditorDrawer>
    </OverlaySheet>
  );
}

type Summary = NonNullable<ReturnType<typeof useSitePolicies>["data"]>["policies"][number];

function PolicyCard({
  policy: p,
  siteHost,
  onOpen,
}: {
  policy: Summary;
  siteHost: string | null;
  onOpen: (mode: "edit" | "review") => void;
}) {
  const t = useT();
  const start = useStartSitePolicy();
  const name = t.dynamic(`console.website.policies.kind.${p.kind}`, p.kind);
  const places = SITE_POLICY_SHOWN_IN[p.kind]
    .map((w) => t.dynamic(`console.website.policies.shownIn.${w}`, w))
    .join(", ");
  const chip =
    p.state === "review" ? (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.website.policies.chip.review")}
        tone="warning"
      />
    ) : p.state === "published" ? (
      <StatusChip
        icon={CircleCheck}
        label={t("console.website.policies.chip.published")}
        tone="success"
      />
    ) : p.state === "editing" ? (
      <StatusChip icon={Pencil} label={t("console.website.policies.chip.editing")} tone="accent" />
    ) : (
      <StatusChip icon={Clock} label={t("console.website.policies.chip.draft")} tone="default" />
    );
  const published = p.live;
  const line1 = published
    ? t("console.website.policies.published", {
        version: published.version,
        by: published.publishedByName ?? t("console.website.policies.byUnknown"),
        at: published.publishedAt
          ? formatDateTime(published.publishedAt)
          : t("console.website.policies.atUnknown"),
      })
    : t("console.website.policies.notPublished", { version: p.template.version });
  const line2 =
    p.state === "review"
      ? t("console.website.policies.templateChanged", {
          date: formatDate(p.template.publishedAt),
          count: p.differing,
        })
      : published
        ? t("console.website.policies.upToDate", { version: p.template.version })
        : null;
  return (
    <section
      aria-label={name}
      className="grid gap-3 rounded-surface border border-separator bg-surface-secondary p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-baseline gap-2">
          <b className="type-small">{name}</b>
          <span className="type-caption text-muted" dir="ltr">
            {p.path}
          </span>
        </span>
        {chip}
      </div>
      <div className="grid gap-1">
        <span className="type-caption text-muted">{line1}</span>
        {line2 ? (
          <span
            className={clsx("type-caption", p.state === "review" ? "text-warning" : "text-muted")}
          >
            {line2}
          </span>
        ) : null}
        <span className="type-caption text-muted">
          {published
            ? t("console.website.policies.shownIn", { places })
            : t("console.website.policies.willShowIn", { places })}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {p.state === "review" ? (
          <Button size="sm" variant="secondary" onPress={() => onOpen("review")}>
            {t("console.website.policies.reviewChanges")}
          </Button>
        ) : null}
        <Button
          isPending={start.isPending}
          size="sm"
          variant="secondary"
          onPress={() => {
            // A never-started policy begins as a draft from the template; then it opens.
            if (!p.draft && !p.live)
              start.mutate(
                { kind: p.kind, from: "template" },
                { onSuccess: () => onOpen("edit"), onError: (e) => notify.apiError(e) },
              );
            else onOpen("edit");
          }}
        >
          {published ? t("console.website.policies.edit") : t("console.website.policies.readEdit")}
        </Button>
        {published && siteHost ? (
          <ExternalLink href={`https://${siteHost}${p.path}`}>
            {t("console.website.policies.viewOnSite")}
          </ExternalLink>
        ) : null}
      </div>
    </section>
  );
}

// --- one policy ------------------------------------------------------------------------------------

function PolicyDetail({
  kind,
  mode,
  onBack,
  onMode,
  lang,
  defaultLocale,
}: LangProps & {
  kind: SitePolicyRecordKind;
  mode: "edit" | "review" | "versions";
  onBack: () => void;
  onMode: (m: "edit" | "review" | "versions") => void;
}) {
  const t = useT();
  const q = useSitePolicy(kind);
  const name = t.dynamic(`console.website.policies.kind.${kind}`, kind);
  const d = q.data;
  // The language this policy is written in: the editor's to start with, any of the policy's own
  // languages (a policy is written in each language the site speaks) from the switch.
  const [picked, setPicked] = useState<SiteLocale>(lang);
  const written = d && d.locales.includes(picked) ? picked : (d?.locales[0] ?? lang);
  const state = d?.draft ? `draft${d.draft.version}` : d?.live ? "live" : "none";
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          isIconOnly
          aria-label={t("console.website.policies.back")}
          size="sm"
          variant="ghost"
          onPress={onBack}
        >
          <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
        <b className="type-small min-w-0 flex-1">{name}</b>
        {d?.draft ? (
          <StatusChip
            icon={Pencil}
            label={t("console.website.policies.chip.draftOf", { version: d.draft.version })}
            tone="default"
          />
        ) : d?.live ? (
          <StatusChip
            icon={CircleCheck}
            label={t("console.website.policies.chip.published")}
            tone="success"
          />
        ) : null}
      </div>
      <div className="flex gap-1">
        {(["edit", "versions"] as const).map((m) => (
          <Button
            key={m}
            aria-pressed={mode === m}
            size="sm"
            variant={mode === m ? "secondary" : "ghost"}
            onPress={() => onMode(m)}
          >
            {t.dynamic(`console.website.policies.tab.${m}`, m)}
          </Button>
        ))}
        {d && d.review.length > 0 ? (
          <Button
            aria-pressed={mode === "review"}
            size="sm"
            variant={mode === "review" ? "secondary" : "ghost"}
            onPress={() => onMode("review")}
          >
            {t("console.website.policies.tab.review")}
          </Button>
        ) : null}
      </div>
      {d && d.locales.length > 1 && mode !== "versions" ? (
        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitch
            ariaLabel={t("console.website.policies.language")}
            locales={d.locales}
            value={written}
            onChange={(l) => setPicked(l as SiteLocale)}
          />
        </div>
      ) : null}
      {q.isPending ? (
        <Skeleton className="h-48 w-full rounded-surface" />
      ) : q.isError || !d ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : mode === "review" ? (
        <Review
          defaultLocale={defaultLocale}
          detail={d}
          kind={kind}
          lang={written}
          onDone={() => onMode("edit")}
        />
      ) : mode === "versions" ? (
        <Versions detail={d} kind={kind} onRestored={() => onMode("edit")} />
      ) : (
        <Editor
          key={state}
          defaultLocale={defaultLocale}
          detail={d}
          kind={kind}
          lang={written}
          onDone={onBack}
        />
      )}
    </div>
  );
}

type Detail = NonNullable<ReturnType<typeof useSitePolicy>["data"]>;

const sectionId = (i: number) => `custom_${i + 1}`;

function Editor({
  kind,
  detail: d,
  lang,
  defaultLocale,
  onDone,
}: LangProps & { kind: SitePolicyRecordKind; detail: Detail; onDone: () => void }) {
  const t = useT();
  const languageName = useLanguageName();
  const save = useSaveSitePolicy();
  const publish = usePublishSitePolicy();
  const discard = useDiscardSitePolicyDraft();
  const start = useStartSitePolicy();
  const base: SitePolicyContent = (d.draft ?? d.live ?? d.template).content;
  const [content, setContent] = useState<SitePolicyContent>(base);
  const [dirty, setDirty] = useState(false);
  const isDraft = !!d.draft;
  // A publish needs the languages the server names (`required`) and any other language the academy
  // has started; a language with no words shows the default language's policy, so it never blocks.
  const required = (d as { required?: readonly SiteLocale[] }).required ?? [defaultLocale];
  const checked = policyLanguagesToCheck(content, d.locales, required);
  const problems = policyProblems(content, checked).filter((p) => !p.locale || p.locale === lang);
  const blocking = policyProblems(content, checked);
  const langNote = required.includes(lang)
    ? ("required" as const)
    : checked.includes(lang)
      ? null
      : ("optional" as const);
  // The distinct things wrong in this language, each in words (the count above is how many).
  const problemList = [...new Set(problems.map((p) => p.problem))];
  /** A refusal that names a problem in the text says it in words; anything else is the usual toast. */
  const fail = (e: unknown) => {
    const named = policyProblemOf(e);
    if (named) notify.danger(problemWords(t, named));
    else notify.apiError(e);
  };
  const edit = (next: SitePolicyContent) => {
    setContent(next);
    setDirty(true);
  };
  const setSection = (id: string, patch: Partial<SitePolicySection>) =>
    edit({
      ...content,
      sections: content.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  const line = (v: unknown) => (typeof v === "string" ? v : "");

  if (!isDraft && d.live)
    return (
      <div className="grid gap-3">
        <Notice kind="info">
          {t("console.website.policies.liveNotice", { version: d.live.version })}
        </Notice>
        <Button
          isPending={start.isPending}
          variant="secondary"
          onPress={() =>
            start.mutate({ kind, from: "live" }, { onError: (e) => notify.apiError(e) })
          }
        >
          {t("console.website.policies.editAsDraft")}
        </Button>
        <PolicyPreview content={d.live.content} lang={lang} />
      </div>
    );

  const save1 = async () =>
    save.mutateAsync({ kind, content }).then(
      () => {
        setDirty(false);
        return true;
      },
      (e) => {
        fail(e);
        return false;
      },
    );

  return (
    <div className="grid gap-4">
      {d.draft && !d.live ? (
        <Notice icon={CircleInfo} kind="success">
          {t("console.website.policies.startedFrom", {
            version: d.template.version,
            date: formatDate(d.template.publishedAt),
          })}
        </Notice>
      ) : null}
      {langNote ? (
        <p className="type-caption text-muted">
          {langNote === "required"
            ? t("console.website.policies.languageRequired")
            : t("console.website.policies.languageOptional", {
                fallback: languageName(defaultLocale),
              })}
        </p>
      ) : null}
      <TextField
        value={line(content.title[lang])}
        onChange={(v) => edit({ ...content, title: { ...content.title, [lang]: v } })}
      >
        <div className="flex items-baseline justify-between gap-2">
          <Label className="type-small font-medium!">
            {t("console.website.policies.pageTitle")}
          </Label>
          <span className="type-caption text-muted" dir="ltr">
            {line(content.title[lang]).length} / {SITE_POLICY_TITLE_MAX}
          </span>
        </div>
        <Input dir={dirOf(lang)} lang={lang} />
      </TextField>
      <div className="grid gap-3">
        <span className="type-small font-medium!">{t("console.website.policies.text")}</span>
        {content.sections.map((s) => (
          <div
            key={s.id}
            className="grid gap-2 rounded-surface border border-separator bg-surface-secondary p-3"
          >
            <div className="flex items-end gap-2">
              <TextField
                className="min-w-0 flex-1"
                value={line(s.heading[lang])}
                onChange={(v) => setSection(s.id, { heading: { ...s.heading, [lang]: v } })}
              >
                <Label className="type-caption text-muted">
                  {t("console.website.policies.heading")}{" "}
                  <span dir="ltr">
                    {line(s.heading[lang]).length} / {SITE_POLICY_HEADING_MAX}
                  </span>
                </Label>
                <Input dir={dirOf(lang)} lang={lang} />
              </TextField>
              <Button
                isIconOnly
                aria-label={t("console.website.policies.removeSection", {
                  name: line(s.heading[lang]) || line(s.heading[defaultLocale]) || s.id,
                })}
                size="sm"
                variant="ghost"
                onPress={() =>
                  edit({ ...content, sections: content.sections.filter((x) => x.id !== s.id) })
                }
              >
                <TrashBin aria-hidden className="size-4" />
              </Button>
            </div>
            <PolicyTextField
              lang={lang}
              value={(s.paragraphs[lang] ?? []).join("\n\n")}
              onChange={(v) =>
                setSection(s.id, {
                  paragraphs: {
                    ...s.paragraphs,
                    [lang]: v
                      .split(/\n{2,}/)
                      .map((x) => x.trim())
                      .filter((x, i, a) => x || i < a.length - 1),
                  },
                })
              }
            />
          </div>
        ))}
        <Button
          isDisabled={content.sections.length >= SITE_POLICY_SECTIONS_MAX}
          size="sm"
          variant="outline"
          onPress={() =>
            edit({
              ...content,
              sections: [
                ...content.sections,
                {
                  id: sectionId(content.sections.length + (Date.now() % 1000)),
                  heading: {},
                  paragraphs: {},
                },
              ],
            })
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("console.website.policies.addSection")}
        </Button>
        <p className="type-caption text-muted">
          {t("console.website.policies.limits", {
            paragraph: SITE_POLICY_PARAGRAPH_MAX,
            academy: "{academy}",
            sections: SITE_POLICY_SECTIONS_MAX,
          })}
        </p>
        {problems.length > 0 ? (
          <p className="type-caption flex items-center gap-1.5 text-danger" role="alert">
            <TriangleExclamation aria-hidden className="size-3.5 shrink-0" />
            {t("console.website.policies.problems", { count: problems.length })}
          </p>
        ) : null}
        {problemList.length > 0 ? (
          <ul className="type-caption grid list-disc gap-1 ps-9 text-muted">
            {problemList.map((p) => (
              <li key={p}>{problemWords(t, p)}</li>
            ))}
          </ul>
        ) : null}
        {blocking.length > problems.length ? (
          <p className="type-caption text-muted">{t("console.website.policies.otherLanguages")}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-3">
        <Button
          isDisabled={!isDraft}
          isPending={discard.isPending}
          size="sm"
          variant="ghost"
          onPress={() =>
            discard.mutate({ kind }, { onSuccess: onDone, onError: (e) => notify.apiError(e) })
          }
        >
          {t("console.website.policies.discard")}
        </Button>
        <span className="min-w-0 flex-1" />
        <Button
          isDisabled={!dirty || blocking.some((p) => p.problem !== "text_missing")}
          isPending={save.isPending}
          size="sm"
          variant="secondary"
          onPress={() =>
            void save1().then((ok) => ok && notify.success(t("console.website.policies.saved")))
          }
        >
          {t("console.website.policies.saveDraft")}
        </Button>
        <Button
          isDisabled={blocking.length > 0}
          isPending={publish.isPending}
          size="sm"
          variant="primary"
          onPress={() =>
            void save1().then((ok) => {
              if (!ok) return;
              publish.mutate(
                { kind },
                {
                  onSuccess: (r: { version: number }) => {
                    notify.success(
                      t("console.website.policies.publishedDone", { version: r.version }),
                    );
                    onDone();
                  },
                  onError: fail,
                },
              );
            })
          }
        >
          {t("console.website.policies.publishVersion", {
            version: d.draft?.version ?? (d.live ? d.live.version + 1 : 1),
          })}
        </Button>
      </div>
    </div>
  );
}

/** A policy as the page will read it, in one language (a published version, read only). */
function PolicyPreview({ content, lang }: { content: SitePolicyContent; lang: SiteLocale }) {
  return (
    <article
      className="grid gap-3 rounded-surface border border-separator bg-surface p-4"
      dir={dirOf(lang)}
      lang={lang}
    >
      <h3 className="type-small font-semibold!">{content.title[lang] ?? ""}</h3>
      {content.sections.map((s) => (
        <section key={s.id} className="grid gap-1">
          <h4 className="type-small font-semibold!">{s.heading[lang] ?? ""}</h4>
          {(s.paragraphs[lang] ?? []).map((p, i) => (
            <PolicyBlocks key={i} text={p} />
          ))}
        </section>
      ))}
    </article>
  );
}

// --- review the template's changes ---------------------------------------------------------------------

function Review({
  kind,
  detail: d,
  lang,
  defaultLocale,
  onDone,
}: LangProps & { kind: SitePolicyRecordKind; detail: Detail; onDone: () => void }) {
  const t = useT();
  const review = useReviewSitePolicy();
  const [choice, setChoice] = useState<Record<string, "mine" | "template">>({});
  const mine = d.live?.content;
  const tmpl = d.template.content;
  const text = (c: SitePolicyContent | undefined, id: string) => {
    const s = c?.sections.find((x) => x.id === id);
    return s ? (s.paragraphs[lang] ?? s.paragraphs[defaultLocale] ?? []).join(" ") : "";
  };
  const heading = (id: string) => {
    const s = tmpl.sections.find((x) => x.id === id) ?? mine?.sections.find((x) => x.id === id);
    return s?.heading[lang] ?? s?.heading[defaultLocale] ?? id;
  };
  return (
    <div className="grid gap-4">
      <Notice kind="warning">
        {t("console.website.policies.reviewNotice", {
          date: formatDate(d.template.publishedAt),
          version: d.live?.version ?? 0,
        })}
      </Notice>
      {d.review.map((r) => {
        const picked =
          choice[r.id] ??
          (r.state === "changed_by_you" || r.state === "both" ? "mine" : "template");
        return (
          <fieldset
            key={r.id}
            className="grid gap-2 rounded-surface border border-separator bg-surface-secondary p-3"
          >
            <legend className="sr-only">{heading(r.id)}</legend>
            <div className="flex items-center justify-between gap-2">
              <b className="type-small">{heading(r.id)}</b>
              <StatusChip
                icon={r.state === "template_only" ? Lock : Pencil}
                label={t.dynamic(`console.website.policies.state.${r.state}`, r.state)}
                tone="default"
              />
            </div>
            <RadioGroup
              aria-label={heading(r.id)}
              className="grid gap-2 sm:grid-cols-2"
              value={picked}
              onChange={(v) => setChoice((c) => ({ ...c, [r.id]: v as "mine" | "template" }))}
            >
              {(["mine", "template"] as const).map((u) => (
                <Radio key={u} value={u}>
                  <Radio.Content className="grid gap-1 rounded-surface border border-separator p-2">
                    <span className="flex items-center gap-2">
                      <Radio.Control>
                        <Radio.Indicator />
                      </Radio.Control>
                      <b className="type-small">
                        {t(
                          u === "mine"
                            ? "console.website.policies.keepMine"
                            : "console.website.policies.useNew",
                        )}
                      </b>
                    </span>
                    <span className="type-caption text-muted">
                      {u === "mine" ? text(mine, r.id) : text({ ...tmpl }, r.id)}
                    </span>
                  </Radio.Content>
                </Radio>
              ))}
            </RadioGroup>
          </fieldset>
        );
      })}
      <div className="flex items-center justify-end gap-2 border-t border-separator pt-3">
        <Button
          isPending={review.isPending}
          size="sm"
          variant="primary"
          onPress={() =>
            review.mutate(
              {
                kind,
                choices: d.review.map((r) => ({
                  id: r.id,
                  use:
                    choice[r.id] ??
                    (r.state === "changed_by_you" || r.state === "both" ? "mine" : "template"),
                })),
              },
              {
                onSuccess: (r: { version: number }) => {
                  notify.success(t("console.website.policies.draftSaved", { version: r.version }));
                  onDone();
                },
                onError: (e) => notify.apiError(e),
              },
            )
          }
        >
          {t("console.website.policies.saveAsDraft", {
            version: (d.versions[0]?.version ?? 0) + 1,
          })}
        </Button>
      </div>
    </div>
  );
}

// --- versions -----------------------------------------------------------------------------------------------

function Versions({
  kind,
  detail: d,
  onRestored,
}: {
  kind: SitePolicyRecordKind;
  detail: Detail;
  onRestored: () => void;
}) {
  const t = useT();
  const restore = useRestoreSitePolicy();
  return (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="type-small font-semibold!">{t("console.website.policies.versions")}</h3>
        <span className="type-caption text-muted">
          {t("console.website.policies.everyPublish")}
        </span>
      </div>
      <ul className="grid gap-1">
        {d.versions
          .filter((v) => v.status !== "draft")
          .map((v) => {
            const live = v.status === "published";
            return (
              <li
                key={v.version}
                className={clsx(
                  "flex items-start justify-between gap-3 rounded-surface border-s-2 p-3",
                  live ? "border-accent bg-surface-secondary" : "border-transparent",
                )}
              >
                <span className="grid gap-1">
                  <b className="type-small">
                    {live
                      ? t("console.website.policies.versionLive", { version: v.version })
                      : t("console.website.policies.version", { version: v.version })}
                  </b>
                  <span className="type-caption text-muted">
                    {v.templateVersion !== null && v.version === 1
                      ? t("console.website.policies.startedFromTemplate")
                      : null}
                    {t("console.website.policies.publishedBy", {
                      by: v.publishedByName ?? t("console.website.policies.byUnknown"),
                      at: v.publishedAt
                        ? formatDateTime(v.publishedAt)
                        : t("console.website.policies.atUnknown"),
                    })}
                  </span>
                </span>
                {live ? null : (
                  <Button
                    isPending={restore.isPending}
                    size="sm"
                    variant="outline"
                    onPress={() =>
                      restore.mutate(
                        { kind, version: v.version },
                        { onSuccess: onRestored, onError: (e) => notify.apiError(e) },
                      )
                    }
                  >
                    {t("console.website.policies.restore")}
                  </Button>
                )}
              </li>
            );
          })}
      </ul>
      {kind === "privacy" && !d.live ? (
        <Notice kind="warning" icon={Lock}>
          {t("console.website.policies.needsPrivacy")}
        </Notice>
      ) : null}
    </div>
  );
}

// --- trial and prices ---------------------------------------------------------------------------------------

type Terms = NonNullable<ReturnType<typeof useSitePolicies>["data"]>["terms"];

function TrialAndPrices({ terms, onSaved }: { terms: Terms; onSaved: () => void }) {
  const t = useT();
  const save = useSaveSiteTerms();
  const currency = terms.finance?.currency ?? "AED";
  // Minor units by the currency's own exponent (AED 2, KWD 3), on digit strings, never floats.
  const [price, setPrice] = useState(
    terms.trial?.kind === "priced"
      ? minorToInput(terms.trial.priceMinor, terms.trial.currency)
      : "",
  );
  const trial = terms.trial?.kind ?? "";
  const write = (next: { trial: Terms["trial"]; vatNote: Terms["vatNote"] }) =>
    save.mutate({ ...next }, { onSuccess: onSaved, onError: (e) => notify.apiError(e) });
  const minor = parseMinor(price, currency) ?? 0;
  const priceOk = minor > 0 && minor <= SITE_TRIAL_PRICE_MAX_MINOR;
  const rate = terms.finance?.rateBps ?? null;
  const registered = terms.finance?.status === "registered" && rate !== null;
  return (
    <section aria-labelledby="trial-prices" className="grid gap-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="type-small font-semibold!" id="trial-prices">
          {t("console.website.policies.trial.title")}
        </h3>
        <span className="type-caption text-muted">{t("console.website.policies.trial.hint")}</span>
      </div>
      <RadioGroup
        aria-label={t("console.website.policies.trial.title")}
        className="grid gap-2"
        value={trial}
        onChange={(v) => {
          if (v === "free") write({ trial: { kind: "free" }, vatNote: terms.vatNote });
          else if (priceOk)
            write({
              trial: { kind: "priced", priceMinor: minor, currency },
              vatNote: terms.vatNote,
            });
          else save.reset();
          if (v === "priced" && !priceOk) setPrice((p) => p);
        }}
      >
        <Radio value="free">
          <Radio.Content className="grid gap-1 rounded-surface border border-separator p-3">
            <span className="flex items-center gap-2">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <b className="type-small">{t("console.website.policies.trial.free")}</b>
            </span>
            <span className="type-caption text-muted">
              {t("console.website.policies.trial.freeHelp")}
            </span>
          </Radio.Content>
        </Radio>
        <Radio value="priced">
          <Radio.Content className="grid gap-1 rounded-surface border border-separator p-3">
            <span className="flex items-center gap-2">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <b className="type-small">
                {terms.trial?.kind === "priced"
                  ? t("console.website.policies.trial.costs", {
                      price: formatMoney({
                        amountMinor: terms.trial.priceMinor,
                        currency: terms.trial.currency,
                      }),
                    })
                  : t("console.website.policies.trial.costsNone")}
              </b>
            </span>
            <span className="type-caption text-muted">
              {t("console.website.policies.trial.pricedHelp")}
            </span>
          </Radio.Content>
        </Radio>
      </RadioGroup>
      <TextField
        isInvalid={price !== "" && !priceOk}
        value={price}
        onBlur={() => {
          if (priceOk)
            write({
              trial: { kind: "priced", priceMinor: minor, currency },
              vatNote: terms.vatNote,
            });
        }}
        onChange={setPrice}
      >
        <Label className="type-small font-medium!">
          {t("console.website.policies.trial.price")}
        </Label>
        <span className="flex items-center gap-2" dir="ltr">
          <span className="type-small text-muted">{currency}</span>
          <Input className="max-w-40" inputMode="decimal" />
        </span>
      </TextField>
      <RadioGroup
        aria-label={t("console.website.policies.vat.title")}
        className="grid gap-2"
        value={terms.vatNote ?? ""}
        onChange={(v) =>
          write({ trial: terms.trial, vatNote: v === "included" || v === "none" ? v : null })
        }
      >
        {registered ? (
          <Radio value="included">
            <Radio.Content className="grid gap-1 rounded-surface border border-separator p-3">
              <span className="flex items-center gap-2">
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <b className="type-small">
                  {t("console.website.policies.vat.included", { rate: (rate! / 100).toString() })}
                </b>
              </span>
              <span className="type-caption text-muted">
                {t("console.website.policies.vat.help")}
              </span>
            </Radio.Content>
          </Radio>
        ) : null}
        <Radio value="none">
          <Radio.Content className="grid gap-1 rounded-surface border border-separator p-3">
            <span className="flex items-center gap-2">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <b className="type-small">{t("console.website.policies.vat.none")}</b>
            </span>
            <span className="type-caption text-muted">
              {t("console.website.policies.vat.help")}
            </span>
          </Radio.Content>
        </Radio>
      </RadioGroup>
      <p className="type-caption flex items-start gap-1.5 text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t("console.website.policies.trial.financeNote")}
      </p>
    </section>
  );
}

/**
 * "Book a trial, as families read it" and "Sticky bar on phones" (board SitePolicies): the site's
 * own pages in a frame, so the words, the price and the VAT note are exactly what visitors read
 * (the platform's words and this academy's records, never text written here). They reload after
 * each save of the trial or VAT words.
 */
function TrialPreviews({
  origin,
  preview,
  lang,
  defaultLocale,
  siteHost,
  saves,
}: LangProps & {
  origin: string;
  preview: SitePreviewState;
  siteHost: string | null;
  saves: number;
}) {
  const t = useT();
  const frames = [
    {
      id: "trial",
      path: "/trial",
      device: "desktop" as Device,
      label: t("console.website.policies.trial.previewTrial"),
    },
    {
      id: "sticky",
      path: "/",
      device: "phone" as Device,
      label: t("console.website.policies.trial.previewSticky"),
    },
  ];
  return (
    <section aria-labelledby="trial-previews" className="grid gap-3">
      <h3 className="type-small font-semibold!" id="trial-previews">
        {t("console.website.policies.trial.previewTitle")}
      </h3>
      {frames.map((f) => (
        <figure key={f.id} className="grid gap-1.5">
          <figcaption className="type-small font-medium!">{f.label}</figcaption>
          <PreviewFrame
            compact
            address={siteHost ? `${siteHost}${f.path}` : null}
            defaultLocale={defaultLocale}
            device={f.device}
            lang={lang}
            origin={origin}
            pageName={f.label}
            path={f.path}
            preview={preview}
            savedVersion={saves}
            selectedSectionId={null}
            onSelect={() => undefined}
          />
        </figure>
      ))}
      <p className="type-caption text-muted">{t("console.website.policies.trial.previewNote")}</p>
    </section>
  );
}
