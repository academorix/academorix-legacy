import {
  isApiError,
  type PromotionKind,
  type WebsiteLocale,
  type WebsitePromotion,
} from "@academorix/api";
import {
  useApproveWebsitePromotion,
  useCreateWebsitePromotion,
  useRejectWebsitePromotion,
  useSubmitWebsitePromotion,
  useUpdateWebsitePromotion,
  useWebsitePlaceholders,
  useWebsitePromotion,
  useWebsitePromotionHistory,
  useWebsitePromotions,
} from "@academorix/api/react";
import {
  ArrowRight,
  CircleCheck,
  CircleExclamation,
  Clock,
  Copy,
  Eye,
  Globe,
  Lock,
  Megaphone,
  Plus,
  ShieldKeyhole,
  Smartphone,
  TriangleExclamation,
  Xmark,
  Display,
} from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Input,
  Label,
  Radio,
  RadioGroup,
  Skeleton,
  TextArea,
  TextField,
} from "@heroui/react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { Picker } from "@/components/picker";
import { ToneChip } from "@/components/tone-chip";
import { Wordmark } from "@/components/wordmark";
import { useI18n } from "@/lib/i18n";
import { hasTypedPrice } from "@/lib/website/approvals";
import {
  isRtlLocale,
  LOCALE_NATIVE_NAME,
  PROMOTION_KIND_KEY,
  PROMOTION_PLACEHOLDERS,
  WEBSITE_LOCALES,
  dubaiClock,
  dubaiDate,
  dubaiDay,
  dubaiDayTime,
  fromDubaiInput,
} from "@/lib/website/format";
import { commonStrings, useWebsiteT } from "@/lib/website/i18n";
import { useOperatorNames } from "@/lib/website/operator-names";
import {
  addPath,
  blockingMissing,
  canSubmit,
  clashDisplays,
  clashesOf,
  cleanTargets,
  COPY_FIELDS,
  COPY_LIMITS,
  copyFromEnglish,
  charCount,
  draftFromPromotion,
  draftToInput,
  draftsEqual,
  editorMode,
  emptyDraft,
  fillPreview,
  HISTORY_TONE,
  historyFields,
  historyKind,
  insertToken,
  LINK_MAX,
  MAX_TARGETS,
  NAME_MAX,
  phoneWords,
  PRIORITY_MAX,
  PRIORITY_MIN,
  PRIORITY_PRESETS,
  pageLabel,
  previewPages,
  previewWords,
  priorityPreset,
  promotionHref,
  promotionKeyFromName,
  removePath,
  submitChecklist,
  validateDraft,
  type AddPathProblem,
  type CopyField,
  type EditorMode,
  type Issue,
  type IssueField,
  type PromotionDraft,
  type Validation,
} from "@/lib/website/promotions";
import { promotionsStrings } from "@/lib/website/promotions-strings";
import { Choice, PageHeader, Section, StatusNote, SummaryTable, Trail } from "@/ui";

import {
  ActionDialog,
  ApprovalDialog,
  FrameEmpty,
  FrameLoading,
  LocaleTabs,
  PromotionStateChip,
  QueryGate,
  useWriteErrorText,
} from "./ui";

/*
 * Website > Promotions > the editor (board OpsPromotionEditor): /website/promotions/new (step 1:
 * the kind, then the form) and /website/promotions/:id. Words in English, Arabic (right to left)
 * and Russian with the lime tag, sentence, link and close label; the placeholders are filled with
 * LIVE values from `GET /website/operator/placeholders`, never typed; targets, schedule in Dubai
 * time, priority, the live number source, a preview drawn from the same words (desktop and
 * phone), a submit dialog, and the approved / rejected / waiting states.
 *
 * Read is open to every operator; the controls show when the server says `canEdit` (the list
 * read). Editing a live promotion saves a draft revision (`newRevision`); a submit is checked
 * again by the server, and a second operator approves (`canApprove`).
 */

const KIND_OPTIONS: readonly PromotionKind[] = [
  "announcement_bar",
  "pricing_callout",
  "page_banner",
];

const KIND_HINT = {
  announcement_bar: "kindBarHint",
  pricing_callout: "kindCalloutHint",
  page_banner: "kindBannerHint",
} as const satisfies Record<PromotionKind, string>;

const KIND_LONG = {
  announcement_bar: "kindBarLong",
  pricing_callout: "kindCalloutLong",
  page_banner: "kindBannerLong",
} as const satisfies Record<PromotionKind, string>;

const COPY_LABEL = {
  tag: "fieldTag",
  text: "fieldText",
  linkLabel: "fieldLinkLabel",
  dismissLabel: "fieldDismiss",
  ariaLabel: "fieldAria",
} as const satisfies Record<CopyField, string>;

const SOURCE_KEY = {
  placesLeft: "srcPlacesLeft",
  price: "srcPrice",
  months: "srcMonths",
  plan: "srcPlan",
  list: "srcList",
  places: "srcPlaces",
} as const;

const VALUE_ORDER = ["placesLeft", "price", "months", "plan", "list", "places"] as const;

/* ------------------------------------------------------------------------------------------ */
/* The route                                                                                  */
/* ------------------------------------------------------------------------------------------ */

export function WebsitePromotionEditorScreen() {
  const { id } = useParams();
  return id ? <ExistingEditor id={id} /> : <NewEditor />;
}

function ExistingEditor({ id }: { id: string }) {
  const w = useWebsiteT(promotionsStrings);
  const q = useWebsitePromotion(id);
  const list = useWebsitePromotions();
  if (q.isError && isApiError(q.error, "not_found") && !q.isPending) {
    // A read is open to every operator, so an unknown id is "not found", not "no permission".
    return (
      <div className="space-y-6">
        <PageHeader title={w("editTitle")} />
        <FrameEmpty
          action={
            <Link className="text-sm font-medium text-link" to="/website/promotions">
              {w("backToList")}
            </Link>
          }
          body={w("notFoundBody")}
          icon={<Megaphone aria-hidden className="size-6 text-muted" />}
          title={w("notFoundTitle")}
        />
      </div>
    );
  }
  return (
    <QueryGate query={q} rows={8} what={w("what")}>
      {(p) => (
        <EditorBody
          key={`${p.id}:${p.updatedAt}`}
          canEdit={list.data?.canEdit ?? false}
          initialKind={p.kind}
          list={list.data}
          promotion={p}
        />
      )}
    </QueryGate>
  );
}

function NewEditor() {
  const w = useWebsiteT(promotionsStrings);
  const list = useWebsitePromotions();
  const [kind, setKind] = useState<PromotionKind | null>(null);
  const [chosen, setChosen] = useState<PromotionKind>("announcement_bar");
  if (list.isPending)
    return (
      <div className="space-y-6">
        <PageHeader title={w("newTitle")} />
        <FrameLoading rows={5} />
      </div>
    );
  if (!list.data?.canEdit)
    return (
      <EditorBody
        canEdit={false}
        initialKind="announcement_bar"
        list={list.data}
        promotion={null}
      />
    );
  if (kind === null) {
    return (
      <div className="space-y-6">
        <PageHeader title={w("newTitle")} />
        <section
          aria-label={w("chooseKind")}
          className="max-w-xl space-y-4 rounded-lg border border-separator bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-lg font-bold uppercase">{w("newTitle")}</h2>
            <span className="text-xs text-muted">{w("stepOf", { step: 1, total: 3 })}</span>
          </div>
          <KindCards value={chosen} onChange={setChosen} />
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted">{w("stepKindHint")}</p>
            <Button variant="primary" onPress={() => setKind(chosen)}>
              {w("continue")}
            </Button>
          </div>
        </section>
      </div>
    );
  }
  return <EditorBody canEdit initialKind={kind} list={list.data} promotion={null} />;
}

function KindCards({
  value,
  onChange,
}: {
  value: PromotionKind;
  onChange: (k: PromotionKind) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  return (
    <RadioGroup
      aria-label={w("chooseKind")}
      value={value}
      variant="secondary"
      onChange={(v) => onChange(v as PromotionKind)}
    >
      {KIND_OPTIONS.map((k) => (
        <Radio key={k} value={k}>
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Label>{c(PROMOTION_KIND_KEY[k])}</Label>
          </Radio.Content>
          <Description>{w(KIND_HINT[k])}</Description>
        </Radio>
      ))}
    </RadioGroup>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Issue text                                                                                 */
/* ------------------------------------------------------------------------------------------ */

function useIssueText(): (i: Issue) => string {
  const w = useWebsiteT(promotionsStrings);
  const fieldWord = (f: IssueField): string =>
    (COPY_FIELDS as readonly string[]).includes(f) ? w(COPY_LABEL[f as CopyField]) : f;
  return (i) => {
    const language = i.locale ? LOCALE_NATIVE_NAME[i.locale] : "";
    const field = fieldWord(i.field);
    const token = i.token ?? "";
    switch (i.code) {
      case "nameRequired":
        return w("issueNameRequired");
      case "nameTooLong":
        return w("issueNameTooLong", { limit: i.limit ?? NAME_MAX, used: i.used ?? 0 });
      case "required":
        return w("issueRequired", { field, language });
      case "tooLong":
        return w("issueTooLong", { field, language, limit: i.limit ?? 0, used: i.used ?? 0 });
      case "unknownPlaceholder":
        return w("issueUnknownPlaceholder", { token: `{${token}}`, language });
      case "placesLeftNeedsSource":
        return w("issuePlacesLeftNeedsSource", { token: `{${token}}`, language });
      case "hrefRequired":
        return w("issueHrefRequired");
      case "hrefInvalid":
        return w("issueHrefInvalid");
      case "hrefTooLong":
        return w("issueHrefTooLong");
      case "startRequired":
        return w("issueStartRequired");
      case "startInvalid":
        return w("issueStartInvalid");
      case "endInvalid":
        return w("issueEndInvalid");
      case "endBeforeStart":
        return w("issueEndBeforeStart");
      case "pickGroup":
        return w("issuePickGroup");
      case "pickPage":
        return w("issuePickPage");
      case "badPath":
        return w("issueBadPath", { token });
      case "tooManyPaths":
        return w("issueTooManyPaths");
      case "priorityRange":
        return w("issuePriorityRange");
    }
  };
}

/* ------------------------------------------------------------------------------------------ */
/* The editor                                                                                 */
/* ------------------------------------------------------------------------------------------ */

type ListData = NonNullable<ReturnType<typeof useWebsitePromotions>["data"]>;
type PlaceholderQuery = ReturnType<typeof useWebsitePlaceholders>;

function EditorBody({
  promotion,
  initialKind,
  canEdit,
  list,
}: {
  promotion: WebsitePromotion | null;
  initialKind: PromotionKind;
  canEdit: boolean;
  list: ListData | undefined;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const names = useOperatorNames();
  const issueText = useIssueText();
  const writeError = useWriteErrorText();

  const mode: EditorMode = editorMode(promotion, canEdit);
  const locked = mode === "readOnly" || mode === "waiting";

  const saved = useMemo(
    () => (promotion ? draftFromPromotion(promotion) : emptyDraft(initialKind)),
    [promotion, initialKind],
  );
  const [draft, setDraftState] = useState<PromotionDraft>(saved);
  const [locale, setLocale] = useState<WebsiteLocale>("en");
  const [accept, setAccept] = useState<WebsiteLocale[]>([]);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dialog, setDialog] = useState<"submit" | "approve" | "reject" | null>(null);
  const [notice, setNotice] = useState<string | null>(() => {
    const s = location.state as { notice?: string } | null;
    return s?.notice ?? null;
  });
  const persistedId = useRef<string | null>(null);

  const create = useCreateWebsitePromotion();
  const update = useUpdateWebsitePromotion();
  const submit = useSubmitWebsitePromotion();
  const approve = useApproveWebsitePromotion();
  const reject = useRejectWebsitePromotion();

  const setDraft = (next: PromotionDraft) => {
    persistedId.current = null;
    setJustSaved(false);
    setDraftState(next);
  };
  const dirty = !draftsEqual(draft, saved);
  const v: Validation = useMemo(() => validateDraft(draft), [draft]);
  const showRequired = promotion !== null || dirty;
  const issues: Issue[] = useMemo(
    () => [...v.save, ...(showRequired ? v.submit : [])],
    [v, showRequired],
  );
  const submitOk = canSubmit(v, accept);
  const blocked = blockingMissing(v, accept);

  // The live values of the placeholders, one read per site language (a price reads differently).
  const offerKey = draft.offerKey ?? undefined;
  const valuesEn = useWebsitePlaceholders({ offerKey, locale: "en" });
  const valuesAr = useWebsitePlaceholders({ offerKey, locale: "ar" });
  const valuesRu = useWebsitePlaceholders({ offerKey, locale: "ru" });
  const values: Record<WebsiteLocale, PlaceholderQuery> = {
    en: valuesEn,
    ar: valuesAr,
    ru: valuesRu,
  };

  // The record this draft replaces (a revision of a live promotion), for the submit summary.
  const base = useWebsitePromotion(promotion?.revisionOf ?? null);

  const takenKeys = useMemo(() => (list?.promotions ?? []).map((p) => p.key), [list]);

  async function persist(): Promise<string> {
    if (persistedId.current) return persistedId.current;
    if (promotion === null) {
      const created = await create.mutateAsync({
        key: promotionKeyFromName(draft.name, takenKeys),
        ...draftToInput(draft),
      });
      persistedId.current = created.id;
      return created.id;
    }
    const r = await update.mutateAsync({ id: promotion.id, ...draftToInput(draft) });
    persistedId.current = r.promotion.id;
    return r.promotion.id;
  }

  async function onSave() {
    if (v.save.length > 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      const id = await persist();
      setJustSaved(true);
      if (promotion === null || id !== promotion.id)
        void navigate(promotionHref(id), { replace: true, state: { notice: "saved" } });
    } catch (e) {
      setSaveError(e);
    } finally {
      setSaving(false);
    }
  }

  const onCopyWords = () => {
    const text = WEBSITE_LOCALES.map((l) => {
      const cp = draft.copy[l];
      return `${LOCALE_NATIVE_NAME[l]}\n${COPY_FIELDS.map((f) => `${f}: ${cp[f]}`).join("\n")}`;
    }).join("\n\n");
    void navigator.clipboard
      ?.writeText(text)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };

  const title = promotion === null ? w("newTitle") : w("editTitle");
  const kindWord = c(PROMOTION_KIND_KEY[draft.kind]);
  const description =
    promotion === null
      ? w("editSubNew")
      : promotion.shownState === "live" && promotion.startsAt
        ? w("editSubLive", {
            name: promotion.name,
            kind: kindWord,
            date: dubaiDate(promotion.startsAt, formatLocale),
          })
        : w("editSub", { name: promotion.name, kind: kindWord });

  const badge = promotion ? (
    <div className="flex flex-wrap items-center gap-2">
      <PromotionStateChip state={promotion.shownState} />
      {promotion.revisionOf ? (
        <ToneChip
          icon={Megaphone}
          label={w("draftOfLive", { revision: promotion.revision })}
          tone="accent"
        />
      ) : null}
    </div>
  ) : null;

  const actions = locked ? null : (
    <>
      {dirty ? <ToneChip icon={Clock} label={w("unsavedChip")} tone="warning" /> : null}
      <Button
        isDisabled={v.save.length > 0 || (promotion !== null && !dirty)}
        isPending={saving}
        size="sm"
        variant="secondary"
        onPress={() => void onSave()}
      >
        {w("saveDraft")}
      </Button>
      <Button
        isDisabled={!submitOk || (mode === "revision" && !dirty)}
        size="sm"
        variant="primary"
        onPress={() => setDialog("submit")}
      >
        {w("submitForApproval")}
      </Button>
    </>
  );

  const decide = mode === "waiting" && promotion?.canApprove === true;
  const who = (id: string | null) => (id ? (names[id] ?? w("anOperator")) : w("anOperator"));

  return (
    <div className="space-y-4">
      <PageHeader actions={actions} badge={badge} description={description} title={title} />

      {notice === "saved" || justSaved ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={w("savedDone")}
        />
      ) : null}
      {notice === "submitted" ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={w("waitingTitle")}
          body={w("waitingBody")}
        />
      ) : null}
      {notice && notice !== "saved" && notice !== "submitted" ? (
        <StatusNote status="success" title={notice} />
      ) : null}

      {mode === "readOnly" ? (
        <StatusNote
          body={w("readOnlyEditorBody")}
          icon={<Lock aria-hidden className="size-4" />}
          title={w("readOnlyEditorTitle")}
        />
      ) : null}

      {mode === "revision" && promotion ? (
        <StatusNote
          body={
            promotion.shownState === "ended"
              ? w("endedNoteBody")
              : promotion.shownState === "live"
                ? w("liveNoteBody")
                : w("revisionNoteBody")
          }
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={
            promotion.shownState === "ended"
              ? w("endedNoteTitle")
              : promotion.shownState === "live"
                ? w("liveNoteTitle")
                : w("revisionNoteTitle")
          }
        />
      ) : null}

      {mode === "waiting" && promotion ? (
        <StatusNote
          body={
            <div className="space-y-2">
              <p>
                {decide
                  ? w("approvalBody")
                  : canEdit
                    ? `${w("waitingBody")} ${w("waitingMine")}`
                    : w("waitingBody")}
              </p>
              {decide ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" onPress={() => setDialog("approve")}>
                    <ShieldKeyhole aria-hidden className="size-4" />
                    {w("approveAction")}
                  </Button>
                  <Button size="sm" variant="danger-soft" onPress={() => setDialog("reject")}>
                    {w("rejectAction")}
                  </Button>
                </div>
              ) : null}
            </div>
          }
          icon={<Clock aria-hidden className="size-4" />}
          status="warning"
          title={decide ? w("approvalTitle") : w("waitingTitle")}
        />
      ) : null}

      {promotion?.state === "rejected" ? (
        <StatusNote
          body={
            <div className="space-y-1">
              {promotion.rejectionReason ? <p dir="auto">“{promotion.rejectionReason}”</p> : null}
              <p className="text-xs">
                {w("rejectedUnchanged")} {w("rejectedEditHint")}
              </p>
            </div>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="danger"
          title={w("rejectedPanelTitle")}
        />
      ) : null}

      {promotion && promotion.state === "approved" && promotion.approvedAt ? (
        <StatusNote
          body={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {w("approvedByAt", {
                  name: who(promotion.approvedBy),
                  at: dubaiDayTime(promotion.approvedAt, formatLocale),
                })}
              </span>
              <Link
                className="inline-flex items-center gap-1 text-sm font-medium text-link"
                to="/website/activity"
              >
                {w("openActivity")}
                <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
              </Link>
            </div>
          }
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={
            promotion.shownState === "live" ? w("approvedPanelLive") : w("approvedPanelScheduled")
          }
        />
      ) : null}

      {saveError ? (
        <StatusNote
          body={
            <div className="space-y-2">
              <p dir="auto">{writeError(saveError)}</p>
              <p className="text-xs">{w("saveFailedBody")}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onPress={() => void onSave()}>
                  {w("saveAgain")}
                </Button>
                <Button size="sm" variant="tertiary" onPress={onCopyWords}>
                  <Copy aria-hidden className="size-4" />
                  {copied ? w("wordsCopied") : w("copyWords")}
                </Button>
              </div>
            </div>
          }
          icon={<CircleExclamation aria-hidden className="size-4" />}
          status="danger"
          title={w("saveFailedTitle")}
        />
      ) : null}

      {!locked && issues.length > 0 ? (
        <StatusNote
          body={
            <ul className="list-disc space-y-0.5 ps-5">
              {issues.slice(0, 8).map((i, n) => (
                <li key={n} dir="auto">
                  {issueText(i)}
                </li>
              ))}
            </ul>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={`${w("fixTitle", { count: issues.length })} · ${w("fixCount", { count: issues.length })}`}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="space-y-4">
          <WhatSection draft={draft} issues={issues} locked={locked} onChange={setDraft} />
          <WordsSection
            accept={accept}
            draft={draft}
            issues={issues}
            locale={locale}
            locked={locked}
            validation={v}
            values={values}
            onAccept={setAccept}
            onChange={setDraft}
            onLocale={setLocale}
          />
        </div>
        <div className="space-y-4">
          <RealValues locale={locale} query={values[locale]} />
          <LiveSource draft={draft} locked={locked} onChange={setDraft} />
          <WhereSection draft={draft} issues={issues} locked={locked} onChange={setDraft} />
          <WhenSection
            draft={draft}
            issues={issues}
            list={list}
            locked={locked}
            promotion={promotion}
            onChange={setDraft}
          />
          {promotion ? <HistorySection id={promotion.id} /> : null}
        </div>
      </div>

      <PreviewSection draft={draft} locale={locale} values={values} />

      {dialog === "submit" ? (
        <SubmitDialog
          blocked={blocked}
          draft={draft}
          name={draft.name.trim() || w("newTitle")}
          validation={v}
          base={base.data ?? null}
          onClose={() => setDialog(null)}
          onRun={async () => {
            const id =
              persistedId.current ?? (dirty || promotion === null ? await persist() : promotion.id);
            persistedId.current = id;
            await submit.mutateAsync({ id });
            setDialog(null);
            void navigate(promotionHref(id), { replace: true, state: { notice: "submitted" } });
            setNotice("submitted");
          }}
        />
      ) : null}
      {dialog === "approve" && promotion ? (
        <ApprovalDialog
          error={approve.error}
          isOpen
          isPending={approve.isPending}
          mode="approve"
          subject={promotion.name}
          onClose={() => setDialog(null)}
          onConfirm={(reason) =>
            approve.mutate(
              { id: promotion.id, reason },
              {
                onSuccess: () => {
                  setDialog(null);
                  const text = w("approvedDone", { name: promotion.name });
                  setNotice(text);
                  void navigate(promotionHref(promotion.id), {
                    replace: true,
                    state: { notice: text },
                  });
                },
              },
            )
          }
        />
      ) : null}
      {dialog === "reject" && promotion ? (
        <ApprovalDialog
          error={reject.error}
          isOpen
          isPending={reject.isPending}
          mode="reject"
          subject={promotion.name}
          onClose={() => setDialog(null)}
          onConfirm={(reason) =>
            reject.mutate(
              { id: promotion.id, reason },
              {
                onSuccess: () => {
                  setDialog(null);
                  const text = w("rejectedDone", { name: promotion.name });
                  setNotice(text);
                  void navigate(promotionHref(promotion.id), {
                    replace: true,
                    state: { notice: text },
                  });
                },
              },
            )
          }
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Field helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */

const issuesOf = (issues: readonly Issue[], field: IssueField, locale?: WebsiteLocale): Issue[] =>
  issues.filter((i) => i.field === field && (locale === undefined || i.locale === locale));

function useFieldError(issues: readonly Issue[]) {
  const issueText = useIssueText();
  return (field: IssueField, locale?: WebsiteLocale): string | null => {
    const found = issuesOf(issues, field, locale);
    return found.length ? found.map(issueText).join(" ") : null;
  };
}

/* ------------------------------------------------------------------------------------------ */
/* What it is                                                                                 */
/* ------------------------------------------------------------------------------------------ */

function WhatSection({
  draft,
  issues,
  locked,
  onChange,
}: {
  draft: PromotionDraft;
  issues: readonly Issue[];
  locked: boolean;
  onChange: (d: PromotionDraft) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  const err = useFieldError(issues);
  const nameError = err("name");
  return (
    <Section
      actions={<span className="text-xs text-muted">{w("nameOnlyOps")}</span>}
      title={w("whatItIs")}
    >
      <div className="space-y-1">
        {locked ? (
          <>
            <p className="text-sm font-medium">{w("kindLabel")}</p>
            <p className="text-sm">{c(PROMOTION_KIND_KEY[draft.kind])}</p>
          </>
        ) : (
          <Choice
            label={w("kindLabel")}
            options={KIND_OPTIONS.map((k) => ({ id: k, label: c(PROMOTION_KIND_KEY[k]) }))}
            value={draft.kind}
            onChange={(kind) => onChange({ ...draft, kind })}
          />
        )}
        <p className="text-xs text-muted">{w(KIND_LONG[draft.kind])}</p>
      </div>
      <TextField
        isDisabled={locked}
        isInvalid={nameError !== null}
        isRequired
        name="name"
        value={draft.name}
        onChange={(name) => onChange({ ...draft, name })}
      >
        <Label>{w("nameLabel")}</Label>
        <Input dir="auto" maxLength={NAME_MAX + 20} />
        <Description>{w("nameHint")}</Description>
        <FieldError>{nameError}</FieldError>
      </TextField>
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Words in each language                                                                     */
/* ------------------------------------------------------------------------------------------ */

function WordsSection({
  draft,
  issues,
  validation,
  locale,
  onLocale,
  accept,
  onAccept,
  locked,
  values,
  onChange,
}: {
  draft: PromotionDraft;
  issues: readonly Issue[];
  validation: Validation;
  locale: WebsiteLocale;
  onLocale: (l: WebsiteLocale) => void;
  accept: WebsiteLocale[];
  onAccept: (a: WebsiteLocale[]) => void;
  locked: boolean;
  values: Record<WebsiteLocale, PlaceholderQuery>;
  onChange: (d: PromotionDraft) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const err = useFieldError(issues);
  const refs = useRef<Partial<Record<WebsiteLocale, HTMLTextAreaElement | null>>>({});

  const setField = (l: WebsiteLocale, f: CopyField, value: string) =>
    onChange({ ...draft, copy: { ...draft.copy, [l]: { ...draft.copy[l], [f]: value } } });

  const insert = (l: WebsiteLocale, token: string) => {
    const el = refs.current[l];
    const text = draft.copy[l].text;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const r = insertToken(text, start, end, token);
    setField(l, "text", r.text);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(r.caret, r.caret);
    });
  };

  const missingTabs = WEBSITE_LOCALES.filter((l) => validation.locales[l] !== "complete");
  const missingNamed = validation.missing.filter((l) => l !== "en");

  return (
    <Section
      actions={
        missingNamed.length > 0 ? (
          <ToneChip
            icon={TriangleExclamation}
            label={w("localeMissingNamed", {
              language: missingNamed.map((l) => LOCALE_NATIVE_NAME[l]).join(", "),
            })}
            tone="danger"
          />
        ) : (
          <span className="text-xs text-muted">{w("wordsBadge")}</span>
        )
      }
      title={w("wordsTitle")}
    >
      {locked ? null : (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{w("insertLabel")}</span>
            {PROMOTION_PLACEHOLDERS.map((token) => (
              <Button
                key={token}
                aria-label={w("insertInto", { token })}
                className="font-mono text-xs"
                size="sm"
                variant="secondary"
                onPress={() => insert(locale, token)}
              >
                <span dir="ltr">{token}</span>
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted">{w("insertHint")}</p>
        </div>
      )}
      <LocaleTabs missing={missingTabs} value={locale} onChange={onLocale}>
        {(l) => {
          const cp = draft.copy[l];
          const completeness = validation.locales[l];
          const q = values[l];
          const filled = q.data ? fillPreview(cp.text.trim(), q.data.values) : null;
          const usesFallback = !cp.text.trim() && l !== "en";
          const typed = [cp.tag, cp.text, cp.linkLabel].some((s) => s.trim() && hasTypedPrice(s));
          const field = (f: CopyField, extra?: ReactNode, area = false) => {
            const e = err(f, l);
            const used = charCount(cp[f].trim());
            return (
              <TextField
                key={f}
                isDisabled={locked}
                isInvalid={e !== null}
                name={`${l}-${f}`}
                value={cp[f]}
                onChange={(val) => setField(l, f, val)}
              >
                <Label>{w(COPY_LABEL[f])}</Label>
                {area ? (
                  <TextArea
                    ref={(el: HTMLTextAreaElement | null) => {
                      refs.current[l] = el;
                    }}
                    rows={3}
                  />
                ) : (
                  <Input />
                )}
                <Description>
                  {area ? (
                    w("sentenceCount", { used, limit: COPY_LIMITS[f] })
                  ) : (
                    <>
                      {w("ofLimit", { used, limit: COPY_LIMITS[f] })}
                      {extra ? (
                        <>
                          {" "}
                          {"·"} {extra}
                        </>
                      ) : null}
                    </>
                  )}
                </Description>
                <FieldError>{e}</FieldError>
              </TextField>
            );
          };
          const hrefErr = err("linkHref");
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <ToneChip
                  icon={completeness === "complete" ? CircleCheck : TriangleExclamation}
                  label={
                    completeness === "complete"
                      ? w("localeComplete")
                      : completeness === "partial"
                        ? w("localePartial")
                        : w("localeMissing")
                  }
                  tone={
                    completeness === "complete"
                      ? "success"
                      : completeness === "partial"
                        ? "warning"
                        : "danger"
                  }
                />
              </div>
              {completeness === "empty" && l !== "en" && !locked ? (
                <div className="space-y-2 rounded-md border border-separator bg-surface-secondary p-3">
                  <p className="text-sm" dir="auto">
                    {w("localeEmptyHint")}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        onChange({
                          ...draft,
                          copy: { ...draft.copy, [l]: copyFromEnglish(draft, l) },
                        })
                      }
                    >
                      {w("copyEnglish")}
                    </Button>
                    <span className="text-xs text-muted">{w("orWord")}</span>
                    <Checkbox
                      isSelected={accept.includes(l)}
                      onChange={(on) =>
                        onAccept(on ? [...accept, l] : accept.filter((x) => x !== l))
                      }
                    >
                      <Checkbox.Content>
                        <Checkbox.Control>
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                        <span className="text-sm">
                          {w("visitorsSeeEnglish", { language: LOCALE_NATIVE_NAME[l] })}
                        </span>
                      </Checkbox.Content>
                    </Checkbox>
                  </div>
                </div>
              ) : null}
              {completeness === "partial" ? (
                <p className="text-xs text-warning-text">{w("localePartialHint")}</p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                {field("tag")}
                {field("text", undefined, true)}
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {field("linkLabel")}
                <TextField
                  isDisabled={locked}
                  isInvalid={hrefErr !== null}
                  name={`${l}-linkHref`}
                  value={draft.linkHref}
                  onChange={(linkHref) => onChange({ ...draft, linkHref })}
                >
                  <Label>{w("fieldLinkHref")}</Label>
                  <Input dir="ltr" maxLength={LINK_MAX + 20} />
                  <Description>{w("hrefHint")}</Description>
                  <FieldError>{hrefErr}</FieldError>
                </TextField>
                {field("dismissLabel", w("dismissHint"))}
              </div>
              {field("ariaLabel", w("ariaHint"))}
              {typed ? (
                <p className="flex items-start gap-2 text-xs text-warning-text" role="status">
                  <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  {w("typedPriceWarn", { price: "{price}" })}
                </p>
              ) : null}
              <div className="flex flex-wrap items-start gap-2 text-sm" role="status">
                <Eye aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                <span className="text-xs text-muted">{w("previewValues")}</span>
                {q.isPending ? (
                  <Skeleton className="h-4 w-48 rounded" />
                ) : usesFallback ? (
                  <span className="text-xs text-muted">{w("previewFallback")}</span>
                ) : filled ? (
                  <span dir={isRtlLocale(l) ? "rtl" : "ltr"} lang={l}>
                    {filled}
                  </span>
                ) : (
                  <span className="text-xs text-muted">{w("previewNothing")}</span>
                )}
              </div>
            </div>
          );
        }}
      </LocaleTabs>
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Real values and the live number                                                            */
/* ------------------------------------------------------------------------------------------ */

function RealValues({ query, locale }: { query: PlaceholderQuery; locale: WebsiteLocale }) {
  const w = useWebsiteT(promotionsStrings);
  const { formatLocale } = useI18n();
  const rows = VALUE_ORDER.map((name) => ({ name }));
  const readAt = query.dataUpdatedAt
    ? dubaiClock(new Date(query.dataUpdatedAt), formatLocale)
    : "—";
  return (
    <Section
      actions={<span className="text-xs text-muted">{w("realValuesHint")}</span>}
      title={w("realValues")}
    >
      {query.isError ? (
        <p className="flex items-start gap-2 text-sm text-danger" role="alert">
          <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
          {w("valuesLoadFailed")}
        </p>
      ) : query.isPending ? (
        <div aria-busy="true" className="space-y-2" role="status">
          {rows.map((r) => (
            <Skeleton key={r.name} className="h-8 rounded-md" />
          ))}
        </div>
      ) : (
        <SummaryTable
          caption={w("realValues")}
          columns={[
            {
              id: "name",
              header: w("colPlaceholder"),
              cell: (r) => (
                <code className="rounded bg-accent-soft px-1.5 py-0.5 font-mono text-xs" dir="ltr">
                  {`{${r.name}}`}
                </code>
              ),
            },
            {
              id: "value",
              header: w("colToday"),
              cell: (r) => {
                const val = query.data?.values[r.name];
                return val === undefined ? (
                  <span className="text-xs text-muted">{w("noValue")}</span>
                ) : (
                  <span
                    className="font-semibold tabular-nums"
                    dir={isRtlLocale(locale) ? "rtl" : "ltr"}
                  >
                    {val}
                  </span>
                );
              },
            },
            {
              id: "from",
              header: w("colFrom"),
              cell: (r) => (
                <span className="text-xs text-muted">
                  {r.name === "placesLeft"
                    ? w(SOURCE_KEY.placesLeft, { time: readAt })
                    : w(SOURCE_KEY[r.name])}
                </span>
              ),
            },
          ]}
          getRowId={(r) => r.name}
          minWidth={300}
          rows={rows}
        />
      )}
    </Section>
  );
}

function LiveSource({
  draft,
  locked,
  onChange,
}: {
  draft: PromotionDraft;
  locked: boolean;
  onChange: (d: PromotionDraft) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  return (
    <Section title={w("liveSourceLabel")}>
      <Picker
        isDisabled={locked}
        label={w("liveSourceLabel")}
        options={[
          { id: "none", label: w("sourceNone") },
          { id: "founding_places_left", label: w("sourceFounding") },
        ]}
        value={draft.liveSource}
        description={w("liveSourceHint")}
        onChange={(id) => {
          if (id === "none" || id === "founding_places_left")
            onChange({ ...draft, liveSource: id });
        }}
      />
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Where it shows                                                                             */
/* ------------------------------------------------------------------------------------------ */

function WhereSection({
  draft,
  issues,
  locked,
  onChange,
}: {
  draft: PromotionDraft;
  issues: readonly Issue[];
  locked: boolean;
  onChange: (d: PromotionDraft) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const err = useFieldError(issues);
  const t = draft.targets;
  const setTargets = (next: Partial<typeof t>) =>
    onChange({ ...draft, targets: { ...t, ...next } });
  const targetError = err("targets");
  return (
    <Section title={w("whereTitle")}>
      <Choice
        label={w("targetPages")}
        options={[
          { id: "all", label: w("modeAll") },
          { id: "groups", label: w("modeGroups") },
          { id: "paths", label: w("modePaths") },
        ]}
        value={t.mode}
        onChange={(mode) => {
          if (!locked) setTargets({ mode });
        }}
      />
      {t.mode === "groups" ? (
        <PathList
          addLabel={w("groupLabel")}
          group
          hint={w("groupHint")}
          list={t.groups}
          locked={locked}
          onChange={(groups) => setTargets({ groups })}
        />
      ) : null}
      {t.mode === "paths" ? (
        <PathList
          addLabel={w("pageLabel")}
          hint={w("pageHint")}
          list={t.paths}
          locked={locked}
          onChange={(paths) => setTargets({ paths })}
        />
      ) : null}
      <div className="space-y-1.5">
        <p className="text-sm font-medium">{w("exceptLabel")}</p>
        <PathList
          addLabel={w("exceptAdd")}
          emptyText={w("exceptNone")}
          list={t.excludePaths}
          locked={locked}
          onChange={(excludePaths) => setTargets({ excludePaths })}
        />
      </div>
      <p className="text-xs text-muted">
        {t.mode === "all" ? w("whereShowsAll") : w("whereShowsSome")}
      </p>
      {targetError ? (
        <p className="text-xs text-danger" role="alert">
          {targetError}
        </p>
      ) : null}
    </Section>
  );
}

function PathList({
  list,
  onChange,
  locked,
  addLabel,
  hint,
  group = false,
  emptyText,
}: {
  list: readonly string[];
  onChange: (next: string[]) => void;
  locked: boolean;
  addLabel: string;
  hint?: string;
  group?: boolean;
  emptyText?: string;
}) {
  const w = useWebsiteT(promotionsStrings);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<{ code: AddPathProblem; path: string } | null>(null);
  const add = () => {
    if (!text.trim()) return;
    const r = addPath(list, text, { group });
    if (r.problem) {
      setProblem({ code: r.problem, path: r.added ?? text.trim() });
      return;
    }
    setProblem(null);
    setText("");
    onChange(r.list);
  };
  const problemText = problem
    ? problem.code === "badPath"
      ? w("pathBad", { path: problem.path })
      : problem.code === "duplicate"
        ? w("pathDuplicate", { path: problem.path })
        : problem.code === "rootGroup"
          ? w("pathRootGroup")
          : w("pathTooMany", { limit: MAX_TARGETS })
    : null;
  return (
    <div className="space-y-2">
      {list.length === 0 && emptyText ? <p className="text-xs text-muted">{emptyText}</p> : null}
      {list.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {list.map((p) => (
            <li
              key={p}
              className="inline-flex items-center gap-1 rounded-md border border-separator bg-surface-secondary ps-2 text-sm"
            >
              <span dir="ltr">{p}</span>
              {locked ? (
                <span className="pe-2" />
              ) : (
                <Button
                  isIconOnly
                  aria-label={w("removeEntry", { path: p })}
                  size="sm"
                  variant="ghost"
                  onPress={() => onChange(removePath(list, p))}
                >
                  <Xmark aria-hidden className="size-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {locked ? null : (
        <div className="flex items-end gap-2">
          <TextField
            className="min-w-0 flex-1"
            isInvalid={problemText !== null}
            name={`path-${addLabel}`}
            value={text}
            onChange={(v) => {
              setText(v);
              setProblem(null);
            }}
          >
            <Label>{addLabel}</Label>
            <Input
              dir="ltr"
              placeholder="/pricing"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
            />
            {hint ? <Description>{hint}</Description> : null}
            <FieldError>{problemText}</FieldError>
          </TextField>
          <Button isDisabled={!text.trim()} size="md" variant="secondary" onPress={add}>
            <Plus aria-hidden className="size-4" />
            {w("addAction")}
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* When and priority                                                                          */
/* ------------------------------------------------------------------------------------------ */

function WhenSection({
  draft,
  issues,
  locked,
  promotion,
  list,
  onChange,
}: {
  draft: PromotionDraft;
  issues: readonly Issue[];
  locked: boolean;
  promotion: WebsitePromotion | null;
  list: ListData | undefined;
  onChange: (d: PromotionDraft) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const { formatLocale } = useI18n();
  const err = useFieldError(issues);
  const [custom, setCustom] = useState(() => priorityPreset(draft.priority) === "custom");
  const preset = custom ? "custom" : priorityPreset(draft.priority);

  // The draft as the clash rule sees it, against every other promotion.
  const clash = useMemo(() => {
    if (draft.kind !== "announcement_bar") return null;
    const startsAt = fromDubaiInput(draft.startsAt);
    if (!startsAt) return null;
    const id = promotion?.id ?? "__draft__";
    const me = {
      ...(promotion ?? ({} as WebsitePromotion)),
      id,
      key: promotion?.key ?? "__draft__",
      name: draft.name.trim() || w("newTitle"),
      kind: draft.kind,
      targets: cleanTargets(draft.targets),
      startsAt,
      endsAt: fromDubaiInput(draft.endsAt),
      priority: draft.priority,
      state: "draft",
      shownState: "draft",
      supersededAt: null,
    } as WebsitePromotion;
    const others = (list?.promotions ?? []).filter(
      (p) => p.id !== id && p.id !== promotion?.revisionOf,
    );
    const clashes = clashesOf(clashDisplays([...others, me]), id);
    return { me, clashes };
  }, [draft, promotion, list, w]);

  const loses = clash?.clashes.find((x) => x.loser.id === clash.me.id);
  const beats = clash?.clashes.find((x) => x.winner.id === clash.me.id);

  const when = (f: "startsAt" | "endsAt", label: string, hint: string, required = false) => {
    const e = err(f);
    return (
      <TextField
        isDisabled={locked}
        isInvalid={e !== null}
        isRequired={required}
        name={f}
        type="datetime-local"
        value={draft[f]}
        onChange={(val) => onChange({ ...draft, [f]: val })}
      >
        <Label>{label}</Label>
        <Input dir="ltr" />
        <Description>{hint}</Description>
        <FieldError>{e}</FieldError>
      </TextField>
    );
  };

  return (
    <Section title={w("whenTitle")}>
      <div className="grid gap-3">
        {when("startsAt", w("startsLabel"), w("startsHint"), true)}
        {when("endsAt", w("endsLabel"), w("endsHint"))}
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">{w("zoneLabel")}</p>
        <p className="flex items-center gap-2 text-sm">
          <Globe aria-hidden className="size-4 text-muted" />
          {w("zoneValue")}
        </p>
        <p className="text-xs text-muted">{w("zoneHint")}</p>
      </div>
      <div className="space-y-2">
        <Choice
          label={w("priorityLabel")}
          options={[
            ...PRIORITY_PRESETS.map((p) => ({
              id: p.id as string,
              label:
                p.id === "first"
                  ? `${w("priorityFirst")} · ${p.value}`
                  : p.id === "normal"
                    ? `${w("priorityNormal")} · ${p.value}`
                    : `${w("priorityLast")} · ${p.value}`,
            })),
            { id: "custom", label: w("priorityCustom") },
          ]}
          value={preset}
          onChange={(id) => {
            if (locked) return;
            if (id === "custom") {
              setCustom(true);
              return;
            }
            setCustom(false);
            const p = PRIORITY_PRESETS.find((x) => x.id === id);
            if (p) onChange({ ...draft, priority: p.value });
          }}
        />
        {preset === "custom" ? (
          <TextField
            isDisabled={locked}
            isInvalid={err("priority") !== null}
            name="priority"
            type="number"
            value={String(draft.priority)}
            onChange={(val) => {
              const n = val === "" ? Number.NaN : Number(val);
              onChange({ ...draft, priority: n });
            }}
          >
            <Label>{w("priorityNumber")}</Label>
            <Input dir="ltr" max={PRIORITY_MAX} min={PRIORITY_MIN} step={1} />
            <FieldError>{err("priority")}</FieldError>
          </TextField>
        ) : null}
        <p className="text-xs text-muted">{w("priorityHint")}</p>
      </div>
      {draft.kind !== "announcement_bar" ? (
        <p className="text-xs text-muted">{w("clashNotBar")}</p>
      ) : loses ? (
        <StatusNote
          body={w("clashesBody", {
            winner: loses.winner.name,
            winnerPriority: loses.winner.priority,
            loser: loses.loser.name,
            loserPriority: loses.loser.priority,
            pages: loses.pages.length ? loses.pages.join(", ") : w("everyPage"),
            from: dubaiDay(new Date(loses.fromMs), formatLocale),
            to: loses.toMs ? dubaiDay(new Date(loses.toMs), formatLocale) : w("noEnd"),
          })}
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("clashesTitle")}
        />
      ) : clash ? (
        <StatusNote
          body={
            beats
              ? w("noClashOther", {
                  name: beats.loser.name,
                  from: dubaiDay(new Date(beats.fromMs), formatLocale),
                  to: beats.toMs ? dubaiDay(new Date(beats.toMs), formatLocale) : w("noEnd"),
                  priority: beats.loser.priority,
                })
              : undefined
          }
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={w("noClashTitle")}
        />
      ) : null}
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* History                                                                                    */
/* ------------------------------------------------------------------------------------------ */

const HISTORY_WORD = {
  created: "histCreated",
  edited: "histEdited",
  submitted: "histSubmitted",
  approved: "histApproved",
  rejected: "histRejected",
  paused: "histPaused",
  resumed: "histResumed",
  ended: "histEnded",
  superseded: "histSuperseded",
  other: "histOther",
} as const;

function HistorySection({ id }: { id: string }) {
  const w = useWebsiteT(promotionsStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const q = useWebsitePromotionHistory(id);
  return (
    <Section
      actions={
        <Link
          className="inline-flex items-center gap-1 text-sm font-medium text-link"
          to="/website/activity"
        >
          {w("historyOpenLog")}
          <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
        </Link>
      }
      title={w("historyTitle")}
    >
      {q.isPending ? (
        <FrameLoading rows={3} />
      ) : q.isError ? (
        <p className="text-sm text-muted" role="status">
          {w("historyLoadFailed")}
        </p>
      ) : q.data.changes.length === 0 ? (
        <p className="text-sm text-muted">{w("historyEmpty")}</p>
      ) : (
        <Trail
          getKey={(ch) => ch.id}
          items={q.data.changes.slice(0, 12)}
          label={w("historyTitle")}
          render={(ch) => {
            const kind = historyKind(ch.action);
            const fields = historyFields(ch.fields);
            return (
              <>
                <p className="font-medium" dir="auto">
                  {kind === "edited"
                    ? w("histEdited", {
                        fields: fields.length
                          ? fields.map((f) => w(f)).join(", ")
                          : w("histFieldsNone"),
                      })
                    : w(HISTORY_WORD[kind])}
                </p>
                {ch.reason ? (
                  <p className="text-xs text-muted" dir="auto">
                    “{ch.reason}”
                  </p>
                ) : null}
                <p className="text-xs text-muted">
                  {w("histBy", {
                    name: names[ch.actorUserId] ?? w("anOperator"),
                    at: dubaiDayTime(ch.at, formatLocale),
                  })}
                </p>
              </>
            );
          }}
          tone={(ch) => HISTORY_TONE[historyKind(ch.action)]}
        />
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Preview on the real page (drawn from the same words)                                       */
/* ------------------------------------------------------------------------------------------ */

type ThemeMode = "light" | "dark";

function PreviewSection({
  draft,
  locale,
  values,
}: {
  draft: PromotionDraft;
  locale: WebsiteLocale;
  values: Record<WebsiteLocale, PlaceholderQuery>;
}) {
  const w = useWebsiteT(promotionsStrings);
  const pages = useMemo(() => previewPages(draft.targets), [draft.targets]);
  const [page, setPage] = useState<string | null>(null);
  const [lang, setLang] = useState<WebsiteLocale>(locale);
  const [theme, setTheme] = useState<ThemeMode>("light");
  const path = page && pages.includes(page) ? page : pages[0]!;
  const { words, usedLocale } = previewWords(draft, lang, values[lang].data?.values ?? {});
  const rtl = isRtlLocale(usedLocale);
  return (
    <Section
      actions={
        <div className="flex flex-wrap items-end gap-3">
          <Picker
            className="w-44"
            label={w("previewPageLabel")}
            options={pages.map((p) => ({ id: p, label: w("previewPage", { path: p }) }))}
            value={path}
            onChange={(id) => setPage(id)}
          />
          <Choice
            label={w("previewLanguage")}
            options={WEBSITE_LOCALES.map((l) => ({ id: l, label: LOCALE_NATIVE_NAME[l] }))}
            value={lang}
            onChange={setLang}
          />
          <Choice
            label={w("previewTheme")}
            options={[
              { id: "light" as ThemeMode, label: w("themeLight") },
              { id: "dark" as ThemeMode, label: w("themeDark") },
            ]}
            value={theme}
            onChange={setTheme}
          />
        </div>
      }
      title={w("previewTitle")}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <figure className="space-y-2">
          <figcaption className="flex items-center gap-2 text-xs font-semibold uppercase text-muted">
            <Display aria-hidden className="size-3.5" />
            {w("previewDesktop")}
          </figcaption>
          <Drawing
            kind={draft.kind}
            path={path}
            rtl={rtl}
            theme={theme}
            usedLocale={usedLocale}
            words={words}
          />
        </figure>
        <figure className="space-y-2">
          <figcaption className="flex items-center gap-2 text-xs font-semibold uppercase text-muted">
            <Smartphone aria-hidden className="size-3.5" />
            {w("previewPhone")}
          </figcaption>
          <Drawing
            phone
            kind={draft.kind}
            path={path}
            rtl={rtl}
            theme={theme}
            usedLocale={usedLocale}
            words={words}
          />
          <p className="text-xs text-muted">{w("previewPhoneNote")}</p>
        </figure>
      </div>
      <p className="text-xs text-muted">{w("previewFoot")}</p>
    </Section>
  );
}

function Drawing({
  words,
  kind,
  path,
  theme,
  rtl,
  usedLocale,
  phone = false,
}: {
  words: ReturnType<typeof previewWords>["words"];
  kind: PromotionKind;
  path: string;
  theme: ThemeMode;
  rtl: boolean;
  usedLocale: WebsiteLocale;
  phone?: boolean;
}) {
  const w = useWebsiteT(promotionsStrings);
  const pw = phoneWords(words);
  const hasWords = words.text !== null || words.tag !== "";
  const bar = (
    <div
      className={`flex items-center gap-2 border-b border-separator bg-surface-secondary px-3 py-1.5 text-xs ${
        kind === "page_banner" ? "rounded-md border" : ""
      }`}
      dir={rtl ? "rtl" : "ltr"}
      lang={usedLocale}
    >
      {words.tag ? (
        <span className="rounded bg-accent px-1.5 py-0.5 font-bold text-accent-foreground">
          {words.tag}
        </span>
      ) : null}
      {phone ? null : (
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{words.text ?? ""}</span>
      )}
      {(phone ? pw.linkLabel : words.linkLabel) ? (
        <span
          className={`inline-flex items-center gap-1 font-semibold underline ${phone ? "flex-1" : ""}`}
        >
          {phone ? pw.linkLabel : words.linkLabel}
          <ArrowRight aria-hidden className="size-3 rtl:-scale-x-100" />
        </span>
      ) : null}
      <Xmark aria-hidden className="ms-auto size-3.5 shrink-0 text-muted" />
      <span className="sr-only">{words.dismissLabel || w("previewClose")}</span>
    </div>
  );
  return (
    <div
      className={`${theme} overflow-hidden rounded-lg border border-separator bg-background text-foreground ${
        phone ? "mx-auto w-60 rounded-2xl border-2" : ""
      }`}
      data-theme={theme}
      style={
        theme === "light"
          ? ({ "--brand-mark": "var(--grass-volt)" } as React.CSSProperties)
          : undefined
      }
    >
      {!hasWords ? (
        <p className="p-3 text-xs text-muted" role="status">
          {w("previewNoWords")}
        </p>
      ) : kind === "announcement_bar" ? (
        bar
      ) : null}
      <div className="flex items-center justify-between gap-3 border-b border-separator px-3 py-2">
        <Wordmark className="h-4 text-sm" />
        <div aria-hidden className="flex gap-1.5">
          <Skeleton className="h-2 w-8 rounded" />
          <Skeleton className="h-2 w-8 rounded" />
          {phone ? null : <Skeleton className="h-2 w-8 rounded" />}
        </div>
      </div>
      {kind === "page_banner" && hasWords ? <div className="p-2">{bar}</div> : null}
      <div className="space-y-2 p-4">
        <p className="font-heading text-xs font-bold uppercase tracking-wide text-muted" dir="ltr">
          {pageLabel(path, "/")}
        </p>
        <Skeleton className="h-5 w-3/4 rounded" />
        <Skeleton className="h-5 w-1/2 rounded" />
        <Skeleton className="h-2.5 w-full rounded" />
        <Skeleton className="h-2.5 w-5/6 rounded" />
        {kind === "pricing_callout" && hasWords ? (
          <div className="pt-2">
            <p className="mb-1 text-[10px] font-semibold uppercase text-muted">
              {w("previewCalloutLabel")}
            </p>
            {bar}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Submit for approval                                                                        */
/* ------------------------------------------------------------------------------------------ */

const THING_WORD = {
  dates: "thingDates",
  pages: "thingPages",
  priority: "thingPriority",
  link: "thingLink",
  kind: "thingKind",
  name: "thingName",
  liveNumber: "thingLiveNumber",
} as const;

function SubmitDialog({
  draft,
  validation,
  blocked,
  base,
  name,
  onClose,
  onRun,
}: {
  draft: PromotionDraft;
  validation: Validation;
  blocked: WebsiteLocale[];
  base: WebsitePromotion | null;
  name: string;
  onClose: () => void;
  onRun: () => Promise<void>;
}) {
  const w = useWebsiteT(promotionsStrings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const list = submitChecklist(base, draft);
  const langs = (ls: readonly WebsiteLocale[]) => ls.map((l) => LOCALE_NATIVE_NAME[l]).join(", ");
  return (
    <ActionDialog
      body={
        <ul className="space-y-2">
          {list.wordsChanged.length > 0 ? (
            <Check ok>
              {list.isNew
                ? w("submitWordsNew", { languages: langs(list.wordsChanged) })
                : w("submitWordsChanged", { languages: langs(list.wordsChanged) })}
            </Check>
          ) : null}
          {list.isNew ? (
            <Check ok>{w("submitNewPromotion")}</Check>
          ) : list.changed.length > 0 ? (
            <Check ok>
              {w("submitDatesChanged", {
                things: list.changed.map((x) => w(THING_WORD[x])).join(", "),
              })}
            </Check>
          ) : list.wordsChanged.length === 0 ? (
            <Check ok>{w("submitNothingChanged")}</Check>
          ) : (
            <Check ok>{w("submitDatesSame")}</Check>
          )}
          <li className="flex items-start gap-2">
            <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span>{w("submitApprover")}</span>
          </li>
          <li className="text-xs text-muted">{w("submitSaves")}</li>
        </ul>
      }
      canConfirm={!busy && blocked.length === 0}
      confirmLabel={w("submitConfirm")}
      error={error}
      isOpen
      isPending={busy}
      reason="none"
      subject={w("submitSub", { name, count: list.languagesComplete.length })}
      title={w("submitTitle")}
      onClose={onClose}
      onConfirm={() => {
        setBusy(true);
        setError(null);
        onRun()
          .catch((e: unknown) => setError(e))
          .finally(() => setBusy(false));
      }}
    />
  );
}

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? (
        <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
      ) : (
        <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning-text" />
      )}
      <span>{children}</span>
    </li>
  );
}
