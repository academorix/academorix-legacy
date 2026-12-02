import type { PersonalisationFieldInfo } from "@academorix/api";
import {
  CONTENT_LIMITS,
  copyFor,
  MARKETING_LOCALES,
  PERSONALISATION_FIELDS,
  personalise,
  preferenceLine,
  smsOptOutLine,
  smsSegments,
  unknownFields,
  validateContent,
  type MarketingChannel,
  type MarketingContent,
  type MarketingCopy,
  type MarketingLocale,
  type PersonalisationField,
} from "@academorix/domain";
import { Bell, CircleExclamation } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Switch, Tabs, TextField } from "@heroui/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";
import { SOURCE_CATALOG, strings } from "@/functions/strings.function";

import { useChannelLabel, useFormatNumber } from "./shared";
import { Notice } from "@/components/platform";
import { RichTextEditor } from "@/components/platform/rich-text";

/*
 * The content editor shared by the campaign wizard and the template editor (2.3, 3.3, 3.4):
 * English / Arabic / Russian tabs (each sent to recipients in that language), the personalisation field
 * picker (allow-listed fields only), optional SMS-specific text, inline problems, and the
 * per-channel previews in the language being edited.
 */

type FieldSlot = "subject" | "title" | "body" | "sms";

const isEmptyCopy = (c: MarketingCopy | undefined) =>
  !c || (!c.subject?.trim() && !c.title?.trim() && !c.body?.trim());

/** Drop empty languages so an untouched tab is not validated as "missing". */
function tidy(content: MarketingContent): MarketingContent {
  const out: MarketingContent = { default: {} };
  for (const [key, langs] of Object.entries(content) as [
    keyof MarketingContent,
    Partial<Record<MarketingLocale, MarketingCopy>> | undefined,
  ][]) {
    if (!langs) continue;
    const kept: Partial<Record<MarketingLocale, MarketingCopy>> = {};
    for (const l of MARKETING_LOCALES) if (!isEmptyCopy(langs[l])) kept[l] = langs[l]!;
    if (key === "default") out.default = kept;
    // A channel block stays while it exists ("custom SMS text" on), even before it has text.
    else out[key] = kept;
  }
  return out;
}

/** Localised problems with a content block (the domain's `validateContent` is the gate). */
export function useContentProblems(content: MarketingContent): string[] {
  const t = useT();
  return useMemo(() => {
    const out: string[] = [];
    const blocks: [string, MarketingCopy][] = [];
    for (const [key, langs] of Object.entries(content)) {
      if (!langs) continue;
      for (const l of MARKETING_LOCALES) {
        const copy = (langs as Partial<Record<MarketingLocale, MarketingCopy>>)[l];
        if (!copy) continue;
        const where =
          key === "default"
            ? t(`marketing.locale.${l}`)
            : `${t(`marketing.channel.${key as MarketingChannel}`)} · ${t(`marketing.locale.${l}`)}`;
        blocks.push([where, copy]);
      }
    }
    if (!blocks.length) out.push(t("marketing.content.empty"));
    for (const [where, copy] of blocks) {
      if (!copy.body?.trim()) out.push(t("marketing.content.bodyRequired", { where }));
      for (const field of ["subject", "title", "body"] as const) {
        const text = copy[field];
        if (!text) continue;
        const label = t(`marketing.content.field.${field}`);
        if (text.length > CONTENT_LIMITS[field])
          out.push(
            t("marketing.content.tooLong", { where, field: label, max: CONTENT_LIMITS[field] }),
          );
        for (const f of unknownFields(text))
          out.push(t("marketing.content.unknownField", { where, field: `{{${f}}}` }));
      }
    }
    if (!out.length) out.push(...validateContent(content));
    return out;
  }, [content, t]);
}

export function ContentEditor({
  value,
  onChange,
  channels,
  fields,
  academyName,
  isDisabled,
  toolbar,
}: {
  value: MarketingContent;
  onChange: (next: MarketingContent) => void;
  /** Which channel fields and previews to show. */
  channels: readonly MarketingChannel[];
  fields: readonly PersonalisationFieldInfo[];
  academyName: string;
  isDisabled?: boolean;
  /** Above the tabs (the wizard's template picker). */
  toolbar?: ReactNode;
}) {
  const t = useT();
  const [locale, setLocale] = useState<MarketingLocale>("en");
  const [focus, setFocus] = useState<FieldSlot>("body");
  const refs = useRef<Partial<Record<FieldSlot, HTMLInputElement | HTMLTextAreaElement | null>>>(
    {},
  );
  const problems = useContentProblems(value);
  const hasEmail = channels.includes("email");
  const hasTitle = channels.includes("push") || channels.includes("in_app");
  const hasSms = channels.includes("sms");
  const smsCustom = Boolean(value.sms);

  const copy = value.default[locale] ?? { body: "" };
  const smsCopy = value.sms?.[locale] ?? { body: "" };

  const setCopy = (patch: Partial<MarketingCopy>) =>
    onChange(tidy({ ...value, default: { ...value.default, [locale]: { ...copy, ...patch } } }));
  const setSms = (body: string) =>
    onChange({ ...tidy(value), sms: { ...value.sms, [locale]: { body } } });

  const read = (slot: FieldSlot) =>
    slot === "sms" ? smsCopy.body : slot === "body" ? copy.body : (copy[slot] ?? "");
  const write = (slot: FieldSlot, text: string) =>
    slot === "sms" ? setSms(text) : setCopy({ [slot]: text });

  const insert = (field: PersonalisationField) => {
    const token = `{{${field}}}`;
    const el = refs.current[focus];
    const current = read(focus);
    const at = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? at;
    write(focus, current.slice(0, at) + token + current.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };

  const fieldLabel = (f: PersonalisationField) => t(`marketing.field.${f}`);
  const fieldTokens = PERSONALISATION_FIELDS.map((f) => ({ name: f, label: fieldLabel(f) }));
  const slotProps = (slot: FieldSlot) => ({
    isDisabled,
    onFocus: () => setFocus(slot),
  });
  const invalidFields = (text: string | null | undefined) =>
    text ? unknownFields(text).map((f) => `{{${f}}}`) : [];

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <div className="min-w-0 space-y-4">
        {toolbar}
        <Tabs
          selectedKey={locale}
          onSelectionChange={(k) => setLocale(String(k) as MarketingLocale)}
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label={t("marketing.content.languages")} className="w-max">
              {MARKETING_LOCALES.map((l) => (
                <Tabs.Tab key={l} id={l}>
                  {t(`marketing.locale.${l}`)}
                  {isEmptyCopy(value.default[l]) ? null : (
                    <span aria-hidden className="ms-1.5 size-1.5 rounded-full bg-success" />
                  )}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        <div className="space-y-3" dir={locale === "ar" ? "rtl" : "ltr"} lang={locale}>
          {hasEmail ? (
            <TextField
              isInvalid={invalidFields(copy.subject).length > 0}
              value={copy.subject ?? ""}
              onChange={(v) => setCopy({ subject: v })}
              {...slotProps("subject")}
            >
              <Label>{t("marketing.content.field.subject")}</Label>
              <Input
                ref={(el) => {
                  refs.current.subject = el;
                }}
                maxLength={CONTENT_LIMITS.subject}
              />
              <FieldNote count={(copy.subject ?? "").length} max={CONTENT_LIMITS.subject} />
            </TextField>
          ) : null}
          {hasTitle ? (
            <TextField
              isInvalid={invalidFields(copy.title).length > 0}
              value={copy.title ?? ""}
              onChange={(v) => setCopy({ title: v })}
              {...slotProps("title")}
            >
              <Label>{t("marketing.content.field.title")}</Label>
              <Input
                ref={(el) => {
                  refs.current.title = el;
                }}
                maxLength={CONTENT_LIMITS.title}
              />
              <FieldNote count={(copy.title ?? "").length} max={CONTENT_LIMITS.title} />
            </TextField>
          ) : null}
          <RichTextEditor
            capabilities="sms"
            dir={locale === "ar" ? "rtl" : "ltr"}
            isDisabled={isDisabled}
            label={t("marketing.content.field.body")}
            lang={locale}
            limit={{ kind: "characters", max: CONTENT_LIMITS.body }}
            rows={7}
            tokens={fieldTokens}
            value={copy.body}
            onBlur={() => setFocus("body")}
            onChange={(v) => setCopy({ body: v })}
            onFocus={() => setFocus("body")}
          />
        </div>

        {focus === "subject" || focus === "title" ? (
          <div className="space-y-2">
            <p className="type-label text-muted">{t("marketing.content.insertField")}</p>
            <div
              aria-label={t("marketing.content.insertField")}
              className="flex flex-wrap gap-2"
              role="group"
            >
              {PERSONALISATION_FIELDS.map((f) => (
                <Button
                  key={f}
                  isDisabled={isDisabled}
                  size="sm"
                  variant="secondary"
                  onPress={() => insert(f)}
                >
                  {`{{${f}}}`}
                  <span className="text-muted">· {fieldLabel(f)}</span>
                </Button>
              ))}
            </div>
            <p className="type-small text-muted">{t("marketing.content.fieldsHint")}</p>
          </div>
        ) : null}

        {hasSms ? (
          <div className="space-y-3 rounded-md border border-separator p-3">
            <Switch
              isDisabled={isDisabled}
              isSelected={smsCustom}
              onChange={(on) => {
                if (on) onChange({ ...value, sms: value.sms ?? {} });
                else {
                  const next = { ...value };
                  delete next.sms;
                  onChange(next);
                }
              }}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Label>{t("marketing.content.smsCustom")}</Label>
              </Switch.Content>
            </Switch>
            {smsCustom ? (
              <RichTextEditor
                capabilities="sms"
                description={t("marketing.content.smsHint")}
                dir={locale === "ar" ? "rtl" : "ltr"}
                isDisabled={isDisabled}
                label={t("marketing.content.smsText")}
                lang={locale}
                limit={{ kind: "sms" }}
                rows={3}
                tokens={fieldTokens}
                value={smsCopy.body}
                onChange={setSms}
                onFocus={() => setFocus("sms")}
              />
            ) : null}
          </div>
        ) : null}

        {problems.length && validateContent(value).length ? (
          <Notice kind="danger" role="alert">
            <ul aria-label={t("marketing.content.problems")} className="space-y-1">
              {problems.map((p) => (
                <li key={p} className="flex items-start gap-1.5">
                  <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  {p}
                </li>
              ))}
            </ul>
          </Notice>
        ) : null}
      </div>

      <aside aria-label={t("marketing.preview.title")} className="min-w-0 space-y-3">
        <h3 className="type-label text-muted">
          {t("marketing.preview.titleIn", { language: t(`marketing.locale.${locale}`) })}
        </h3>
        <ChannelPreviews
          academyName={academyName}
          channels={channels}
          content={value}
          fields={fields}
          locale={locale}
        />
      </aside>
    </div>
  );
}

function FieldNote({ count, max }: { count: number; max: number }) {
  const t = useT();
  const n = useFormatNumber();
  return (
    <Description className={count > max ? "text-danger" : undefined}>
      {t("marketing.content.charCount", { count: n(count), max: n(max) })}
    </Description>
  );
}

// --- previews ------------------------------------------------------------------------------------

type MessageLineKey = "marketing.preview.emailFooter" | "marketing.preview.unsubscribe";

/**
 * Catalog lines in the MESSAGE's language (not the UI's): previews show what recipients get. The
 * strings this screen loaded for English (functions/strings.function.ts) are fetched in that
 * language too; until they are in, the line shows in English (every key's fallback).
 */
function useMessageLine(locale: MarketingLocale): (key: MessageLineKey) => string {
  useSyncExternalStore(strings.subscribe, strings.version, strings.version);
  useEffect(() => {
    void strings.ensure(strings.loaded(SOURCE_CATALOG), [locale]);
  }, [locale]);
  return (key) => strings.catalog(locale)[key] ?? strings.catalog(SOURCE_CATALOG)[key] ?? "";
}

export function ChannelPreviews({
  content,
  channels,
  locale,
  fields,
  academyName,
}: {
  content: MarketingContent;
  channels: readonly MarketingChannel[];
  locale: MarketingLocale;
  fields: readonly PersonalisationFieldInfo[];
  academyName: string;
}) {
  const t = useT();
  const channel = useChannelLabel();
  const messageLine = useMessageLine(locale);
  const examples = useMemo(() => {
    const v: Partial<Record<PersonalisationField, string>> = {};
    for (const f of PERSONALISATION_FIELDS)
      v[f] = fields.find((x) => x.field === f)?.example ?? t(`marketing.field.${f}.example`);
    v.academy_name = academyName;
    return v;
  }, [fields, academyName, t]);
  const fill = (s: string | null | undefined) => personalise(s ?? "", examples);
  const dir = locale === "ar" ? "rtl" : "ltr";
  // Spec 051 §54: email previews at phone and desktop widths.
  const [emailView, setEmailView] = useState<"desktop" | "mobile">("desktop");

  if (!channels.length)
    return <p className="type-small text-muted">{t("marketing.preview.pickChannels")}</p>;

  return (
    <div className="space-y-4">
      {channels.map((c) => {
        const copy = copyFor(content, c, locale);
        return (
          <figure key={c} className="space-y-1.5" data-testid={`preview-${c}`}>
            <figcaption className="type-small flex flex-wrap items-center justify-between gap-2 font-semibold">
              {channel(c)}
              {c === "email" && copy ? (
                <Tabs
                  selectedKey={emailView}
                  onSelectionChange={(k) => setEmailView(k === "mobile" ? "mobile" : "desktop")}
                >
                  <Tabs.ListContainer>
                    <Tabs.List aria-label={t("marketing.preview.viewportLabel")} className="w-max">
                      {(["desktop", "mobile"] as const).map((v) => (
                        <Tabs.Tab key={v} id={v}>
                          {t(`marketing.preview.viewport.${v}`)}
                          <Tabs.Indicator />
                        </Tabs.Tab>
                      ))}
                    </Tabs.List>
                  </Tabs.ListContainer>
                </Tabs>
              ) : null}
            </figcaption>
            <div
              className={
                c === "email" && emailView === "mobile" ? "mx-auto max-w-[375px]" : undefined
              }
              data-viewport={c === "email" ? emailView : undefined}
              dir={dir}
              lang={locale}
            >
              {!copy ? (
                <p className="type-small rounded-md border border-dashed border-separator px-3 py-4 text-muted">
                  {t("marketing.preview.nothingYet")}
                </p>
              ) : c === "email" ? (
                <EmailFrame
                  academy={academyName}
                  body={fill(copy.body)}
                  footer={messageLine("marketing.preview.emailFooter").replace(
                    "{academy}",
                    academyName,
                  )}
                  subject={fill(copy.subject) || t("marketing.preview.noSubject")}
                  unsubscribe={messageLine("marketing.preview.unsubscribe")}
                />
              ) : c === "push" ? (
                <div className="flex gap-3 rounded-2xl bg-surface-secondary p-3 shadow-sm">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
                    <Bell aria-hidden className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="type-small block text-muted">{academyName}</span>
                    <span className="block font-semibold">{fill(copy.title)}</span>
                    <span className="line-clamp-3 block type-small">{fill(copy.body)}</span>
                    <span className="type-small mt-1 block text-muted">
                      {preferenceLine(locale)}
                    </span>
                  </span>
                </div>
              ) : c === "in_app" ? (
                <div className="rounded-md border border-separator bg-surface p-3">
                  <p className="font-semibold">{fill(copy.title)}</p>
                  <p className="mt-1 type-small whitespace-pre-line">{fill(copy.body)}</p>
                  <p className="type-small mt-2 border-t border-separator pt-2 text-muted">
                    {preferenceLine(locale)}
                  </p>
                </div>
              ) : (
                <SmsPreview text={`${fill(copy.body)}\n${smsOptOutLine(locale)}`} />
              )}
            </div>
          </figure>
        );
      })}
    </div>
  );
}

function EmailFrame({
  academy,
  subject,
  body,
  footer,
  unsubscribe,
}: {
  academy: string;
  subject: string;
  body: string;
  footer: string;
  unsubscribe: string;
}) {
  return (
    <div className="overflow-hidden rounded-md border border-separator bg-surface">
      <div className="border-b border-separator px-3 py-2">
        <p className="type-small text-muted">{academy}</p>
        <p className="font-semibold">{subject}</p>
      </div>
      <div className="px-4 py-4">
        <p className="mb-3 type-body-lg font-semibold">{academy}</p>
        <p className="type-small whitespace-pre-line">{body}</p>
      </div>
      <div className="type-small border-t border-separator px-4 py-3 text-muted">
        <p>{footer}</p>
        <p className="mt-1 underline">{unsubscribe}</p>
      </div>
    </div>
  );
}

function SmsPreview({ text }: { text: string }) {
  const t = useT();
  const n = useFormatNumber();
  const seg = smsSegments(text);
  return (
    <div className="space-y-1.5">
      <p className="max-w-[300px] rounded-2xl rounded-es-sm bg-surface-secondary px-3 py-2 type-small whitespace-pre-line">
        {text}
      </p>
      <p className="type-small text-muted" data-testid="sms-segments">
        {t("marketing.preview.smsCount", {
          chars: n(seg.units),
          segments: seg.segments,
          encoding: t(`marketing.preview.encoding.${seg.encoding}`),
        })}
      </p>
    </div>
  );
}
