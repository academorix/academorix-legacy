import { Description, Label } from "@heroui/react";
import { useEffect, useState } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { useI18n } from "@/components/i18n/i18n";
import {
  PRINT_KINDS,
  listPrinters,
  readPrinterChoice,
  savePrinterChoice,
  type PrinterChoice,
  type Printers,
} from "@/functions/printing.function";

const SYSTEM_DEFAULT = "";

/*
 * Desktop only (3D.16): which printer each front-desk document goes to on THIS computer. Stored
 * on the device, not with the person — the receipt printer belongs to the desk. Renders nothing
 * in a browser, where printing always shows the dialog.
 */
export function PrinterPreferences() {
  const { t } = useI18n();
  const [printers, setPrinters] = useState<Printers | null>(null);
  const [choice, setChoice] = useState<PrinterChoice>(readPrinterChoice);

  useEffect(() => {
    let live = true;
    listPrinters().then(
      (p) => live && setPrinters(p),
      () => live && setPrinters({ printers: [], defaultPrinter: null }),
    );
    return () => {
      live = false;
    };
  }, []);

  if (!printers) return null;

  const options = [
    {
      id: SYSTEM_DEFAULT,
      label: printers.defaultPrinter
        ? `${t("console.prefs.printers.systemDefault")} · ${printers.defaultPrinter}`
        : t("console.prefs.printers.systemDefault"),
    },
    ...printers.printers.map((p) => ({ id: p, label: p })),
  ];

  return (
    <div className="flex flex-col gap-2 py-3">
      <div className="min-w-0">
        <Label>{t("console.prefs.printers")}</Label>
        <Description>
          {printers.printers.length
            ? t("console.prefs.printers.hint")
            : t("console.prefs.printers.none")}
        </Description>
      </div>
      {printers.printers.length
        ? PRINT_KINDS.map((kind) => (
            <EnumCombobox
              key={kind}
              className="w-full"
              label={t(`console.prefs.printers.kind.${kind}`)}
              options={options}
              value={choice[kind] ?? SYSTEM_DEFAULT}
              onChange={(id) => {
                const next = { ...choice, [kind]: id || undefined };
                savePrinterChoice(next);
                setChoice(next);
              }}
            />
          ))
        : null}
    </div>
  );
}
