import type { SiteLink, SiteLocale, SiteText } from "@academorix/domain";
import { ArrowDown, ArrowUp, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Switch, TextArea, TextField } from "@heroui/react";
import { createContext, useContext, useId, useState, type ReactNode } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { ChoiceCards } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { arrayMove, newLink, withText } from "./website-model";
import { EditorSegment } from "./editor-bits";
import { useLanguageName } from "./language-switch";
import { LANGUAGES, dirOf } from "./languages.ts";

/*
 * The Website editor's form fields (the end panel; canvas EditorMain, EditorLiveSection). Text
 * the public reads is typed per language: one language at a time (the top bar's Language), the
 * default language's words shown as the placeholder while translating. A one-line field shows
 * how much of its limit is used beside its label ("30 / 120"). Values that are the same in every
 * language (an address on the web, an email, a phone) are plain fields, written left to right.
 *
 * Choices the person can see (a background, a layout, a colour) are picture choices (ui.md
 * "Choosing how something looks"); a setting on a scale (space around a section) and two to four
 * short options that change at once (the week's first day) are a segmented control; a longer
 * fixed list is the picker.
 */

export interface LangProps {
  lang: SiteLocale;
  defaultLocale: SiteLocale;
}

/** A language in its own script (ui.md: a language is never shown by a flag or translated). */
export const NATIVE_LANGUAGE: Record<SiteLocale, string> = Object.fromEntries(
  LANGUAGES.map((l) => [l.code, l.native]),
) as Record<SiteLocale, string>;

/** Arabic, Urdu and Persian fields read right to left. */
export { dirOf };

/** "30 / 120": how much of a one-line field's limit is used (decorative; the limit is enforced). */
function Count({ value, max }: { value: string; max: number }) {
  return (
    <span aria-hidden className="type-caption shrink-0 text-muted tabular-nums">
      {value.length} / {max}
    </span>
  );
}

/** The label row of a field: the label, then the count at the end when there is one. */
function LabelRow({ label, count }: { label: ReactNode; count?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-2">
      <Label>{label}</Label>
      {count}
    </div>
  );
}

/** One language of a per-language text. */
export function LangText({
  label,
  value,
  lang,
  defaultLocale,
  onChange,
  multiline,
  help,
  maxLength,
  isRequired,
  isDisabled,
  isInvalid,
  placeholder,
}: LangProps & {
  label: string;
  value: SiteText | undefined;
  onChange: (t: SiteText) => void;
  multiline?: boolean;
  help?: string;
  maxLength?: number;
  isRequired?: boolean;
  isDisabled?: boolean;
  isInvalid?: boolean;
  /** An example in the empty field of the default language ("e.g. Come and try a session"). */
  placeholder?: string;
}) {
  // Translating: the default language's words show as the hint of what to write. A placeholder
  // takes the field's direction, so when the two languages read in opposite directions (English
  // into Urdu) the hint is a line under the field in its own direction instead.
  const languageName = useLanguageName();
  const t = useT();
  const opposite = dirOf(lang) !== dirOf(defaultLocale);
  const hint = lang === defaultLocale ? placeholder : value?.[defaultLocale];
  const hintBelow = lang !== defaultLocale && opposite && !!hint;
  const text = value?.[lang] ?? "";
  return (
    <TextField
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      isRequired={isRequired && lang === defaultLocale}
      maxLength={maxLength}
      value={text}
      onChange={(v) => onChange(withText(value, lang, v))}
    >
      <LabelRow count={maxLength ? <Count max={maxLength} value={text} /> : null} label={label} />
      {multiline ? (
        <TextArea
          className="resize-none"
          dir={dirOf(lang)}
          lang={lang}
          placeholder={hintBelow ? undefined : hint}
          rows={4}
        />
      ) : (
        <Input dir={dirOf(lang)} lang={lang} placeholder={hintBelow ? undefined : hint} />
      )}
      {help ? <Description>{help}</Description> : null}
      {hintBelow ? (
        <Description>
          <bdi dir={dirOf(defaultLocale)} lang={defaultLocale}>
            {t("console.website.language.hintIn", {
              language: languageName(defaultLocale),
              text: hint,
            })}
          </bdi>
        </Description>
      ) : null}
    </TextField>
  );
}

/**
 * Every language of a text at once, one row per language in its own script (canvas
 * EditorLiveSection, "Public name"): for words that are short and must exist in each language
 * the site speaks, such as the public name of a chosen record.
 */
export function AllLangText({
  label,
  value,
  locales,
  defaultLocale,
  onChange,
  maxLength,
  help,
  isRequired,
}: {
  label: string;
  value: SiteText | undefined;
  locales: readonly SiteLocale[];
  defaultLocale: SiteLocale;
  onChange: (t: SiteText) => void;
  maxLength: number;
  help?: string;
  /** The default language must be filled (the others fall back to it). */
  isRequired?: boolean;
}) {
  const id = useId();
  return (
    <fieldset aria-describedby={help ? `${id}-help` : undefined} className="grid min-w-0 gap-1.5">
      <legend className="mb-1.5 type-small leading-snug font-semibold!">{label}</legend>
      {locales.map((l) => {
        const text = value?.[l] ?? "";
        return (
          <TextField
            key={l}
            aria-label={`${label}, ${NATIVE_LANGUAGE[l]}`}
            className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2"
            isRequired={!!isRequired && l === defaultLocale}
            maxLength={maxLength}
            value={text}
            onChange={(v) => onChange(withText(value, l, v))}
          >
            <span aria-hidden className="type-small text-muted" dir={dirOf(l)} lang={l}>
              {NATIVE_LANGUAGE[l]}
            </span>
            <div className="relative min-w-0">
              <Input className="w-full pe-14" dir={dirOf(l)} lang={l} />
              <span className="pointer-events-none absolute inset-y-0 end-2 flex items-center">
                <Count max={maxLength} value={text} />
              </span>
            </div>
          </TextField>
        );
      })}
      {help ? (
        <p className="type-small text-muted" id={`${id}-help`}>
          {help}
        </p>
      ) : null}
    </fieldset>
  );
}

/** A language-neutral value: a path, a web address, an email, a phone. */
export function PlainText({
  label,
  value,
  onChange,
  help,
  inputMode,
  maxLength,
  isDisabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  help?: string;
  inputMode?: "url" | "email" | "tel";
  maxLength?: number;
  isDisabled?: boolean;
}) {
  return (
    <TextField isDisabled={isDisabled} maxLength={maxLength} value={value} onChange={onChange}>
      <LabelRow
        count={maxLength && maxLength >= 40 ? <Count max={maxLength} value={value} /> : null}
        label={label}
      />
      <Input dir="ltr" inputMode={inputMode} />
      {help ? <Description>{help}</Description> : null}
    </TextField>
  );
}

/**
 * A yes / no: the switch with its words, and a line under it. A switch that can't be changed now
 * says why in that line (ui.md "Every interactive element has every state": disabled, reason
 * nearby).
 */
export function Toggle({
  label,
  isSelected,
  onChange,
  isDisabled,
  help,
}: {
  /** The words; a language row adds the Beta chip beside its name. */
  label: ReactNode;
  isSelected: boolean;
  onChange: (v: boolean) => void;
  isDisabled?: boolean;
  /** The line under the words: what it does, or why it can't be changed now. */
  help?: string;
}) {
  const id = useId();
  return (
    <Switch
      aria-describedby={help ? id : undefined}
      className="w-full"
      isDisabled={isDisabled}
      isSelected={isSelected}
      onChange={onChange}
    >
      <Switch.Content className="flex w-full items-start justify-between gap-3">
        <span className="grid min-w-0 gap-1">
          <Label className="type-small font-semibold!">{label}</Label>
          {help ? (
            <span className="type-caption text-muted" id={id}>
              {help}
            </span>
          ) : null}
        </span>
        <Switch.Control className="mt-0.5 shrink-0">
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );
}

/** A fixed set of values with no visible result (an event's type): the picker every list uses. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  fallback,
}: {
  label: string;
  value: T | undefined;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
  /** What an unset value means (the renderer's default). */
  fallback: T;
}) {
  return (
    <EnumCombobox
      label={label}
      options={options}
      value={value ?? fallback}
      onChange={(id) => {
        const next = options.find((o) => o.id === id);
        if (next) onChange(next.id);
      }}
    />
  );
}

/**
 * Two to four options the person can see (a background, a layout, a colour): one card per
 * option with a small token-drawn picture, a radio and a name (ui.md "Choosing how something
 * looks"). The picture is decorative; the radio and the name carry the choice.
 */
export function PictureChoice<T extends string>({
  label,
  value,
  options,
  onChange,
  fallback,
  help,
  isDisabled,
}: {
  label: string;
  value: T | undefined;
  options: readonly { id: T; label: string; preview: ReactNode; isDisabled?: boolean }[];
  onChange: (v: T) => void;
  fallback: T;
  /** One line under the cards: the consequence of the current choice. */
  help?: string;
  isDisabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <span className="type-small leading-snug font-semibold!" id={id}>
        {label}
      </span>
      <ChoiceCards<T>
        ariaLabel={label}
        isDisabled={isDisabled}
        look="board"
        options={options}
        value={value ?? fallback}
        onChange={onChange}
      />
      {help ? <p className="type-caption text-muted">{help}</p> : null}
    </div>
  );
}

/** A setting on a scale or two to four short options that change at once: a segmented group. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  fallback,
}: {
  label: string;
  value: T | undefined;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
  fallback: T;
}) {
  return (
    <div className="grid gap-1.5">
      <span aria-hidden className="type-small leading-snug font-semibold!">
        {label}
      </span>
      <EditorSegment<T>
        ariaLabel={label}
        options={options}
        value={value ?? fallback}
        onChange={onChange}
      />
    </div>
  );
}

/** A page a link can open: the site's own pages and the built-in ones (canvas EditorMain). */
export interface LinkPage {
  path: string;
  name: string;
}

const LinkPagesContext = createContext<readonly LinkPage[] | null>(null);

/** The pages "Opens" offers, set once around the settings panel by the editor. */
export const LinkPagesProvider = LinkPagesContext.Provider;

/** The "Another address" choice of the page picker. */
const OTHER = "__address";

/** A link: the words per language and where it goes (a page path, https://, mailto:, tel:). */
export function LinkFields({
  link,
  lang,
  defaultLocale,
  onChange,
  labelText,
  opensLabel,
}: LangProps & {
  link: SiteLink;
  onChange: (l: SiteLink) => void;
  /** The field's name ("Button", "Link"). */
  labelText?: string;
  /** The page picker's name ("Opens", "The button opens"). */
  opensLabel?: string;
}) {
  const t = useT();
  const pages = useContext(LinkPagesContext);
  const known = pages?.find((p) => p.path === link.href) ?? null;
  // "Another address" stays chosen while the address is typed, even when it is still empty.
  const [typing, setTyping] = useState(false);
  const other = !pages || typing || (!known && link.href !== "");
  return (
    <div className="grid gap-3">
      <LangText
        defaultLocale={defaultLocale}
        label={labelText ?? t("console.settings.website.linkLabel")}
        lang={lang}
        maxLength={40}
        value={link.label}
        onChange={(label) => onChange({ ...link, label })}
      />
      {pages ? (
        // "Opens: Book a trial": a page of the site or a built-in one, or another address.
        <EnumCombobox
          description={other ? undefined : t("console.website.link.opensHelp")}
          label={opensLabel ?? t("console.website.link.opens")}
          options={[
            ...pages.map((p) => ({ id: p.path, label: p.name, description: p.path })),
            { id: OTHER, label: t("console.website.link.other") },
          ]}
          value={other ? OTHER : (known?.path ?? null)}
          onChange={(id) => {
            if (id === OTHER || id === null) {
              setTyping(true);
              if (known) onChange({ ...link, href: "" });
              return;
            }
            setTyping(false);
            onChange({ ...link, href: id });
          }}
        />
      ) : null}
      {other ? (
        <PlainText
          help={t("console.settings.website.linkHelp")}
          inputMode="url"
          label={t("console.settings.website.linkHref")}
          maxLength={500}
          value={link.href}
          onChange={(href) => onChange({ ...link, href: href.trim() })}
        />
      ) : null}
    </div>
  );
}

/** A link that may be absent: "Add …" until there is one, then its fields and Remove. */
export function OptionalLink({
  link,
  lang,
  defaultLocale,
  onChange,
  title,
}: LangProps & {
  link: SiteLink | null | undefined;
  onChange: (l: SiteLink | null) => void;
  title: string;
}) {
  const t = useT();
  if (!link)
    return (
      <Button
        className="justify-self-start"
        size="sm"
        variant="secondary"
        onPress={() => onChange(newLink())}
      >
        <Plus aria-hidden />
        {t("console.website.field.addNamed", { name: title })}
      </Button>
    );
  return (
    <FieldGroup
      actions={
        <Button
          isIconOnly
          aria-label={t("console.settings.website.remove", { name: title })}
          size="sm"
          variant="ghost"
          onPress={() => onChange(null)}
        >
          <TrashBin aria-hidden />
        </Button>
      }
      title={title}
    >
      <LinkFields
        defaultLocale={defaultLocale}
        labelText={t("console.settings.website.linkLabel")}
        lang={lang}
        link={link}
        onChange={onChange}
      />
    </FieldGroup>
  );
}

/** A titled group of fields inside the settings panel. */
export function FieldGroup({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="grid gap-4 rounded-surface border border-separator bg-surface p-3"
    >
      <div className="flex min-h-8 items-center gap-2">
        <h4 className="type-small min-w-0 flex-1 font-semibold!">{title}</h4>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** A label and its count over a list ("Programmes shown", "4 chosen · up to 24"). */
export function ListHead({ label, count, id }: { label: string; count?: string; id?: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-2">
      <span className="type-small leading-snug font-semibold!" id={id}>
        {label}
      </span>
      {count ? <span className="type-caption shrink-0 text-muted">{count}</span> : null}
    </div>
  );
}

/**
 * A list of items (highlights, numbers, questions, links): each in its own group with Move up,
 * Move down and Remove, then "Add …" until `max`.
 */
export function ItemList<T>({
  items,
  max,
  name,
  addLabel,
  newItem,
  onChange,
  children,
}: {
  items: readonly T[];
  max: number;
  /** The accessible name of item `i` ("Question 2"). */
  name: (item: T, i: number) => string;
  /** "Add …" (absent with `newItem`: items come from elsewhere, no Add button). */
  addLabel?: string;
  newItem?: () => T;
  onChange: (items: T[]) => void;
  children: (item: T, set: (next: T) => void, i: number) => ReactNode;
}) {
  const t = useT();
  return (
    <div className="grid gap-3">
      {items.map((item, i) => {
        const label = name(item, i);
        return (
          <FieldGroup
            key={i}
            actions={
              <div className="flex shrink-0 gap-1">
                <Button
                  isIconOnly
                  aria-label={t("console.settings.website.moveUp", { name: label })}
                  isDisabled={i === 0}
                  size="sm"
                  variant="ghost"
                  onPress={() => onChange(arrayMove(items, i, i - 1))}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  isIconOnly
                  aria-label={t("console.settings.website.moveDown", { name: label })}
                  isDisabled={i === items.length - 1}
                  size="sm"
                  variant="ghost"
                  onPress={() => onChange(arrayMove(items, i, i + 1))}
                >
                  <ArrowDown aria-hidden />
                </Button>
                <Button
                  isIconOnly
                  aria-label={t("console.settings.website.remove", { name: label })}
                  size="sm"
                  variant="ghost"
                  onPress={() => onChange(items.filter((_, k) => k !== i))}
                >
                  <TrashBin aria-hidden />
                </Button>
              </div>
            }
            title={label}
          >
            {children(item, (next) => onChange(items.map((x, k) => (k === i ? next : x))), i)}
          </FieldGroup>
        );
      })}
      {addLabel && newItem ? (
        <Button
          className="justify-self-start"
          isDisabled={items.length >= max}
          size="sm"
          variant="secondary"
          onPress={() => onChange([...items, newItem()])}
        >
          <Plus aria-hidden />
          {addLabel}
        </Button>
      ) : null}
      {addLabel && newItem && items.length >= max ? (
        <p className="type-small text-muted">{t("console.website.field.atMost", { count: max })}</p>
      ) : null}
    </div>
  );
}
