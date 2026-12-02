import type { SettingFormMeta } from "@academorix/api";
import { pendingReviewLine } from "@academorix/i18n";
import { useMarkFallback } from "@academorix/i18n/react";
import { Xmark } from "@gravity-ui/icons";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  NumberField,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState, type ReactNode } from "react";

import { Picker } from "@/components/picker/picker";
import { useI18n } from "@/components/i18n/i18n";
import { controlOf, legalTextsOf, type DraftProblem } from "@/functions/platform-settings.function";
import { Choice, MultiChoice } from "@/components/ui";

/*
 * The control a platform setting is changed with, drawn from its definition (`controlOf`): a
 * number with its unit and limits, a segmented choice or a picker, a set of choices, text, a long
 * text, or a list of short texts. A switch is drawn in its row (`screens/platform-settings.tsx`).
 * Never raw JSON. The draft is the parent's; a problem is said under the field once the person
 * has tried to save (`tried`), and the server checks the value again.
 */
export function SettingControl({
  meta,
  value,
  onChange,
  problem,
  tried,
}: {
  meta: SettingFormMeta;
  value: unknown;
  onChange: (v: unknown) => void;
  problem: DraftProblem | null;
  tried: boolean;
}) {
  const { t } = useI18n();
  // ACA-3020: a name or description shown in the approved English is marked lang="en" dir="ltr"
  // (driven by the key: a setting text legal-fallback.keys adds is marked with no change here).
  const mark = useMarkFallback();
  const label = t.dynamic(meta.label, meta.key);
  const labelNode = mark(meta.label, label);
  // ACA-2987: a legal text reads in the approved English, with the "translation pending review" line.
  const description = meta.description ? t.dynamic(meta.description, "") : "";
  const pending = pendingReviewLine(t, legalTextsOf(meta)) ?? "";
  const hint: ReactNode =
    description || pending ? (
      <>
        {description ? mark(meta.description ?? "", description) : null}
        {description && pending ? " " : null}
        {pending}
      </>
    ) : null;
  const options = meta.options.map((o) => ({ id: o.id, label: t.dynamic(o.i18n, o.id) }));
  const invalid = tried && problem !== null;
  const said = problem ? t(problem.key, problem.values) : null;

  switch (controlOf(meta)) {
    case "number": {
      const unit = meta.unit ? t.dynamic(meta.unit, meta.unit) : null;
      const { min, max } = meta;
      const range =
        min !== null && max !== null
          ? t("ops.settings.hint.range", { min, max })
          : min !== null
            ? t("ops.settings.hint.min", { min })
            : max !== null
              ? t("ops.settings.hint.max", { max })
              : null;
      return (
        <NumberField
          className="w-full"
          formatOptions={{ maximumFractionDigits: 2, useGrouping: false }}
          isInvalid={invalid}
          isRequired
          name={meta.key}
          value={typeof value === "number" ? value : Number.NaN}
          onChange={(v) => onChange(Number.isNaN(v) ? null : v)}
        >
          <Label>{labelNode}</Label>
          <NumberField.Group>
            <NumberField.DecrementButton />
            <NumberField.Input className="w-full tabular-nums" />
            {unit ? <span className="px-2 text-sm text-muted">{unit}</span> : null}
            <NumberField.IncrementButton />
          </NumberField.Group>
          {hint || range ? (
            <Description>
              {hint}
              {hint && range ? " · " : null}
              {range}
            </Description>
          ) : null}
          <FieldError>{said}</FieldError>
        </NumberField>
      );
    }
    case "choice":
      return (
        <Choice<string>
          label={label}
          options={options}
          value={typeof value === "string" ? value : null}
          onChange={onChange}
        />
      );
    case "picker":
      return (
        <Picker
          description={hint || undefined}
          label={label}
          options={options}
          value={typeof value === "string" ? value : null}
          onChange={(id) => id && onChange(id)}
        />
      );
    case "multi":
      return (
        <MultiChoice<string>
          label={label}
          options={options}
          value={Array.isArray(value) ? value.map(String) : []}
          onChange={onChange}
        />
      );
    case "textarea":
      return (
        <TextField
          name={meta.key}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
        >
          <Label>{labelNode}</Label>
          <TextArea dir="auto" rows={4} />
          {hint ? <Description>{hint}</Description> : null}
        </TextField>
      );
    case "text":
      return (
        <TextField
          name={meta.key}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
        >
          <Label>{labelNode}</Label>
          <Input dir="ltr" />
          {hint ? <Description>{hint}</Description> : null}
        </TextField>
      );
    case "list":
      return (
        <ListControl
          hint={hint}
          invalid={invalid}
          label={label}
          problem={said}
          value={Array.isArray(value) ? value.map(String) : []}
          onChange={onChange}
        />
      );
    default:
      return null;
  }
}

/** A list of short texts (provider hosts): the entries as rows with Remove, and one field to add. */
function ListControl({
  label,
  hint,
  value,
  onChange,
  invalid,
  problem,
}: {
  label: string;
  hint: ReactNode;
  value: string[];
  onChange: (v: string[]) => void;
  invalid: boolean;
  problem: string | null;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const next = text.trim();
  const canAdd = next !== "" && !value.includes(next);
  const add = () => {
    if (!canAdd) return;
    onChange([...value, next]);
    setText("");
  };
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
      {value.length === 0 ? (
        <p className="text-sm text-muted">{t("ops.settings.list.empty")}</p>
      ) : (
        <ul
          aria-label={label}
          className="divide-y divide-separator rounded-surface border border-separator"
        >
          {value.map((item) => (
            <li key={item} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <code className="min-w-0 break-all text-sm" dir="ltr">
                {item}
              </code>
              <Button
                isIconOnly
                aria-label={t("ops.settings.list.remove", { item })}
                size="sm"
                variant="ghost"
                onPress={() => onChange(value.filter((v) => v !== item))}
              >
                <Xmark aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <TextField
          className="min-w-0 flex-1"
          name="newEntry"
          value={text}
          onChange={setText}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        >
          <Label>{t("ops.settings.list.item")}</Label>
          <Input dir="ltr" />
        </TextField>
        <Button isDisabled={!canAdd} variant="secondary" onPress={add}>
          {t("ops.settings.list.add")}
        </Button>
      </div>
      {invalid && problem ? (
        <p className="text-sm text-danger" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
