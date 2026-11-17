import { ArrowRotateRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { Notice } from "@/components/notice";
import { useI18n } from "@/lib/i18n";

/*
 * "Someone changed this" (`aborted`, reason `stale_revision`): nothing was written. The form keeps
 * what the person typed until they choose to reload; reloading asks for the current record again
 * and starts the form from it. Spec 7.5.
 */
export function StaleNotice({
  onReload,
  isPending = false,
}: {
  onReload: () => void;
  isPending?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Notice kind="warning" role="alert" title={t("oversight.settings.stale.title")}>
      <span className="flex flex-wrap items-center justify-between gap-3">
        <span>{t("oversight.settings.stale.body")}</span>
        <Button isPending={isPending} size="sm" variant="secondary" onPress={onReload}>
          <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("oversight.settings.stale.reload")}
        </Button>
      </span>
    </Notice>
  );
}
