import { Copy } from "@gravity-ui/icons";
import { useCallback } from "react";

import { IconButton } from "@/components/kit-console/icon-button";
import { Field, Ltr } from "@/components/settings/parts";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Copying a value to the clipboard, said honestly: the browser may refuse (a blocked clipboard), and then
 * nothing was copied and nothing is claimed; the person is told to select the text instead.
 */
export function useCopy() {
  const { t } = useI18n();
  return useCallback(
    (value: string, what: string, onCopied?: () => void) => {
      const failed = () => notify.error(t("oversight.settings.copy.blocked", { what }));
      try {
        void navigator.clipboard.writeText(value).then(() => {
          notify.success(t("oversight.settings.copy.done", { what }));
          onCopied?.();
        }, failed);
      } catch {
        failed();
      }
    },
    [t],
  );
}

/** A value to read out and copy: an address or an identifier, never mirrored. */
export function CopyRow({ label, value, what }: { label: string; value: string; what: string }) {
  const { t } = useI18n();
  const copy = useCopy();
  return (
    <div className="flex items-center justify-between gap-3">
      <dl className="min-w-0">
        <Field label={label}>
          <Ltr>{value}</Ltr>
        </Field>
      </dl>
      <IconButton
        label={t("oversight.settings.copy.action", { what })}
        onPress={() => copy(value, what)}
      >
        <Copy aria-hidden className="size-4" />
      </IconButton>
    </div>
  );
}
