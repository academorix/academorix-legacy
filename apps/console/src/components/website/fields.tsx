import type { SiteLink, SiteLocale, SiteText } from "@academorix/domain";
import { ArrowDown, ArrowUp, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Switch, TextArea, TextField } from "@heroui/react";
import type { ReactNode } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { useT } from "@/lib/i18n";

import { arrayMove, newLink, withText } from "./website-model";

/*
 * The Website editor's form fields (the end panel). Text the public reads is typed per language:
 * one language at a time (the top bar's Language), the default language's words shown as the
 * placeholder while translating. Values that are the same in every language (an address on the
 * web, an email, a phone) are plain fields, written left to right.
 */

export interface LangProps {
  lang: SiteLocale;
  defaultLocale: SiteLocale;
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
}: LangProps & {
  label: string;
  value: SiteText | undefined;
  onChange: (t: SiteText) => void;
  multiline?: boolean;
  help?: string;
  maxLength?: number;
  isRequired?: boolean;
}) {
  const dir = lang === "ar" ? "rtl" : "ltr";
  // Translating: the default language's words show as the hint of what to write.
  const hint = lang === defaultLocale ? undefined : value?.[defaultLocale];
  return (
    <TextField
      isRequired={isRequired && lang === defaultLocale}
      maxLength={maxLength}
      value={value?.[lang] ?? ""}
      onChange={(v) => onChange(withText(value, lang, v))}
    >
      <Label>{label}</Label>
      {multiline ? (
        <TextArea dir={dir} lang={lang} placeholder={hint} rows={4} />
      ) : (
        <Input dir={dir} lang={lang} placeholder={hint} />
      )}
      {help ? <Description>{help}</Description> : null}
    </TextField>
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
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  help?: string;
  inputMode?: "url" | "email" | "tel";
  maxLength?: number;
}) {
  return (
    <TextField maxLength={maxLength} value={value} onChange={onChange}>
      <Label>{label}</Label>
      <Input dir="ltr" inputMode={inputMode} />
      {help ? <Description>{help}</Description> : null}
    </TextField>
  );
}

export function Toggle({
  label,
  isSelected,
  onChange,
  isDisabled,
}: {
  label: string;
  isSelected: boolean;
  onChange: (v: boolean) => void;
  isDisabled?: boolean;
}) {
  return (
    <Switch isDisabled={isDisabled} isSelected={isSelected} onChange={onChange}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Label>{label}</Label>
      </Switch.Content>
    </Switch>
  );
}

/** A fixed set of values (layout, tone, spacing …): the searchable picker every list uses. */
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

/** A link: the words per language and where it goes (a page path, https://, mailto:, tel:). */
export function LinkFields({
  link,
  lang,
  defaultLocale,
  onChange,
  labelText,
}: LangProps & {
  link: SiteLink;
  onChange: (l: SiteLink) => void;
  /** The field's name ("Button", "Link"). */
  labelText?: string;
}) {
  const t = useT();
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
      <PlainText
        help={t("console.settings.website.linkHelp")}
        inputMode="url"
        label={t("console.settings.website.linkHref")}
        maxLength={500}
        value={link.href}
        onChange={(href) => onChange({ ...link, href: href.trim() })}
      />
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
    <section aria-label={title} className="grid gap-3 rounded-surface border border-separator p-3">
      <div className="flex min-h-8 items-center gap-2">
        <h4 className="type-small min-w-0 flex-1 font-semibold">{title}</h4>
        {actions}
      </div>
      {children}
    </section>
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
  addLabel: string;
  newItem: () => T;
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
      {items.length >= max ? (
        <p className="type-small text-muted">{t("console.website.field.atMost", { count: max })}</p>
      ) : null}
    </div>
  );
}
