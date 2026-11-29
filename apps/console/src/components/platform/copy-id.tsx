import { Copy } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

import { notify } from "./notify";

/** The record's id in monospace with a Copy ID button (spec 056 §16: every entity has Copy ID). */
export function CopyId({ id }: { id: string }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1">
      <code className="type-data type-caption" dir="ltr">
        {id}
      </code>
      <Button
        isIconOnly
        aria-label={t("console.people360.copyId", { id })}
        size="sm"
        variant="ghost"
        onPress={() =>
          void navigator.clipboard
            .writeText(id)
            .then(() => notify.success(t("console.people360.idCopied")))
            .catch((e: unknown) => notify.apiError(e))
        }
      >
        <Copy aria-hidden className="size-3.5" />
      </Button>
    </span>
  );
}
