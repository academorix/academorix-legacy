import { Picture, Xmark } from "@gravity-ui/icons";
import { Button, Checkbox } from "@heroui/react";
import { useState } from "react";

import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { FileUpload } from "@/components/file-upload/file-upload";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { pickedPhoto } from "@/components/inspector-outbox/inspector-outbox";

/**
 * Pictures as the answer (family `files`): up to the item's number of pictures of the place, each kept on this
 * device and sent after the answer (the outbox, photos first). The inspector confirms that no person is in
 * them; the server's check deletes a picture a person may be in. Video and voice answers are in the contract and
 * are not accepted yet (the files service takes them later): the control says so and holds no file.
 */
export function FilesAnswer({ item, draft, onChange, problem, disabled }: AnswerControlProps) {
  const { t } = useI18n();
  const { n, size } = useFmt();
  const words = useChecklistWords();
  // A fresh drop zone after each picture: the control holds one file at a time.
  const [slot, setSlot] = useState(0);
  const [reading, setReading] = useState(false);
  const max = item.evidence.max;

  if (item.type !== "photo")
    return (
      <Notice
        kind="info"
        role="note"
        title={t("oversight.checklist.files.notYet", { kind: words.type(item.type) })}
      />
    );

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">
        {t("oversight.field.answer.label", { item: words.itemName(item) })}
      </p>
      <Checkbox
        className="flex-row items-start gap-2.5"
        isDisabled={disabled}
        isSelected={draft.noPerson}
        onChange={(noPerson) => onChange({ noPerson })}
      >
        <Checkbox.Content className="items-start">
          <Checkbox.Control className="mt-1">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="flex min-w-0 flex-col items-start gap-0.5">
            <span className="block text-sm font-medium">{t("oversight.field.photo.noPerson")}</span>
            <span className="block text-xs text-muted">
              {t("oversight.field.photo.noPersonHint")}
            </span>
          </span>
        </Checkbox.Content>
      </Checkbox>

      {draft.files.length ? (
        <ul aria-label={t("oversight.checklist.files.list")} className="space-y-1.5">
          {draft.files.map((f, i) => (
            <li
              key={f.sha256 + String(i)}
              className="flex items-center justify-between gap-2 rounded-control bg-surface-secondary px-2.5 py-1.5 text-sm"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Picture aria-hidden className="size-4 shrink-0 text-muted" />
                <bdi className="truncate">{f.name}</bdi>
                <span className="shrink-0 text-xs text-muted">{size(f.size)}</span>
              </span>
              <Button
                aria-label={t("oversight.checklist.files.remove", { name: f.name })}
                isDisabled={disabled}
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={() => onChange({ files: draft.files.filter((_, at) => at !== i) })}
              >
                <Xmark aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {draft.files.length < max ? (
        <FileUpload
          key={slot}
          deferred
          isDisabled={disabled || !draft.noPerson || reading}
          label={t("oversight.field.photo.name.label")}
          purpose="visit_photo"
          onPicked={(file) => {
            if (!file) return;
            setReading(true);
            // The fingerprint is taken when the picture is chosen: the answer names it later.
            void pickedPhoto(file)
              .then((photo) => {
                onChange({ files: [...draft.files, photo] });
                setSlot((s) => s + 1);
              })
              .finally(() => setReading(false));
          }}
        />
      ) : null}
      <p className="text-xs text-muted">
        {t("oversight.checklist.files.count", { count: n(draft.files.length), max: n(max) })}
        {" · "}
        {t("oversight.field.photo.rule")}
      </p>
      {problem && (problem.field === "files" || problem.field === "main") ? (
        <p className="text-sm text-danger" role="alert">
          {words.problem(problem)}
        </p>
      ) : null}
    </div>
  );
}
