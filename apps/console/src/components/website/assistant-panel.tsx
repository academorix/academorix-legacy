import { aiNotForRole, isApiError } from "@academorix/api";
import {
  useAssistantAvailability,
  useDiscardSiteDraft,
  useDraftSiteSection,
  useMyAiCredits,
  usePlaceSiteDraft,
  useSiteAssistantDrafts,
} from "@academorix/api/react";
import {
  avatarRoleFor,
  fullName,
  setSiteText,
  siteDraftField,
  type SiteAssistantDraftWire,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePageV2,
  type SiteSectionV2,
} from "@academorix/domain";
import { ArrowDownToSquare, ArrowRotateLeft, ArrowUp, Check, Xmark } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import {
  AiAction,
  AiMark,
  AiNotForRole,
  AiThinking,
  FillMeter,
  Notice,
  notify,
} from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";

import { AiDraftTag, useAiSections } from "./assistant-notices";
import { AssistantTranslation } from "./assistant-translation";
import { LanguageAdd, useLanguageName } from "./language-switch";
import { sectionHeading, updateSection } from "./website-model";
import { setAssistantDock, useAssistantDock } from "./assistant-dock";

/*
 * The Assistant in the Website editor (canvas EditorAssistant, decision 06-K): the docked panel
 * beside the preview (no scrim: it works with the page, ui.md "Overlays"; it shares the end slot
 * with nothing else in the editor). "Draft this section" writes a draft of the section's prose
 * field in the language being edited; "Put it in the section" writes it into the draft document
 * and tells the server, which keeps the section off the live site until someone edits or approves
 * the words. "Draft a translation" opens the translation draft for the page.
 *
 * The prompt is built on the server from the saved website's own public words; the panel sends
 * only ids, the language and what the person typed. Availability is the server's answer (the
 * academy's AI switch, "not for this role"); credits are the AI ledger's.
 */

export interface EditorAssistantProps {
  doc: SiteDocumentV2;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2) => void;
  /** The language being edited (the top bar's Language switch). */
  lang: SiteLocale;
  /** The page open in the editor. */
  page: SitePageV2 | null;
  /** The section selected in the list or the preview. */
  selectedSectionId: string | null;
  /** Select a section (opens its settings and scrolls the preview to it). */
  onSelect: (sectionId: string) => void;
  /** Phone width: the editor is a read-only preview, so the panel stays closed. */
  phone?: boolean;
}

/** The section's name for "@": its heading in the language being edited, else its kind word. */
function useSectionName() {
  const t = useT();
  return (s: SiteSectionV2, lang: SiteLocale) =>
    sectionHeading(s, lang) || t.dynamic(`console.website.kind.${s.kind}`, s.kind);
}

/**
 * The docked panel. Mounted once by the editor; renders nothing while closed. Keeps the shared
 * "AI draft" set current for the section rows and the Publish dialog either way.
 */
export function EditorAssistant(props: EditorAssistantProps) {
  const { doc, phone } = props;
  const dock = useAssistantDock();
  const ai = useAiSections(doc);
  const key = ai.map((s) => s.sectionId).join("|");
  useEffect(() => {
    setAssistantDock({ aiSections: new Set(key ? key.split("|") : []) });
  }, [key]);
  if (!dock.open || phone) return null;
  return (
    <aside
      aria-labelledby="website-assistant-title"
      className="flex w-[360px] shrink-0 flex-col border-s border-separator bg-surface"
      data-testid="website-assistant"
    >
      {dock.translation ? (
        <AssistantTranslation
          doc={doc}
          edit={props.edit}
          locale={dock.translation}
          page={props.page}
          onClose={() => setAssistantDock({ translation: null })}
        />
      ) : (
        <AssistantChat {...props} />
      )}
    </aside>
  );
}

function AssistantChat({
  doc,
  edit,
  lang,
  page,
  selectedSectionId,
  onSelect,
}: EditorAssistantProps) {
  const t = useT();
  const availability = useAssistantAvailability();
  const available = availability.data?.available === true;
  const drafts = useSiteAssistantDrafts(available);
  const dock = useAssistantDock();
  const draft = useDraftSiteSection();
  const name = useSectionName();
  const endRef = useRef<HTMLDivElement>(null);

  const mine = useMemo(
    () =>
      (drafts.data?.drafts ?? [])
        .filter((d) => d.kind === "section" && d.pageId === page?.id)
        .slice()
        .reverse(),
    [drafts.data, page?.id],
  );
  // Keep the newest exchange in view as drafts arrive.
  const last = `${mine.length}:${draft.isPending}`;
  useEffect(() => {
    if (last) endRef.current?.scrollIntoView({ block: "end" });
  }, [last]);

  const draftable = (page?.sections ?? []).filter((s) => siteDraftField(s.kind));
  const targetId =
    (dock.target && draftable.some((s) => s.id === dock.target) && dock.target) ||
    (selectedSectionId && draftable.some((s) => s.id === selectedSectionId)
      ? selectedSectionId
      : null);
  const target = draftable.find((s) => s.id === targetId) ?? null;

  const ask = (words: string, sectionId: string) => {
    if (!page) return;
    draft.mutate(
      { pageId: page.id, sectionId, locale: lang, ask: words },
      {
        onError: (e) => {
          if (isApiError(e, "not_found")) notify.warning(t("console.website.assistant.notSaved"));
          else notify.apiError(e);
        },
      },
    );
  };

  const otherLocales = doc.locales.filter((l) => l !== doc.defaultLocale);

  return (
    <>
      <header className="flex items-start gap-3 border-b border-separator px-4 py-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-control bg-surface-secondary"
        >
          <AiMark size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="type-small font-semibold!" id="website-assistant-title">
            {t("console.website.assistant.title")}
          </h2>
          <p className="type-caption text-muted">{t("console.website.assistant.draftsOnly")}</p>
        </div>
        <Button
          isIconOnly
          aria-label={t("console.website.assistant.close")}
          size="sm"
          variant="ghost"
          onPress={() => setAssistantDock({ open: false })}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        {availability.isPending ? (
          <AiThinking />
        ) : aiNotForRole(availability.data) ? (
          <AiNotForRole />
        ) : !available ? (
          <Notice kind="info">{t("console.website.assistant.aiOff")}</Notice>
        ) : (
          <>
            {mine.length === 0 && !draft.isPending ? (
              <div className="grid gap-2" data-testid="assistant-start">
                <p className="type-small text-muted">{t("console.website.assistant.intro")}</p>
                <div className="flex flex-col gap-2">
                  <AiAction
                    action={
                      target
                        ? t("console.website.assistant.draftThis", { name: name(target, lang) })
                        : t("console.website.assistant.draftSection")
                    }
                    isDisabled={!target}
                    onPress={() =>
                      target && ask(t("console.website.assistant.defaultAsk"), target.id)
                    }
                  />
                  <TranslateActions locales={otherLocales} />
                </div>
                {!target ? (
                  <p className="type-caption text-muted">
                    {t("console.website.assistant.pickFirst")}
                  </p>
                ) : null}
              </div>
            ) : null}

            {mine.map((d) => (
              <Exchange
                key={d.id}
                doc={doc}
                draft={d}
                edit={edit}
                onRetry={(sectionId) => ask(d.ask, sectionId)}
                onSelect={onSelect}
              />
            ))}
            {draft.isPending ? <AiThinking label={t("console.website.assistant.writing")} /> : null}
            {mine.length > 0 && otherLocales.length ? (
              <div className="flex flex-wrap gap-2">
                <TranslateActions locales={otherLocales} />
              </div>
            ) : null}
            <div ref={endRef} />
          </>
        )}
      </div>

      {available ? (
        <footer className="grid gap-3 border-t border-separator px-4 py-3">
          <Credits used={mine[0]?.credits} />
          <AskField
            draftable={draftable}
            isPending={draft.isPending}
            lang={lang}
            target={target}
            onAsk={(words, sectionId) => ask(words, sectionId)}
          />
        </footer>
      ) : null}
    </>
  );
}

/**
 * "Draft a translation" into each other language of the site: a button per language up to three,
 * one picker ("Draft a translation into", every language in its own script, the Beta chip) beyond.
 * The draft is made by the assistant service like any other (never a provider call from here) and
 * approved by a person; a Beta language says again that no native reader has read it.
 */
function TranslateActions({ locales }: { locales: readonly SiteLocale[] }) {
  const t = useT();
  const name = useLanguageName();
  if (locales.length === 0) return null;
  if (locales.length > 3)
    return (
      <LanguageAdd
        available={locales}
        label={t("console.website.assistant.translateInto")}
        placeholder={t("console.website.assistant.translateInto")}
        onAdd={(l) => setAssistantDock({ translation: l as SiteLocale })}
      />
    );
  return (
    <>
      {locales.map((l) => (
        <AiAction
          key={l}
          action={t("console.website.assistant.draftTranslation", { language: name(l) })}
          onPress={() => setAssistantDock({ translation: l })}
        />
      ))}
    </>
  );
}

/** One ask and its draft: the person's words, then the AI draft card. */
function Exchange({
  doc,
  draft,
  edit,
  onRetry,
  onSelect,
}: {
  doc: SiteDocumentV2;
  draft: SiteAssistantDraftWire;
  edit: EditorAssistantProps["edit"];
  onRetry: (sectionId: string) => void;
  onSelect: (sectionId: string) => void;
}) {
  const t = useT();
  const { me } = useConsoleSession();
  const place = usePlaceSiteDraft();
  const discard = useDiscardSiteDraft();
  const section = draft.sectionId
    ? doc.pages.flatMap((p) => p.sections).find((s) => s.id === draft.sectionId)
    : undefined;
  const name = useSectionName();
  const who = draft.createdBy ?? (me ? fullName(me.user) : "");
  const placed = draft.status === "placed";

  const putIn = () => {
    if (!section || !draft.field) {
      notify.warning(t("console.website.assistant.sectionGone"));
      return;
    }
    const field = draft.field;
    edit((d) =>
      updateSection(d, section.id, (s) => setSiteText(s, field, draft.locale, draft.text)),
    );
    onSelect(section.id);
    place.mutate({ id: draft.id }, { onError: (e) => notify.apiError(e) });
  };

  const retry = () => {
    if (!draft.sectionId) return;
    if (draft.status === "open") discard.mutate({ id: draft.id });
    onRetry(draft.sectionId);
  };

  return (
    <div className="grid gap-3" data-testid="assistant-exchange">
      <div className="flex items-start gap-2">
        <StaffAvatar
          className="size-8 shrink-0"
          name={who}
          role={avatarRoleFor(me?.consoleRole ?? "viewer")}
          seed={draft.createdById}
          shape="circle"
          userId={draft.createdById}
        />
        <div className="rounded-surface bg-surface-secondary px-3 py-2 type-small">
          {t("console.website.assistant.askAbout")}{" "}
          <b>@{section ? name(section, draft.locale) : t("console.website.assistant.removed")}</b>
          {". "}
          {draft.ask}
        </div>
      </div>
      {/* The board's AI card: a 1 px ring and a 6 % wash in the AI ink (Academorix lime). */}
      <div className="grid gap-2 rounded-surface bg-[color-mix(in_oklch,var(--ai-ink)_6%,var(--surface))] p-3.5 shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--ai-ink)_55%,transparent)]">
        <div className="grid gap-2">
          <AiDraftTag className="w-fit" />
          <div className="grid gap-2" lang={draft.locale}>
            {draft.text.split(/\n{2,}/).map((para, i) => (
              <p key={i} className="type-small whitespace-pre-line">
                {para}
              </p>
            ))}
          </div>
          {draft.madeFrom ? (
            <p className="type-caption text-muted">
              {t("console.website.assistant.madeFrom", {
                page: draft.madeFrom.page,
                count: draft.madeFrom.programmes,
                places: draft.madeFrom.places.join(", ") || "-",
              })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {placed ? (
              <Button isDisabled size="sm" variant="secondary">
                <Check aria-hidden className="size-4" />
                {t("console.website.assistant.inTheSection")}
              </Button>
            ) : (
              <Button
                isDisabled={!section}
                isPending={place.isPending}
                size="sm"
                variant="secondary"
                onPress={putIn}
              >
                <ArrowDownToSquare aria-hidden className="size-4" />
                {t("console.website.assistant.putIn")}
              </Button>
            )}
            <Button isDisabled={!section} size="sm" variant="ghost" onPress={retry}>
              <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.website.assistant.tryAgain")}
            </Button>
          </div>
          {!section ? (
            <p className="type-caption text-muted">{t("console.website.assistant.sectionGone")}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** "Assistant credits · 148 of 500 left · resets 1 Dec", the meter, and what the last draft used. */
function Credits({ used }: { used: number | undefined }) {
  const t = useT();
  const { formatLocale } = useI18n();
  const credits = useMyAiCredits();
  const c = credits.data;
  if (!c) return null;
  const resets = new Intl.DateTimeFormat(formatLocale, { day: "numeric", month: "short" }).format(
    new Date(c.resetsAt),
  );
  const of = c.allowance ?? null;
  const left = c.remaining;
  return (
    <div className="grid gap-1.5" data-testid="assistant-credits">
      <div className="flex justify-between gap-3 type-caption text-muted">
        <span>{t("console.website.assistant.credits")}</span>
        <span>
          {left !== null && of !== null
            ? t("console.website.assistant.creditsLeft", { left, of, resets })
            : t("console.website.assistant.creditsNoLimit", { resets })}
        </span>
      </div>
      {left !== null && of !== null ? (
        <FillMeter
          label={t("console.website.assistant.creditsUsed", { used: of - left, of })}
          max={of}
          tone="accent"
          value={of - left}
        />
      ) : null}
      {used !== undefined ? (
        <p className="type-caption text-muted">
          {t("console.website.assistant.draftUsed", { count: used })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * "Ask for a change, @ to pick what it is about". Typing "@" lists the page's sections the
 * Assistant drafts; choosing one makes it the subject. Enter sends.
 */
function AskField({
  draftable,
  target,
  lang,
  isPending,
  onAsk,
}: {
  draftable: SiteSectionV2[];
  target: SiteSectionV2 | null;
  lang: SiteLocale;
  isPending: boolean;
  onAsk: (words: string, sectionId: string) => void;
}) {
  const t = useT();
  const name = useSectionName();
  const [value, setValue] = useState("");
  const mention = /(?:^|\s)@([^@]*)$/.exec(value);
  const query = mention ? mention[1]!.trim().toLowerCase() : null;
  const options =
    query === null
      ? []
      : draftable.filter((s) => name(s, lang).toLowerCase().includes(query)).slice(0, 6);

  const choose = (s: SiteSectionV2) => {
    setAssistantDock({ target: s.id });
    setValue((v) => v.replace(/@([^@]*)$/, "").trimEnd());
  };

  const send = () => {
    const words = value.trim();
    if (!words || isPending) return;
    if (!target) {
      notify.warning(t("console.website.assistant.pickFirst"));
      return;
    }
    onAsk(words, target.id);
    setValue("");
  };

  return (
    <div className="grid gap-1.5">
      {target ? (
        <p className="type-caption text-muted">
          {t("console.website.assistant.about")} <b>@{name(target, lang)}</b>
        </p>
      ) : null}
      {options.length ? (
        <ul
          aria-label={t("console.website.assistant.pickSection")}
          className="flex flex-col gap-1 rounded-surface border border-separator bg-overlay p-1.5 shadow-overlay"
        >
          {options.map((s) => (
            <li key={s.id}>
              <Button
                className="w-full justify-start"
                size="sm"
                variant="ghost"
                onPress={() => choose(s)}
              >
                <span className="truncate">@{name(s, lang)}</span>
                <span className="ms-auto type-caption text-muted">
                  {t.dynamic(`console.website.kind.${s.kind}`, s.kind)}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-end gap-2">
        <TextField
          aria-label={t("console.website.assistant.askLabel")}
          className="min-w-0 flex-1"
          maxLength={500}
          value={value}
          onChange={setValue}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        >
          <Label className="sr-only">{t("console.website.assistant.askLabel")}</Label>
          <Input placeholder={t("console.website.assistant.askPlaceholder")} />
        </TextField>
        <Button
          isIconOnly
          aria-label={t("console.website.assistant.send")}
          isDisabled={!value.trim()}
          isPending={isPending}
          size="md"
          variant="secondary"
          onPress={send}
        >
          <ArrowUp aria-hidden className="size-4" />
        </Button>
      </div>
    </div>
  );
}
