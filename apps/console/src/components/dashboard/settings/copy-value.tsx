import { Copy, CopyCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

/** A labelled value to copy (an API key, a DNS record): always left-to-right, selectable. */
export function CopyValue({ label, value }: { label: string; value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-medium text-muted">{label}</p>
      <div className="flex items-center gap-2 rounded-lg border border-separator bg-default/40 px-2 py-1.5">
        <code className="min-w-0 flex-1 break-all text-xs select-all" dir="ltr">
          {value}
        </code>
        <Button
          isIconOnly
          aria-label={
            copied
              ? t("console.settings.copy.copied", { label })
              : t("console.settings.copy.copy", { label })
          }
          size="sm"
          variant="ghost"
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              notify.success(t("console.settings.copy.done", { label }));
            } catch {
              notify.danger(t("console.settings.copy.failed"));
            }
          }}
        >
          {copied ? (
            <CopyCheck aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
