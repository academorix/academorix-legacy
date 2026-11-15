import { Bold, Heading, Link as LinkIcon, ListUl } from "@gravity-ui/icons";
import { Button, Label, TextArea, TextField } from "@heroui/react";
import { useRef } from "react";

import { useT } from "@/lib/i18n";

import { dirOf } from "./fields";
import { prefixLines, wrapSelection, type Edit } from "./policy-markup";
import type { SiteLocale } from "@academorix/domain";

/*
 * A policy section's text with its small toolbar (board SitePolicies "Writing a policy"): a
 * heading, bold, a link and a list, written as plain text markers in the paragraphs (never HTML).
 * The buttons edit the selection in the box; the page draws the markers as elements.
 */
export function PolicyTextField({
  lang,
  value,
  onChange,
}: {
  lang: SiteLocale;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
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
      label: t("console.website.policies.tool.heading"),
      run: () => apply((v, f, to) => prefixLines(v, f, to, "### ")),
    },
    {
      id: "bold",
      icon: Bold,
      label: t("console.website.policies.tool.bold"),
      run: () =>
        apply((v, f, to) =>
          wrapSelection(v, f, to, "**", "**", t("console.website.policies.tool.boldWord")),
        ),
    },
    {
      id: "link",
      icon: LinkIcon,
      label: t("console.website.policies.tool.link"),
      run: () =>
        apply((v, f, to) => {
          const e = wrapSelection(
            v,
            f,
            to,
            "[",
            "](https://)",
            t("console.website.policies.tool.linkWord"),
          );
          return e;
        }),
    },
    {
      id: "list",
      icon: ListUl,
      label: t("console.website.policies.tool.list"),
      run: () => apply((v, f, to) => prefixLines(v, f, to, "- ")),
    },
  ];
  return (
    <TextField value={value} onChange={onChange}>
      <Label className="type-caption text-muted">{t("console.website.policies.paragraphs")}</Label>
      <div
        aria-label={t("console.website.policies.tool.label")}
        className="flex flex-wrap gap-1 py-1"
        role="toolbar"
      >
        {tools.map((x) => (
          <Button
            key={x.id}
            isIconOnly
            aria-label={x.label}
            size="sm"
            variant="ghost"
            onPress={x.run}
          >
            <x.icon aria-hidden className="size-4" />
          </Button>
        ))}
      </div>
      <TextArea ref={ref} dir={dirOf(lang)} lang={lang} rows={6} />
      <p className="type-caption text-muted">{t("console.website.policies.tool.help")}</p>
    </TextField>
  );
}
