import { Copy, FileArrowDown } from "@gravity-ui/icons";
import { Button, Checkbox } from "@heroui/react";
import { useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { academyToday } from "../dashboard/datetime";

/*
 * Backup codes, shown once (spec 044, Requirement 6.3): a grid, copy and download (.txt), and an
 * explicit "I saved these codes" before the person may leave. The codes live in this component's
 * props only — never storage, a URL, a log or analytics.
 */
export function BackupCodes({ codes, onDone }: { codes: readonly string[]; onDone: () => void }) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = `Academorix backup codes\n${academyToday()}\n\n${codes.join("\n")}\n`;

  return (
    <div className="space-y-4" data-testid="backup-codes">
      <div className="space-y-1">
        <h3 className="font-semibold">{t("auth.security.backupTitle")}</h3>
        <p className="type-small text-muted">{t("auth.security.backupBody")}</p>
      </div>
      <ol
        className="grid grid-cols-2 gap-2 rounded-surface bg-surface-secondary p-4 font-mono type-small tracking-wider"
        dir="ltr"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          onPress={() => {
            void navigator.clipboard?.writeText(codes.join("\n")).then(() => setCopied(true));
          }}
        >
          <Copy aria-hidden className="size-4" />
          {copied ? t("auth.security.copied") : t("auth.security.copy")}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => {
            const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = "academorix-backup-codes.txt";
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <FileArrowDown aria-hidden className="size-4" />
          {t("auth.security.download")}
        </Button>
      </div>
      <Checkbox isSelected={saved} onChange={setSaved}>
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="type-small">{t("auth.security.saved")}</span>
        </Checkbox.Content>
      </Checkbox>
      <Button isDisabled={!saved} onPress={onDone}>
        {t("auth.security.done")}
      </Button>
    </div>
  );
}
