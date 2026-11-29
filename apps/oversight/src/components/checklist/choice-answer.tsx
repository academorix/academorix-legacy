import { Checkbox } from "@heroui/react";

import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { ChoiceCards } from "@/components/fields/fields";
import { FieldLabel } from "@/components/field-label/field-label";
import { Picker } from "@/components/picker/picker";
import { useI18n } from "@/components/i18n/i18n";

/** More options than this are a searchable list, not cards (the shared picker). */
const CARDS_UP_TO = 4;

/**
 * A choice (family `choice`): yes or no, one of the options, or several. Yes/no and one of the options save with the
 * tap (choosing is answering); several options have a Save button. An option the pack counts as "not met" says so
 * under its words, so the inspector knows what a choice means before making it.
 */
export function ChoiceAnswer({
  item,
  draft,
  onChange,
  commit,
  problem,
  disabled,
}: AnswerControlProps) {
  const { t } = useI18n();
  const words = useChecklistWords();
  const label = t("oversight.field.answer.label", { item: words.itemName(item) });
  const invalid = problem?.field === "main" ? words.problem(problem) : undefined;
  const options = item.options ?? [];

  if (item.type === "yes_no") {
    const notMetWhen = item.notMetWhen ?? "no";
    return (
      <div className="space-y-1.5">
        <ChoiceCards
          columns={2}
          label={label}
          options={[
            {
              id: "yes",
              label: t("oversight.checklist.yes"),
              ...(notMetWhen === "yes"
                ? { description: t("oversight.checklist.countsNotMet") }
                : {}),
            },
            {
              id: "no",
              label: t("oversight.checklist.no"),
              ...(notMetWhen === "no"
                ? { description: t("oversight.checklist.countsNotMet") }
                : {}),
            },
          ]}
          value={draft.yes === null ? null : draft.yes ? "yes" : "no"}
          onChange={(v) => !disabled && commit({ yes: v === "yes" })}
        />
        {invalid ? <p className="text-sm text-danger">{invalid}</p> : null}
      </div>
    );
  }

  if (item.type === "choice") {
    const chosen = draft.optionIds[0] ?? null;
    if (options.length > CARDS_UP_TO)
      return (
        <Picker
          isRequired
          errorMessage={invalid}
          isDisabled={disabled}
          isInvalid={Boolean(invalid)}
          label={label}
          options={options.map((o) => ({ id: o.id, label: words.option(o) }))}
          value={chosen}
          onChange={(id) => id && commit({ optionIds: [id] })}
        />
      );
    return (
      <div className="space-y-1.5">
        <ChoiceCards
          label={label}
          options={options.map((o) => ({
            id: o.id,
            label: words.option(o),
            ...(o.countsAsNotMet ? { description: t("oversight.checklist.countsNotMet") } : {}),
          }))}
          value={chosen}
          onChange={(id) => !disabled && commit({ optionIds: [id] })}
        />
        {invalid ? <p className="text-sm text-danger">{invalid}</p> : null}
      </div>
    );
  }

  // multi_choice
  const toggle = (id: string, on: boolean) =>
    onChange({
      optionIds: on
        ? [...draft.optionIds.filter((x) => x !== id), id]
        : draft.optionIds.filter((x) => x !== id),
    });
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend>
        <FieldLabel>{label}</FieldLabel>
      </legend>
      <ul className="space-y-2">
        {options.map((o) => (
          <li key={o.id}>
            <Checkbox
              className="flex-row items-start gap-2.5"
              isSelected={draft.optionIds.includes(o.id)}
              onChange={(on) => toggle(o.id, on)}
            >
              <Checkbox.Content className="items-start">
                <Checkbox.Control className="mt-1">
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="flex min-w-0 flex-col items-start gap-0.5">
                  <span className="block text-sm font-medium">{words.option(o)}</span>
                  {o.countsAsNotMet ? (
                    <span className="block text-xs text-muted">
                      {t("oversight.checklist.countsNotMet")}
                    </span>
                  ) : null}
                </span>
              </Checkbox.Content>
            </Checkbox>
          </li>
        ))}
      </ul>
      {invalid ? <p className="text-sm text-danger">{invalid}</p> : null}
    </fieldset>
  );
}
