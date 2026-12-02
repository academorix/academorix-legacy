import type { CampaignDetail, InAppCampaignRow } from "@academorix/api";
import {
  useAudiences,
  useCampaign,
  useCreateCampaign,
  useInAppCampaigns,
  useInAppResults,
  useMarketingAudiencePreview,
  useScheduleCampaign,
  useUpdateCampaign,
} from "@academorix/api/react";
import {
  campaignEditable,
  emptyAudience,
  IN_APP_FORMATS,
  IN_APP_LIMITS,
  MARKETING_LOCALES,
  type Id,
  type InAppFormat,
  type MarketingLocale,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { ArrowsRotateRight, CircleCheck, Display, Plus } from "@gravity-ui/icons";
import {
  Button,
  Card,
  Description,
  FieldError,
  Input,
  Label,
  Link,
  Switch,
  Tabs,
  TextArea,
  TextField,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";

import { Notice, SubPageHeader } from "@/components/platform";
import { ChoiceCards, type ChoiceCardOption } from "@/components/platform/choice-cards";
import { notify } from "@/components/platform/notify";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";
import { useNow } from "@/hooks/use-now";

import { KpiStrip } from "../analytics/kpi-strip";
import { MetricKpi } from "../analytics/metric-kpi";
import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../crud";
import { EnumCombobox } from "../pickers";
import { ToneChip } from "../tone-chip";
import { DetailSkeleton, ErrorNote, PageHeader } from "../ui";
import {
  emptyInAppDraft,
  inAppDraftFrom,
  inAppFieldErrors,
  inAppPreview,
  inAppReady,
  inAppSchedule,
  percentOf,
  toInAppInput,
  type InAppDraft,
  type InAppField,
} from "./in-app-model";
import {
  CampaignStateChip,
  isoToZonedWall,
  useErrorText,
  useFormatDateTime,
  useFormatNumber,
  useMarketingPolicy,
  useMayManageMarketing,
  zonedWallToIso,
} from "./shared";

/*
 * In-app messages (row R1-100, ACA-899) under /marketing/in-app:
 *
 *   InAppFormats   /marketing/in-app                     the four formats, what is showing, the list
 *   InAppCompose   /marketing/in-app/new, /:id/edit      format, audience, copy per language, button,
 *                                                        window, close rule, a live preview
 *   InAppResults   /marketing/in-app/:id                 counts only (never a person)
 *
 * An in-app message is a campaign on the in-app channel only: the server checks the format,
 * consent in both layers and the recipient rule (guardians and adult athletes, never a minor).
 * The preview fills a field with a neutral sample label, never a person's name; the website bar
 * is public and fills none. Make and send need `marketing.manage` (the buttons only hide).
 */

type Translate = ReturnType<typeof useT>;

const ALL = "__everyone";

// --- the four formats ----------------------------------------------------------------------------

/** A small drawing of where the format shows (decorative; the label carries the meaning). */
function FormatSketch({ format }: { format: InAppFormat }) {
  const frame = "relative block h-16 w-full bg-background";
  const line = "block h-1.5 rounded-full bg-surface-tertiary";
  if (format === "banner")
    return (
      <span className={frame}>
        <span className="absolute inset-x-2 top-2 block h-3 rounded-control bg-accent" />
        <span className={`${line} absolute inset-x-2 top-7`} />
        <span className={`${line} absolute start-2 end-8 top-10`} />
      </span>
    );
  if (format === "popup")
    return (
      <span className={frame}>
        <span className={`${line} absolute inset-x-2 top-2`} />
        <span className="absolute inset-x-5 top-4 block h-10 rounded-control border border-separator bg-surface">
          <span className="absolute inset-x-2 top-2 block h-1.5 rounded-full bg-accent" />
        </span>
      </span>
    );
  if (format === "inbox_card")
    return (
      <span className={frame}>
        <span className="absolute inset-x-2 top-2 block h-4 rounded-control border border-separator bg-surface" />
        <span className="absolute inset-x-2 top-7 block h-4 rounded-control border border-accent bg-surface" />
        <span className={`${line} absolute inset-x-2 top-12`} />
      </span>
    );
  return (
    <span className={frame}>
      <span className="absolute inset-x-0 top-0 block h-3 bg-accent" />
      <span className={`${line} absolute inset-x-4 top-6`} />
      <span className={`${line} absolute start-4 end-12 top-9`} />
    </span>
  );
}

function useFormatOptions(): ChoiceCardOption<InAppFormat>[] {
  const t = useT();
  return IN_APP_FORMATS.map((f) => ({
    id: f,
    label: t(`marketing.inApp.format.${f}`),
    description: t(`marketing.inApp.formatHint.${f}`),
    preview: <FormatSketch format={f} />,
  }));
}

function LiveChip({ live }: { live: boolean }) {
  const t = useT();
  return live ? (
    <ToneChip icon={CircleCheck} label={t("marketing.inApp.live")} tone="success" />
  ) : null;
}

function useWindowText(timeZone: string) {
  const t = useT();
  const when = useFormatDateTime(timeZone);
  return (startsAt: string | null, endsAt: string | null) =>
    startsAt && endsAt
      ? t("marketing.inApp.window.range", { from: when(startsAt), to: when(endsAt) })
      : endsAt
        ? t("marketing.inApp.window.until", { to: when(endsAt) })
        : t("marketing.inApp.window.open");
}

/** `/marketing/in-app` — InAppFormats: the formats with what is showing, and every in-app message. */
export function InAppMessagesView() {
  const t = useT();
  const navigate = useNavigate();
  const n = useFormatNumber();
  const policy = useMarketingPolicy();
  const when = useFormatDateTime(policy.timezone);
  const windowText = useWindowText(policy.timezone);
  const mayManage = useMayManageMarketing();
  const q = useInAppCampaigns();
  const rows = useResource({
    noun: t("marketing.inApp.noun"),
    plural: t("marketing.inApp.plural"),
    module: "M10",
    list: { ...q, data: q.data?.items },
  });

  const columns: readonly ResourceColumn<InAppCampaignRow>[] = [
    {
      id: "name",
      header: t("marketing.inApp.col.name"),
      isPrimary: true,
      sortable: true,
      value: (r) => r.name,
      cell: (r) => (
        <Link className="font-semibold text-link" href={`/marketing/in-app/${r.id}`}>
          {r.name}
        </Link>
      ),
    },
    {
      id: "format",
      header: t("marketing.inApp.col.format"),
      sortable: true,
      card: "subtitle",
      value: (r) => t(`marketing.inApp.format.${r.format}`),
    },
    {
      id: "state",
      header: t("marketing.inApp.col.state"),
      sortable: true,
      card: "status",
      value: (r) => t(`marketing.state.${r.state}`),
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <CampaignStateChip state={r.state} />
          <LiveChip live={r.live} />
        </span>
      ),
    },
    {
      id: "window",
      header: t("marketing.inApp.col.window"),
      card: "field",
      value: (r) => r.endsAt ?? "",
      cell: (r) => <span className="type-small">{windowText(r.startsAt, r.endsAt)}</span>,
    },
    {
      id: "recipients",
      header: t("marketing.inApp.col.recipients"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.recipients,
      cell: (r) =>
        r.format === "website_bar" ? (
          <span className="text-muted">{t("marketing.inApp.publicShort")}</span>
        ) : (
          <span className="tabular-nums">{n(r.recipients)}</span>
        ),
    },
    {
      id: "created",
      header: t("marketing.inApp.col.created"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.createdAt,
      cell: (r) => <time dateTime={r.createdAt}>{when(r.createdAt)}</time>,
    },
  ];

  const rowActions: readonly RowAction<InAppCampaignRow>[] = [
    {
      id: "results",
      label: t("marketing.inApp.action.results"),
      onAction: (r) => void navigate(`/marketing/in-app/${r.id}`),
    },
    {
      id: "edit",
      label: t("marketing.inApp.action.edit"),
      isAvailable: (r) => mayManage && campaignEditable(r.state),
      onAction: (r) => void navigate(`/marketing/in-app/${r.id}/edit`),
    },
    {
      id: "open",
      label: t("marketing.inApp.action.openCampaign"),
      onAction: (r) => void navigate(`/marketing/campaigns/${r.id}`),
    },
  ];

  const formats = useFormatOptions();
  const counts = new Map((q.data?.formats ?? []).map((f) => [f.format, f]));

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button onPress={() => void navigate("/marketing/in-app/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.inApp.new")}
            </Button>
          ) : null
        }
        description={t("marketing.inApp.pageDescription")}
        title={t("marketing.inApp.pageTitle")}
      />
      <section
        aria-label={t("marketing.inApp.formatsLabel")}
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {formats.map((f) => {
          const c = counts.get(f.id);
          return (
            <Card key={f.id} className="flex flex-col gap-3 p-4">
              <span
                aria-hidden
                className="block overflow-hidden rounded-surface border border-separator"
              >
                {f.preview}
              </span>
              <div className="space-y-1">
                <h2 className="type-h4">{f.label}</h2>
                <p className="type-small text-muted">{f.description}</p>
              </div>
              <dl className="grid grid-cols-3 gap-2 type-small">
                {(["live", "scheduled", "drafts"] as const).map((k) => (
                  <div key={k}>
                    <dt className="text-muted">{t(`marketing.inApp.count.${k}`)}</dt>
                    <dd className="font-semibold tabular-nums">{c ? n(c[k]) : "—"}</dd>
                  </div>
                ))}
              </dl>
              {mayManage ? (
                <Button
                  className="mt-auto self-start"
                  size="sm"
                  variant="secondary"
                  onPress={() => void navigate(`/marketing/in-app/new?format=${f.id}`)}
                >
                  {t("marketing.inApp.createFormat", { format: f.label })}
                </Button>
              ) : null}
            </Card>
          );
        })}
      </section>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <ResourceTable
          ariaLabel={t("marketing.inApp.pageTitle")}
          columns={columns}
          csvFilename="marketing-in-app"
          empty={{
            title: t("marketing.inApp.empty"),
            description: t("marketing.inApp.emptyHint"),
            pictogram: "report",
          }}
          getRowId={(r) => r.id}
          initialSort={{ column: "created", direction: "descending" }}
          resource={rows}
          rowActions={rowActions}
        />
      )}
    </div>
  );
}

// --- compose -------------------------------------------------------------------------------------

/** `/marketing/in-app/new[?format=]` — InAppCompose for a new message. */
export function InAppComposeRoute() {
  const t = useT();
  const [params] = useSearchParams();
  const asked = params.get("format");
  const format = (IN_APP_FORMATS as readonly string[]).includes(asked ?? "")
    ? (asked as InAppFormat)
    : "banner";
  const openedAt = useNow();
  const initial = useMemo(
    () => ({
      ...emptyInAppDraft(new Date(openedAt), t("marketing.inApp.compose.defaultName")),
      format,
    }),
    [openedAt, t, format],
  );
  return <InAppCompose key={format} initial={initial} saved={null} />;
}

/** `/marketing/in-app/:campaignId/edit` — InAppCompose for a draft (or one awaiting approval). */
export function EditInAppRoute() {
  const { campaignId } = useParams();
  const t = useT();
  const q = useCampaign(campaignId as Id<"campaign">);
  if (q.isError)
    return (
      <Card>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <DetailSkeleton label={t("marketing.inApp.loading")} rows={6} />;
  if (!q.data.inApp) return <Navigate replace to={`/marketing/campaigns/${q.data.id}`} />;
  if (!campaignEditable(q.data.state) || !q.data.can.edit)
    return <Navigate replace to={`/marketing/in-app/${q.data.id}`} />;
  return <InAppCompose key={q.data.id} initial={inAppDraftFrom(q.data)} saved={q.data} />;
}

const FIELD_KEYS = {
  name: "marketing.inApp.error.name",
  body: "marketing.inApp.error.body",
  bodyLength: "marketing.inApp.error.bodyLength",
  title: "marketing.inApp.error.body",
  titleLength: "marketing.inApp.error.titleLength",
  popupTitle: "marketing.inApp.error.popupTitle",
  fields: "marketing.inApp.error.fields",
  publicFields: "marketing.inApp.error.publicFields",
  ends: "marketing.inApp.error.ends",
  endsBeforeStart: "marketing.inApp.error.endsBeforeStart",
  tooLong: "marketing.inApp.error.tooLong",
  ctaUrl: "marketing.inApp.error.ctaUrl",
  ctaLabel: "marketing.inApp.error.ctaLabel",
  ctaLabelLength: "marketing.inApp.error.ctaLabelLength",
} as const satisfies Record<InAppField, string>;

function errorLine(t: Translate, f: InAppField, format: InAppFormat): string {
  return t(FIELD_KEYS[f], {
    max:
      f === "bodyLength"
        ? IN_APP_LIMITS.body[format]
        : f === "titleLength"
          ? IN_APP_LIMITS.title
          : IN_APP_LIMITS.ctaLabel,
    days: IN_APP_LIMITS.maxDays,
  });
}

function InAppCompose({
  initial,
  saved: loaded,
}: {
  initial: InAppDraft;
  saved: CampaignDetail | null;
}) {
  const t = useT();
  const navigate = useNavigate();
  const n = useFormatNumber();
  const errorText = useErrorText();
  const policy = useMarketingPolicy();
  const tz = policy.timezone;
  const { tenant } = useTenant();
  const audiences = useAudiences();
  const create = useCreateCampaign();
  const update = useUpdateCampaign();
  const schedule = useScheduleCampaign();
  const formats = useFormatOptions();

  const [draft, setDraft] = useState<InAppDraft>(initial);
  const [saved, setSaved] = useState<CampaignDetail | null>(loaded);
  const [locale, setLocale] = useState<MarketingLocale>("en");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const set = <K extends keyof InAppDraft>(k: K, v: InAppDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));
  const setCopy = (l: MarketingLocale, patch: Partial<InAppDraft["copy"][MarketingLocale]>) =>
    setDraft((d) => ({ ...d, copy: { ...d.copy, [l]: { ...d.copy[l], ...patch } } }));

  const openedAt = useNow();
  const now = useMemo(() => new Date(openedAt), [openedAt]);
  const errors = inAppFieldErrors(draft, now);
  const ready = inAppReady(draft, now);
  const show = (f: InAppField) => touched && errors.has(f);
  const publicBar = draft.format === "website_bar";
  const savedAudience = audiences.data?.items.find((a) => a.id === draft.audienceId) ?? null;
  const preview = useMarketingAudiencePreview(
    publicBar ? null : { filters: savedAudience?.filters ?? emptyAudience(), channels: ["in_app"] },
  );
  const max = IN_APP_LIMITS.body[draft.format];
  const copy = draft.copy[locale];
  const sample = {
    first_name: t("marketing.inApp.compose.sampleFirstName"),
    academy_name: tenant?.name ?? t("common.academy"),
    team_name: t("marketing.inApp.compose.sampleTeam"),
  };
  const shown = inAppPreview(draft, locale, sample);
  const ctaLabel =
    draft.ctaLabel[locale].trim() ||
    draft.ctaLabel.en.trim() ||
    t("marketing.inApp.compose.buttonLabel");
  const sendAt = inAppSchedule(draft, now);
  const title = saved
    ? t("marketing.inApp.compose.editTitle")
    : t("marketing.inApp.compose.newTitle");

  /** Create the draft, or update it with its version. */
  const persist = async (): Promise<CampaignDetail> => {
    const input = toInAppInput(draft);
    if (!saved) {
      const made = await create.mutateAsync(input);
      setSaved(made);
      return made;
    }
    const { kind: _kind, ...patch } = input;
    const next = await update.mutateAsync({
      campaignId: saved.id,
      version: saved.version,
      ...patch,
    });
    setSaved(next);
    return next;
  };

  const guarded = async (fn: () => Promise<void>) => {
    setTouched(true);
    if (!ready) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify.danger(t("marketing.inApp.compose.saveFailed"), { description: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = () =>
    void guarded(async () => {
      const c = await persist();
      notify.success(t("marketing.inApp.compose.saved"));
      if (!loaded) void navigate(`/marketing/in-app/${c.id}/edit`, { replace: true });
    });

  const send = () =>
    void guarded(async () => {
      const c = await persist();
      const result = await schedule.mutateAsync({
        campaignId: c.id,
        version: c.version,
        schedule: inAppSchedule(draft, new Date()),
      });
      notify.success(
        result.state === "awaiting_approval"
          ? t("marketing.inApp.compose.sentForApproval")
          : sendAt.kind === "at"
            ? t("marketing.inApp.compose.scheduled")
            : t("marketing.inApp.compose.sent"),
      );
      void navigate(`/marketing/in-app/${c.id}`);
    });

  return (
    <div className="space-y-6">
      <title>{`${title} · Academorix Console`}</title>
      <SubPageHeader fallback="/marketing/in-app" title={title} />
      <Notice kind="info">{t("marketing.inApp.compose.consentNote")}</Notice>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        <Card className="min-w-0 space-y-6 p-4 sm:p-5">
          <TextField
            isRequired
            className="max-w-md"
            isInvalid={show("name")}
            value={draft.name}
            onChange={(v) => set("name", v)}
          >
            <Label>{t("marketing.inApp.compose.name")}</Label>
            <Input maxLength={120} />
            <Description>{t("marketing.inApp.compose.nameHint")}</Description>
            <FieldError>{errorLine(t, "name", draft.format)}</FieldError>
          </TextField>

          <div className="space-y-2">
            <p className="type-label">{t("marketing.inApp.compose.format")}</p>
            <ChoiceCards
              ariaLabel={t("marketing.inApp.compose.format")}
              className="grid-cols-2 lg:grid-cols-4"
              options={formats}
              value={draft.format}
              onChange={(f) => set("format", f)}
            />
          </div>

          {publicBar ? (
            <Notice kind="tip">{t("marketing.inApp.compose.publicNote")}</Notice>
          ) : (
            <div className="space-y-2">
              <EnumCombobox
                className="max-w-md"
                description={t("marketing.inApp.compose.audienceHint")}
                label={t("marketing.inApp.compose.audience")}
                options={[
                  { id: ALL, label: t("marketing.inApp.compose.audienceAll") },
                  ...(audiences.data?.items ?? []).map((a) => ({ id: a.id, label: a.name })),
                ]}
                value={draft.audienceId ?? ALL}
                onChange={(id) => set("audienceId", !id || id === ALL ? null : id)}
              />
              <p aria-live="polite" className="type-small text-muted">
                {preview.data
                  ? t("marketing.inApp.compose.reach", { count: n(preview.data.recipients) })
                  : t("marketing.inApp.compose.reachLoading")}
              </p>
            </div>
          )}

          <div className="space-y-3">
            <p className="type-label">{t("marketing.inApp.compose.copy")}</p>
            <Tabs
              selectedKey={locale}
              onSelectionChange={(k) => setLocale(String(k) as MarketingLocale)}
            >
              <Tabs.ListContainer>
                <Tabs.List aria-label={t("marketing.content.languages")} className="w-max">
                  {MARKETING_LOCALES.map((l) => (
                    <Tabs.Tab key={l} id={l}>
                      {t(`marketing.locale.${l}`)}
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>
            <div className="space-y-3" dir={locale === "ar" ? "rtl" : "ltr"} lang={locale}>
              <TextField
                isInvalid={show("popupTitle") || show("titleLength")}
                value={copy.title}
                onChange={(v) => setCopy(locale, { title: v })}
              >
                <Label>
                  {draft.format === "popup"
                    ? t("marketing.inApp.compose.title")
                    : t("marketing.inApp.compose.titleOptional")}
                </Label>
                <Input maxLength={IN_APP_LIMITS.title} />
                <Description>
                  {t("marketing.content.charCount", {
                    count: n(copy.title.length),
                    max: n(IN_APP_LIMITS.title),
                  })}
                </Description>
                <FieldError>
                  {errorLine(t, show("popupTitle") ? "popupTitle" : "titleLength", draft.format)}
                </FieldError>
              </TextField>
              <TextField
                isInvalid={
                  show("body") || show("bodyLength") || show("fields") || show("publicFields")
                }
                value={copy.body}
                onChange={(v) => setCopy(locale, { body: v })}
              >
                <Label>{t("marketing.inApp.compose.body")}</Label>
                <TextArea
                  rows={draft.format === "popup" || draft.format === "inbox_card" ? 5 : 3}
                />
                <Description>
                  {t("marketing.content.charCount", { count: n(copy.body.length), max: n(max) })}
                  {" · "}
                  {publicBar
                    ? t("marketing.inApp.compose.noFields")
                    : t("marketing.inApp.compose.fieldsHint")}
                </Description>
                <FieldError>
                  {errorLine(
                    t,
                    (["publicFields", "fields", "bodyLength", "body"] as const).find((f) =>
                      errors.has(f),
                    ) ?? "body",
                    draft.format,
                  )}
                </FieldError>
              </TextField>
            </div>
          </div>

          <div className="space-y-3">
            <p className="type-label">{t("marketing.inApp.compose.button")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                isInvalid={show("ctaLabel") || show("ctaLabelLength")}
                value={draft.ctaLabel[locale]}
                onChange={(v) => set("ctaLabel", { ...draft.ctaLabel, [locale]: v })}
              >
                <Label>
                  {t("marketing.inApp.compose.buttonLabelIn", {
                    language: t(`marketing.locale.${locale}`),
                  })}
                </Label>
                <Input
                  dir={locale === "ar" ? "rtl" : "ltr"}
                  lang={locale}
                  maxLength={IN_APP_LIMITS.ctaLabel}
                />
                <FieldError>
                  {errorLine(t, show("ctaLabel") ? "ctaLabel" : "ctaLabelLength", draft.format)}
                </FieldError>
              </TextField>
              <TextField
                isInvalid={show("ctaUrl")}
                value={draft.ctaUrl}
                onChange={(v) => set("ctaUrl", v)}
              >
                <Label>{t("marketing.inApp.compose.buttonUrl")}</Label>
                <Input dir="ltr" maxLength={IN_APP_LIMITS.ctaUrl} />
                <Description>{t("marketing.inApp.compose.buttonUrlHint")}</Description>
                <FieldError>{errorLine(t, "ctaUrl", draft.format)}</FieldError>
              </TextField>
            </div>
          </div>

          <div className="space-y-3">
            <p className="type-label">{t("marketing.inApp.compose.window")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                value={draft.startsAt ? isoToZonedWall(draft.startsAt, tz) : ""}
                onChange={(v) => set("startsAt", v ? zonedWallToIso(v, tz) : null)}
              >
                <Label>{t("marketing.inApp.compose.starts")}</Label>
                <Input type="datetime-local" />
                <Description>
                  {t("marketing.inApp.compose.startsHint", { timezone: tz })}
                </Description>
              </TextField>
              <TextField
                isInvalid={show("ends") || show("endsBeforeStart") || show("tooLong")}
                isRequired={draft.format !== "inbox_card"}
                value={draft.endsAt ? isoToZonedWall(draft.endsAt, tz) : ""}
                onChange={(v) => set("endsAt", v ? zonedWallToIso(v, tz) : null)}
              >
                <Label>{t("marketing.inApp.compose.ends")}</Label>
                <Input type="datetime-local" />
                <Description>
                  {draft.format === "inbox_card"
                    ? t("marketing.inApp.compose.endsInboxHint")
                    : t("marketing.inApp.compose.endsHint", { days: IN_APP_LIMITS.maxDays })}
                </Description>
                <FieldError>
                  {errorLine(
                    t,
                    (["ends", "endsBeforeStart", "tooLong"] as const).find((f) => errors.has(f)) ??
                      "ends",
                    draft.format,
                  )}
                </FieldError>
              </TextField>
            </div>
            {draft.format === "banner" ? (
              <Switch isSelected={draft.dismissible} onChange={(on) => set("dismissible", on)}>
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Label>{t("marketing.inApp.compose.dismissible")}</Label>
                </Switch.Content>
              </Switch>
            ) : (
              <p className="type-small text-muted">{t("marketing.inApp.compose.alwaysCloses")}</p>
            )}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
            <Button
              isDisabled={busy}
              variant="tertiary"
              onPress={() => void navigate("/marketing/in-app")}
            >
              {t("marketing.inApp.compose.cancel")}
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                isDisabled={busy}
                isPending={busy && !schedule.isPending}
                variant="secondary"
                onPress={saveDraft}
              >
                {t("marketing.inApp.compose.save")}
              </Button>
              <Button isDisabled={busy} isPending={busy && schedule.isPending} onPress={send}>
                {sendAt.kind === "at"
                  ? t("marketing.inApp.compose.schedule")
                  : t("marketing.inApp.compose.send")}
              </Button>
            </div>
          </footer>
          {touched && errors.size ? (
            <p aria-live="polite" className="type-small text-danger" role="status">
              {t("marketing.inApp.compose.fixFirst")}
            </p>
          ) : null}
        </Card>

        <aside aria-label={t("marketing.inApp.compose.preview")} className="min-w-0 space-y-3">
          <Card className="space-y-3 p-4">
            <div className="space-y-1">
              <h2 className="type-h4">{t("marketing.inApp.compose.preview")}</h2>
              <p className="type-small text-muted">
                {publicBar
                  ? t("marketing.inApp.compose.previewPublic")
                  : t("marketing.inApp.compose.previewHint")}
              </p>
            </div>
            <InAppPreview
              body={shown.body}
              cta={draft.ctaUrl.trim() ? ctaLabel : null}
              dir={locale === "ar" ? "rtl" : "ltr"}
              dismissible={draft.format === "banner" ? draft.dismissible : true}
              format={draft.format}
              lang={locale}
              title={shown.title}
            />
          </Card>
        </aside>
      </div>
    </div>
  );
}

/** What the member (or visitor) sees, drawn from tokens. Decorative close mark: the label says it. */
function InAppPreview({
  format,
  title,
  body,
  cta,
  dismissible,
  dir,
  lang,
}: {
  format: InAppFormat;
  title: string;
  body: string;
  cta: string | null;
  dismissible: boolean;
  dir: "ltr" | "rtl";
  lang: MarketingLocale;
}) {
  const t = useT();
  const empty = !title && !body;
  const text = (
    <div className="min-w-0 flex-1 space-y-1">
      {title ? <p className="type-small font-semibold">{title}</p> : null}
      <p className="type-small whitespace-pre-line">
        {empty ? (
          <span className="text-muted">{t("marketing.inApp.compose.previewEmpty")}</span>
        ) : (
          body
        )}
      </p>
      {cta ? <span className="type-small inline-block font-semibold text-link">{cta}</span> : null}
    </div>
  );
  const closeNote = dismissible ? (
    <span className="type-caption shrink-0 text-muted">
      {t("marketing.inApp.compose.previewClose")}
    </span>
  ) : null;
  return (
    <div
      className="overflow-hidden rounded-surface border border-separator bg-background"
      data-testid="in-app-preview"
      dir={dir}
      lang={lang}
    >
      {format === "website_bar" || format === "banner" ? (
        <div className="flex items-start gap-3 border-b border-separator bg-accent-soft p-3 text-accent-soft-foreground">
          {text}
          {closeNote}
        </div>
      ) : null}
      {format === "popup" ? (
        <div className="p-4">
          <div className="flex items-start gap-3 rounded-surface border border-separator bg-surface p-4 shadow-overlay">
            {text}
            {closeNote}
          </div>
        </div>
      ) : null}
      {format === "inbox_card" ? (
        <div className="p-3">
          <div className="flex items-start gap-3 rounded-surface border border-separator bg-surface p-3">
            {text}
          </div>
        </div>
      ) : null}
      <div aria-hidden className="space-y-2 p-3">
        <span className="block h-2 w-3/4 rounded-full bg-surface-tertiary" />
        <span className="block h-2 w-1/2 rounded-full bg-surface-tertiary" />
      </div>
      {format !== "website_bar" ? (
        <p className="type-caption border-t border-separator p-3 text-muted">
          {t("marketing.inApp.compose.previewFootnote")}
        </p>
      ) : null}
    </div>
  );
}

// --- results -------------------------------------------------------------------------------------

/** `/marketing/in-app/:campaignId` — InAppResults: counts only, refreshed while it shows. */
export function InAppResultsRoute() {
  const { campaignId } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const n = useFormatNumber();
  const policy = useMarketingPolicy();
  const when = useFormatDateTime(policy.timezone);
  const windowText = useWindowText(policy.timezone);
  const mayManage = useMayManageMarketing();
  const c = useCampaign(campaignId as Id<"campaign">);
  const live = c.data
    ? c.data.state === "scheduled" || c.data.state === "sending" || c.data.state === "sent"
    : false;
  const q = useInAppResults(campaignId as Id<"campaign">, { live });
  const title = c.data?.name ?? t("marketing.inApp.results.title");

  if (c.data && !c.data.inApp) return <Navigate replace to={`/marketing/campaigns/${c.data.id}`} />;

  return (
    <div className="space-y-6">
      <title>{`${title} · Academorix Console`}</title>
      <SubPageHeader
        actions={
          c.data ? (
            <>
              {mayManage && c.data.can.edit && campaignEditable(c.data.state) ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => void navigate(`/marketing/in-app/${c.data!.id}/edit`)}
                >
                  {t("marketing.inApp.action.edit")}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => void navigate(`/marketing/campaigns/${c.data!.id}`)}
              >
                {t("marketing.inApp.action.openCampaign")}
              </Button>
            </>
          ) : null
        }
        fallback="/marketing/in-app"
        title={title}
      />
      <PageState
        error={c.error ?? q.error}
        isPending={!c.data || !q.data}
        label={t("marketing.inApp.loading")}
        onRetry={() => {
          void c.refetch();
          void q.refetch();
        }}
        rows={4}
      >
        {c.data && q.data ? (
          <div className="space-y-5">
            <Card className="space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <ToneChip
                  icon={Display}
                  label={t(`marketing.inApp.format.${q.data.format}`)}
                  tone="default"
                />
                <CampaignStateChip state={q.data.state} />
                <LiveChip live={q.data.live} />
              </div>
              <dl className="grid gap-3 type-small sm:grid-cols-3">
                <div>
                  <dt className="text-muted">{t("marketing.inApp.col.window")}</dt>
                  <dd>{windowText(q.data.startsAt, q.data.endsAt)}</dd>
                </div>
                <div>
                  <dt className="text-muted">{t("marketing.inApp.results.sentAt")}</dt>
                  <dd>{q.data.sentAt ? when(q.data.sentAt) : "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted">{t("marketing.inApp.compose.audience")}</dt>
                  <dd>
                    {q.data.format === "website_bar"
                      ? t("marketing.inApp.publicShort")
                      : c.data.audienceLabel}
                  </dd>
                </div>
              </dl>
            </Card>
            <p
              aria-live="polite"
              className="type-small flex flex-wrap items-center gap-1.5 text-muted"
            >
              {q.data.live ? <ArrowsRotateRight aria-hidden className="size-3.5" /> : null}
              {t("marketing.inApp.results.updated", { time: when(q.data.updatedAt) })}
              {" · "}
              {t("marketing.inApp.results.countsOnly")}
            </p>
            {q.data.format === "website_bar" ? (
              <Notice kind="info">{t("marketing.inApp.results.visitorsNote")}</Notice>
            ) : (
              <KpiStrip label={t("marketing.inApp.results.metricsLabel")}>
                <MetricKpi
                  label={t("marketing.inApp.results.delivered")}
                  value={q.data.delivered}
                />
                <MetricKpi
                  detail={t("marketing.inApp.results.share", {
                    share: n(percentOf(q.data.seen, q.data.delivered)),
                  })}
                  label={t("marketing.inApp.results.seen")}
                  value={q.data.seen}
                />
                <MetricKpi
                  label={t("marketing.inApp.results.impressions")}
                  value={q.data.impressions}
                />
                <MetricKpi
                  detail={t("marketing.inApp.results.share", {
                    share: n(percentOf(q.data.clicked, q.data.delivered)),
                  })}
                  label={t("marketing.inApp.results.clicked")}
                  value={q.data.clicked}
                />
                <MetricKpi
                  detail={t("marketing.inApp.results.share", {
                    share: n(percentOf(q.data.dismissed, q.data.delivered)),
                  })}
                  label={t("marketing.inApp.results.dismissed")}
                  value={q.data.dismissed}
                />
                <MetricKpi
                  detail={t("marketing.inApp.results.skippedHint")}
                  label={t("marketing.inApp.results.skipped")}
                  value={q.data.skipped}
                />
              </KpiStrip>
            )}
          </div>
        ) : null}
      </PageState>
    </div>
  );
}
