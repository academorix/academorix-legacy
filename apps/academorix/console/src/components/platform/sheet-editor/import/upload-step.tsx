import { DropZone } from "@heroui-pro/react/drop-zone";
import { ArrowDownToLine } from "@gravity-ui/icons";
import { Button, Description, Label, TextArea, TextField } from "@heroui/react";
import { useState, type ClipboardEvent } from "react";

import { downloadCsv } from "@/components/dashboard/crud/csv";
import { useT } from "@/components/i18n/i18n";

import { normaliseDelimited, type ImportField } from "#components/platform/import-csv";
import type { UploadProblem } from "#components/platform/import-drawer-model";
import { Notice } from "#components/platform/notice";

/*
 * The Upload step of an import (the drawer's and each workbook sheet's): a CSV file or pasted
 * text. An Excel range is tab-separated and many exports use semicolons, so what comes in is
 * read as comma CSV first (`normaliseDelimited`). The text stays in memory: nothing here logs
 * it, stores it or sends it anywhere.
 */

export function UploadStep({
  description,
  fields,
  maxRows,
  template,
  csv,
  fileName,
  rowCount,
  problem,
  onText,
  onReset,
}: {
  description?: string;
  fields: readonly ImportField[];
  maxRows: number;
  template: { filename: string; csv: string };
  csv: string;
  fileName: string;
  /** Data rows in the text, for the "too many" sentence. */
  rowCount: number;
  /** What stops Next, once the person has pressed it. */
  problem: UploadProblem | null;
  /** The text now in the box, and the file's name when it came from a file. */
  onText(text: string, fileName: string): void;
  onReset(): void;
}) {
  const t = useT();
  const [reading, setReading] = useState(false);

  const read = (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    void file
      .text()
      .then((text) => onText(normaliseDelimited(text), file.name))
      .finally(() => setReading(false));
  };
  // A range pasted into an empty box is read straight away; into a box with text it goes in as typed.
  const paste = (e: ClipboardEvent) => {
    if (csv.trim() !== "") return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    onText(normaliseDelimited(text), "");
  };
  const message =
    problem === "needCsv"
      ? t("console.import.needCsv")
      : problem === "noRows"
        ? t("console.import.noRows")
        : problem === "tooMany"
          ? t("console.import.tooMany", { max: maxRows, count: rowCount })
          : null;

  return (
    <div className="space-y-4">
      {description ? <p className="type-small text-muted">{description}</p> : null}
      <Notice kind="info">
        {t("console.import.rowsNote", { max: maxRows })}{" "}
        <span className="type-data">{fields.map((f) => f.key).join(", ")}</span>
      </Notice>
      {/* The file is read here in the browser, never uploaded: the library DropZone, not
          FileDropzone (which stores files in the private bucket). */}
      <DropZone>
        <DropZone.Area
          aria-label={t("console.import.csvFile")}
          aria-busy={reading}
          onDrop={(e) => {
            const item = e.items.find((i) => i.kind === "file");
            if (item && item.kind === "file") void item.getFile().then(read);
          }}
        >
          <DropZone.Trigger>{t("console.import.chooseFile")}</DropZone.Trigger>
        </DropZone.Area>
        <DropZone.Input
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          aria-label={t("console.import.csvFile")}
          onSelect={(list) => read(list[0])}
        />
      </DropZone>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onPress={() => downloadCsv(template.filename, template.csv)}>
          <ArrowDownToLine aria-hidden className="size-4" />
          {t("console.import.downloadTemplate")}
        </Button>
        {fileName ? <span className="type-small text-muted">{fileName}</span> : null}
        {csv.trim() ? (
          <Button variant="ghost" onPress={onReset}>
            {t("console.import.startOver")}
          </Button>
        ) : null}
      </div>
      <TextField
        className="w-full"
        isInvalid={Boolean(message)}
        name="csv"
        value={csv}
        onChange={(v) => onText(v, "")}
      >
        <Label>{t("console.import.paste")}</Label>
        <TextArea className="type-data w-full type-caption" rows={8} onPaste={paste} />
        <Description>{t("console.import.headerRow")}</Description>
      </TextField>
      {message ? (
        <p className="type-small text-danger" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
