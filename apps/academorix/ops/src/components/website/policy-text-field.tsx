import { Bold, Heading, Link as LinkIcon, ListUl } from "@gravity-ui/icons";
import { Button, FieldError, Label, TextArea, TextField } from "@heroui/react";
import { policySafeHref } from "@academorix/domain";
import { Fragment, useRef, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";
import {
  policyTextBlocks,
  prefixLines,
  wrapSelection,
  type Edit,
  type PolicyInline,
} from "@/functions/policy-markup.function";
import { dirOfLocale } from "@/functions/words-languages.function";
import type { WordLocale } from "@/functions/words-text.function";

/*
 * A policy section's text with its small toolbar (heading, bold, link, list) and a preview of how
 * an academy's page draws it. The marks are plain text (`###`, `-`, `**`, `[words](address)`);
 * the server refuses anything else, and the preview draws only what passes.
 */

function Parts({ parts }: { parts: readonly PolicyInline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.kind === "bold" ? (
          <strong key={i}>{p.text}</strong>
        ) : p.kind === "link" ? (
          <span key={i} className="text-link underline">
            {p.text}
          </span>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

export function PolicyPreview({ text, locale }: { text: string; locale: WordLocale }) {
  const blocks = policyTextBlocks(text, (a) => policySafeHref(a) !== null);
  if (blocks.length === 0) return null;
  return (
    <div
      className="space-y-1.5 rounded-control border border-separator bg-surface p-3 type-small"
      dir={dirOfLocale(locale)}
      lang={locale}
    >
      {blocks.map((b, i) =>
        b.kind === "h" ? (
          <h4 key={i} className="type-small font-semibold">
            <Parts parts={b.parts} />
          </h4>
        ) : b.kind === "ul" ? (
          <ul key={i} className="grid list-disc gap-0.5 ps-5 text-muted">
            {b.items.map((it, k) => (
              <li key={k}>
                <Parts parts={it} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className="text-muted">
            <Parts parts={b.parts} />
          </p>
        ),
      )}
    </div>
  );
}

export function PolicyTextField({
  locale,
  name,
  value,
  invalid,
  hint,
  error,
  onChange,
}: {
  locale: WordLocale;
  name: string;
  value: string;
  invalid: boolean;
  hint: ReactNode;
  error: ReactNode;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const apply = (make: (v: string, from: number, to: number) => Edit) => {
    const el = ref.current;
    const from = el?.selectionStart ?? value.length;
    const to = el?.selectionEnd ?? value.length;
    const edit = make(value, from, to);
    onChange(edit.value);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(edit.from, edit.to);
    });
  };
  const tools = [
    {
      id: "heading",
      icon: Heading,
      label: t("ops.policies.tool.heading"),
      edit: (v: string, f: number, to: number) => prefixLines(v, f, to, "### "),
    },
    {
      id: "bold",
      icon: Bold,
      label: t("ops.policies.tool.bold"),
      edit: (v: string, f: number, to: number) =>
        wrapSelection(v, f, to, "**", "**", t("ops.policies.tool.boldWord")),
    },
    {
      id: "link",
      icon: LinkIcon,
      label: t("ops.policies.tool.link"),
      edit: (v: string, f: number, to: number) =>
        wrapSelection(v, f, to, "[", "](https://)", t("ops.policies.tool.linkWord")),
    },
    {
      id: "list",
      icon: ListUl,
      label: t("ops.policies.tool.list"),
      edit: (v: string, f: number, to: number) => prefixLines(v, f, to, "- "),
    },
  ];
  return (
    <div className="space-y-2">
      <TextField isInvalid={invalid} name={name} value={value} onChange={onChange}>
        <Label>{t("ops.policies.paragraphs")}</Label>
        <div aria-label={t("ops.policies.tool.label")} className="flex gap-1 py-1" role="toolbar">
          {tools.map((x) => (
            <Button
              key={x.id}
              isIconOnly
              aria-label={x.label}
              size="sm"
              type="button"
              variant="ghost"
              onPress={() => apply(x.edit)}
            >
              <x.icon aria-hidden className="size-4" />
            </Button>
          ))}
        </div>
        <TextArea ref={ref} className="resize-y" dir={dirOfLocale(locale)} lang={locale} rows={5} />
        <p className="type-caption text-muted">{hint}</p>
        <FieldError>{error}</FieldError>
      </TextField>
      {value.trim() ? (
        <div className="space-y-1">
          <p className="type-caption font-semibold text-muted">{t("ops.policies.preview")}</p>
          <PolicyPreview locale={locale} text={value} />
        </div>
      ) : null}
    </div>
  );
}
